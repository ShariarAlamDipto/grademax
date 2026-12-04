"""Flashcard steps after the corpus: mapping reads, clustering, card reads, audit.

Files (under data/analysis/live_rebuild/<code>/flashcards/):
  map_review/t<topic>_b<k>.txt   dump-map: items to read, in batches
  map_reads/t<topic>_b<k>.json   the reader's mapping: item -> spec statements + fact
  item_map.json                  merge-map: every validated mapping read
  clusters_t<topic>.json         cluster: per spec statement, the card-worthy items
  card_reads/t<topic>.json       the card writer's cards
  cards_t<topic>.json            merge-cards: validated cards with derived fields
  preview_t<topic>.html          preview
Reads are pinned to the QP and MS SHA-256 of their question; a regenerated PDF makes them stale.
"""
from __future__ import annotations

import json
import re
from collections import defaultdict

from lib.flashcards_pipeline import SubjectConfig, read_json, write_json

BATCH_QUESTIONS = 38
TIERS = (1, 2, 3)
CARD_TYPES = ("recall", "equation", "unit", "explain", "practical", "trap", "symbol")
TIER1_MAX_MARKS = 2


def sitting(paper: str) -> str:
    """'2022_may-jun_P1R' -> '2022_may-jun' (P1, P2 and the R variants share a sitting)."""
    return "_".join(paper.split("_")[:2])


def _corpus(cfg: SubjectConfig) -> list[dict]:
    return read_json(cfg.out_dir / "corpus.json")["items"]


def _statements(cfg: SubjectConfig) -> dict[str, dict]:
    return {s["ref"]: s for s in read_json(cfg.out_dir / "spec_statements.json")["statements"]}


def _topic_items(cfg: SubjectConfig, topic: str) -> list[dict]:
    return [r for r in _corpus(cfg) if r["live_topics"] and topic in r["live_topics"]]


PAGE_CLUTTER = re.compile(r"^(DO NOT WRITE IN THIS AREA|\*P\d+[A-Z]\d+\*|Turn over|\(Total for Question.*|\d{1,2})$")


def clean_question_text(text: str) -> str:
    """Drop margin warnings, barcodes, page numbers and blank lines from a QP text layer."""
    keep = []
    for line in text.splitlines():
        line = re.sub(r"\s+", " ", line).strip()
        if line and not PAGE_CLUTTER.match(line):
            keep.append(line)
    return "\n".join(keep)


def _fmt_point(p: dict) -> str:
    extra = []
    if p.get("accept"):
        extra.append("ACCEPT " + " / ".join(p["accept"]))
    if p.get("reject"):
        extra.append("REJECT " + " / ".join(p["reject"]))
    if p.get("numeric"):
        extra.append(f"NUMERIC {json.dumps(p['numeric'], ensure_ascii=False)}")
    tags = "".join(f" [{k}={p[k]}]" for k in ("group", "route") if p.get(k))
    return f"    - ({p['marks']}) {p['text']}{tags}" + ("".join(f"\n        {e}" for e in extra))


def _already_taken(cfg: SubjectConfig, topic: str) -> set[str]:
    """Items mapped already, or dumped for another topic (a question can carry several topics)."""
    taken: set[str] = set()
    map_path = cfg.out_dir / "item_map.json"
    if map_path.exists():
        taken |= set(read_json(map_path)["reads"])
    for path in (cfg.out_dir / "map_review").glob("t*_b*.txt"):
        if not path.name.startswith(f"t{topic}_"):
            taken |= set(re.findall(r"^=== ITEM (\S+)", path.read_text(encoding="utf-8"), re.M))
    return taken


def dump_map(cfg: SubjectConfig, topic: str) -> int:
    taken = _already_taken(cfg, topic)
    items = [r for r in _topic_items(cfg, topic) if r["item_id"] not in taken]
    if not items:
        print(f"topic {topic}: every item is mapped or dumped already")
        return 0
    by_q: dict[tuple[str, int], list[dict]] = defaultdict(list)
    for r in items:
        by_q[(r["paper"], r["question"])].append(r)
    keys = sorted(by_q)
    stmts = _statements(cfg)
    out = cfg.out_dir / "map_review"
    out.mkdir(parents=True, exist_ok=True)
    for b in range(0, len(keys), BATCH_QUESTIONS):
        lines = []
        for key in keys[b:b + BATCH_QUESTIONS]:
            rows = by_q[key]
            lines.append(f"##### {key[0]} Q{key[1]} live_topics={rows[0]['live_topics']} "
                         f"qp_sha256={rows[0]['qp_sha256']} ms_sha256={rows[0]['ms_sha256']}")
            seen_units: set[str] = set()
            for r in rows:
                if r["unit"] not in seen_units:
                    seen_units.add(r["unit"])
                    lines.append(f"--- unit {r['unit']} QUESTION TEXT\n{clean_question_text(r['question_text'])}")
                lines.append(f"=== ITEM {r['item_id']} | {r['label']} | {r['marks']} mark(s) | "
                             f"kind={r['kind']}" + (f" choose={r['choose']}" if r["choose"] else "")
                             + (f" groups={r['groups']}" if r["groups"] else ""))
                lines.extend(_fmt_point(p) for p in r["points"])
                if r["rules"]:
                    lines.append(f"    RULES {r['rules']}")
            lines.append("")
        path = out / f"t{topic}_b{b // BATCH_QUESTIONS + 1}.txt"
        path.write_text("\n".join(lines), encoding="utf-8")
        print(f"{path.name}: {len(keys[b:b + BATCH_QUESTIONS])} questions, "
              f"{sum(len(by_q[k]) for k in keys[b:b + BATCH_QUESTIONS])} items")
    spec_lines = [f"{s['ref']} [{cfg.topics[s['topic']]}] {s['text']}" for s in stmts.values()]
    (out / "spec_statements.txt").write_text("\n".join(spec_lines), encoding="utf-8")
    return 0


def _validate_map_read(read: dict, corpus: dict[str, dict], stmts: dict) -> list[str]:
    errs = []
    item = corpus.get(read.get("item_id"))
    if item is None:
        return [f"unknown item {read.get('item_id')}"]
    if (read.get("qp_sha256"), read.get("ms_sha256")) != (item["qp_sha256"], item["ms_sha256"]):
        errs.append("hashes do not match the corpus (stale or miscopied)")
    refs = read.get("spec_refs") or []
    bad = [r for r in refs if r not in stmts]
    if bad:
        errs.append(f"unknown spec refs {bad}")
    if not isinstance(read.get("card_worthy"), bool):
        errs.append("card_worthy must be true/false")
    if read.get("card_worthy") and (not refs or not (read.get("fact") or "").strip()):
        errs.append("card-worthy item needs spec_refs and a fact")
    if not (read.get("reason") or "").strip():
        errs.append("missing reason")
    return errs


def merge_map(cfg: SubjectConfig) -> int:
    corpus = {r["item_id"]: r for r in _corpus(cfg)}
    stmts = _statements(cfg)
    merged: dict[str, dict] = {}
    failures = 0
    for path in sorted((cfg.out_dir / "map_reads").glob("*.json")):
        reads = json.loads(path.read_text(encoding="utf-8"))["reads"]
        for read in reads:
            errs = _validate_map_read(read, corpus, stmts)
            if read.get("item_id") in merged:
                errs.append("duplicate read")
            if errs:
                failures += 1
                print(f"FAIL {path.name} {read.get('item_id')}: {'; '.join(errs)}")
                continue
            merged[read["item_id"]] = {**read, "source_file": path.name}
    for path in sorted((cfg.out_dir / "map_review").glob("t*_b*.txt")):
        wanted = re.findall(r"^=== ITEM (\S+)", path.read_text(encoding="utf-8"), re.M)
        missing = [w for w in wanted if w not in merged]
        if missing:
            failures += len(missing)
            print(f"MISSING {path.name}: {len(missing)} items unread, e.g. {missing[:3]}")
    write_json(cfg.out_dir / "item_map.json", {"code": cfg.code, "reads": merged})
    worthy = sum(r["card_worthy"] for r in merged.values())
    print(f"item_map: {len(merged)} reads ({worthy} card-worthy), {failures} failures")
    return 1 if failures else 0


def cluster(cfg: SubjectConfig, topic: str) -> int:
    corpus = {r["item_id"]: r for r in _corpus(cfg)}
    stmts = _statements(cfg)
    reads = read_json(cfg.out_dir / "item_map.json")["reads"]
    all_sittings = sorted({sitting(r["paper"]) for r in corpus.values()})
    groups: dict[str, list[dict]] = defaultdict(list)
    for item_id, read in reads.items():
        if not read["card_worthy"]:
            continue
        for ref in read["spec_refs"]:
            if stmts[ref]["topic"] == topic:
                item = corpus[item_id]
                groups[ref].append({"item_id": item_id, "label": f"{item['paper']} {item['label']}",
                                    "marks": item["marks"], "kind": item["kind"],
                                    "choose": item["choose"], "fact": read["fact"],
                                    "points": item["points"]})
    out = []
    for ref, s in stmts.items():
        if s["topic"] != topic:
            continue
        items = groups.get(ref, [])
        out.append({"ref": ref, "text": s["text"], "physics_only": s["physics_only"],
                    "know_and_use": s["know_and_use"],
                    "examined": len({sitting(i["item_id"].split("|")[0]) for i in items}),
                    "items": items})
    write_json(cfg.out_dir / f"clusters_t{topic}.json",
               {"code": cfg.code, "topic": topic, "sittings_total": len(all_sittings), "statements": out})
    lines = [f"Topic {topic} — {len(all_sittings)} sittings since {cfg.first_year}"]
    for c in out:
        lines.append(f"\n##### {c['ref']} examined in {c['examined']} sittings"
                     f"{' [PHYSICS ONLY]' if c['physics_only'] else ''}{' [KNOW AND USE]' if c['know_and_use'] else ''}"
                     f"\n{c['text']}")
        for i in c["items"]:
            lines.append(f"=== {i['item_id']} ({i['label']}, {i['marks']}m, {i['kind']}"
                         + (f" any {i['choose']}" if i["choose"] else "") + f") FACT: {i['fact']}")
            lines.extend(_fmt_point(p) for p in i["points"])
    (cfg.out_dir / f"clusters_t{topic}.txt").write_text("\n".join(lines), encoding="utf-8")
    print(f"clusters_t{topic}: {sum(1 for c in out if c['items'])}/{len(out)} statements have exam items, "
          f"{sum(len(c['items']) for c in out)} item links")
    return 0


def run(cfg: SubjectConfig, step: str, *, topic: str | None) -> int:
    from lib import flashcards_cards

    needs_topic = {"dump-map", "cluster", "merge-cards", "audit"}
    if step in needs_topic and not topic:
        raise SystemExit(f"{step} needs --topic")
    if step == "dump-map":
        return dump_map(cfg, topic)
    if step == "merge-map":
        return merge_map(cfg)
    if step == "cluster":
        return cluster(cfg, topic)
    return flashcards_cards.run(cfg, step, topic=topic)
