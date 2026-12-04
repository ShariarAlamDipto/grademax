"""Card reads -> validated cards, the audit, and the static review preview.

A card read (flashcards/card_reads/t<topic>.json) is written by reading clusters_t<topic>.txt:
  {"cards": [{
     "id": "4PH1-2.13-01", "spec_ref": "2.13", "tier": 1, "type": "equation",
     "front": "...",
     "back": [{"text": "...", "marks": 1, "sources": ["<item_id>" | "spec:2.13"]}],
     "answer_kind": "points" | "any_n", "choose": null | N,
     "accept": [...], "reject": [...],
     "links": ["<item_id>", ...]      # optional extra practice questions for this statement
  }]}
Every back point cites the scheme items (or the specification statement) that support it.
The typed-answer checker planned for later reads the same fields (answer_kind, choose,
back[].text, accept, reject), so cards never need rewriting to add it.
"""
from __future__ import annotations

import json
import re
from collections import Counter

from lib.flashcards_pipeline import SubjectConfig, read_json, write_json
from lib.flashcards_steps import CARD_TYPES, TIER1_MAX_MARKS, TIERS, sitting

STOP = set("a an the of to in on and or is are be by for with as at it its that this from into than "
           "when which what if not no does do".split())
SUPPORT_WARN = 0.3
DUPLICATE_FRONT = 0.6   # word overlap of two fronts that flags a possible duplicate
DUPLICATE_BACK = 0.7    # word overlap of two backs on the same statement
# Circuit symbols the preview can draw (scripts/lib/flashcards_preview_assets/preview.js SYMBOLS).
SYMBOLS = {"cell", "battery", "switch", "lamp", "resistor", "variable_resistor", "ldr", "thermistor",
           "diode", "led", "ammeter", "voltmeter", "fuse", "ac_supply"}


def _stem(word: str) -> str:
    return word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith("ss") else word


def _words(text: str) -> set[str]:
    return {_stem(w) for w in re.findall(r"[a-zA-Zα-ωΩ]+", text.lower()) if w not in STOP and len(w) > 2}


def _support(point: str, sources: list[dict]) -> float:
    """Share of the point's content words found in its cited scheme points (a review hint)."""
    want = _words(point)
    if not want:
        return 1.0
    have: set[str] = set()
    for item in sources:
        for p in item["points"]:
            have |= _words(" ".join([p["text"], *p.get("accept", [])]))
    return len(want & have) / len(want)


def _card_marks(card: dict) -> int:
    if card.get("answer_kind") == "any_n" and card.get("choose"):
        return int(card["choose"])
    return sum(int(p.get("marks", 0)) for p in card["back"])


def check_card(card: dict, *, corpus: dict, item_map: dict, stmts: dict, topic: str) -> list[str]:
    errs: list[str] = []
    ref = card.get("spec_ref")
    if ref not in stmts or stmts[ref]["topic"] != topic:
        return [f"spec_ref {ref!r} is not a topic {topic} statement"]
    if card.get("tier") not in TIERS:
        errs.append(f"tier {card.get('tier')!r}")
    if card.get("type") not in CARD_TYPES:
        errs.append(f"type {card.get('type')!r}")
    if card.get("type") == "symbol" and card.get("symbol") not in SYMBOLS:
        errs.append(f"symbol card needs a known symbol, not {card.get('symbol')!r}")
    if card.get("answer_kind") not in ("points", "any_n"):
        errs.append("answer_kind must be points or any_n")
    if card.get("answer_kind") == "any_n" and not card.get("choose"):
        errs.append("any_n card needs choose")
    front = (card.get("front") or "").strip()
    if not front or len(front) > 220:
        errs.append("front empty or longer than 220 characters")
    if not card.get("back"):
        errs.append("back is empty")
    for i, point in enumerate(card.get("back") or []):
        srcs = point.get("sources") or []
        if not (point.get("text") or "").strip():
            errs.append(f"back[{i}] has no text")
        if not srcs:
            errs.append(f"back[{i}] cites no source")
        for s in srcs:
            if s.startswith("spec:"):
                if s[5:] != ref:
                    errs.append(f"back[{i}] cites another statement {s}")
            elif s not in corpus:
                errs.append(f"back[{i}] cites unknown item {s}")
            elif ref not in item_map.get(s, {}).get("spec_refs", []):
                errs.append(f"back[{i}] cites {s}, which is not mapped to {ref}")
    for s in card.get("links") or []:
        if s not in corpus or ref not in item_map.get(s, {}).get("spec_refs", []):
            errs.append(f"link {s} is not an item mapped to {ref}")
    if card.get("tier") == 1 and _card_marks(card) > TIER1_MAX_MARKS:
        errs.append(f"tier 1 card worth {_card_marks(card)} marks (max {TIER1_MAX_MARKS})")
    return errs


def _enrich(card: dict, corpus: dict, stmts: dict) -> dict:
    item_ids = []
    for p in card["back"]:
        item_ids += [s for s in p["sources"] if not s.startswith("spec:")]
    item_ids += card.get("links") or []
    seen, questions = set(), []
    for item_id in item_ids:
        it = corpus[item_id]
        key = (it["paper"], it["question"])
        if key in seen:
            continue
        seen.add(key)
        questions.append({"page_id": it["page_id"], "paper": it["paper"], "question": it["question"],
                          "label": it["label"], "qp": it["qp"], "ms": it["ms"]})
    questions.sort(key=lambda q: q["paper"], reverse=True)
    s = stmts[card["spec_ref"]]
    return {**card, "topic": s["topic"], "spec_text": s["text"], "physics_only": s["physics_only"],
            "marks": _card_marks(card), "examined": len({sitting(q["paper"]) for q in questions}),
            "questions": questions}


def _load(cfg: SubjectConfig, topic: str):
    corpus = {r["item_id"]: r for r in read_json(cfg.out_dir / "corpus.json")["items"]}
    item_map = read_json(cfg.out_dir / "item_map.json")["reads"]
    stmts = {s["ref"]: s for s in read_json(cfg.out_dir / "spec_statements.json")["statements"]}
    cards = read_json(cfg.out_dir / "card_reads" / f"t{topic}.json")["cards"]
    return corpus, item_map, stmts, cards


def _overlap(a: set[str], b: set[str]) -> float:
    return len(a & b) / len(a | b) if a and b else 0.0


def possible_duplicates(cards: list[dict]) -> list[tuple[str, str, str]]:
    """Pairs of cards whose fronts, or backs on the same statement, say nearly the same thing."""
    found = []
    words = [(_words(c["front"]), _words(" ".join(p["text"] for p in c["back"]))) for c in cards]
    for i, a in enumerate(cards):
        for j in range(i + 1, len(cards)):
            b = cards[j]
            if a.get("symbol") and b.get("symbol"):
                continue  # symbol cards share one question; the drawings differ
            front = _overlap(words[i][0], words[j][0])
            back = _overlap(words[i][1], words[j][1]) if a["spec_ref"] == b["spec_ref"] else 0.0
            if front >= DUPLICATE_FRONT or (back >= DUPLICATE_BACK and front >= DUPLICATE_FRONT / 2):
                found.append((a["id"], b["id"], f"front {front:.2f}, back {back:.2f}"))
    return found


def merge_cards(cfg: SubjectConfig, topic: str) -> int:
    from lib.flashcards_paper import build_paper_cards

    corpus, item_map, stmts, cards = _load(cfg, topic)
    out, failures = [], 0
    ids = Counter(c.get("id") for c in cards)
    for card in cards:
        errs = check_card(card, corpus=corpus, item_map=item_map, stmts=stmts, topic=topic)
        if ids[card.get("id")] > 1:
            errs.append("duplicate id")
        if errs:
            failures += 1
            print(f"FAIL {card.get('id')}: {'; '.join(errs)}")
            continue
        out.append(_enrich(card, corpus, stmts))
    tier_rank = {t: i for i, t in enumerate(TIERS)}
    out.sort(key=lambda c: (tier_rank[c["tier"]], -c["examined"], c["spec_ref"], c["id"]))
    paper = build_paper_cards(corpus, item_map, stmts, topic, cfg.code)
    write_json(cfg.out_dir / f"cards_t{topic}.json",
               {"code": cfg.code, "topic": topic, "cards": out, "paper_cards": paper})
    print(f"cards_t{topic}: {len(out)} cards + {len(paper)} with-the-paper cards, {failures} failures; tiers "
          f"{dict(Counter(c['tier'] for c in out))}; types {dict(Counter(c['type'] for c in out))}")
    return 1 if failures else 0


def audit(cfg: SubjectConfig, topic: str) -> int:
    corpus, item_map, stmts, _ = _load(cfg, topic)
    cards = read_json(cfg.out_dir / f"cards_t{topic}.json")["cards"]
    fails, warns = [], []
    for item_id, read in item_map.items():
        it = corpus.get(item_id)
        if it is None or (read["qp_sha256"], read["ms_sha256"]) != (it["qp_sha256"], it["ms_sha256"]):
            fails.append(f"mapping read {item_id} is stale or orphaned")
    fronts = Counter(re.sub(r"\W+", " ", c["front"].lower()).strip() + "|" + (c.get("symbol") or "")
                     for c in cards)
    fails += [f"duplicate front: {f!r}" for f, n in fronts.items() if n > 1]
    for c in cards:
        errs = check_card(c, corpus=corpus, item_map=item_map, stmts=stmts, topic=topic)
        fails += [f"{c['id']}: {e}" for e in errs]
        if any(q["page_id"] is None for q in c["questions"]):
            fails.append(f"{c['id']}: a linked question has no live page id")
        for i, p in enumerate(c["back"]):
            items = [corpus[s] for s in p["sources"] if not s.startswith("spec:")]
            if items and _support(p["text"], items) < SUPPORT_WARN:
                warns.append(f"{c['id']} back[{i}] wording is far from its scheme points: {p['text']!r}")
    examined_refs = {ref for r in item_map.values() if r["card_worthy"] for ref in r["spec_refs"]
                     if stmts[ref]["topic"] == topic}
    carded = {c["spec_ref"] for c in cards}
    for ref in sorted(examined_refs - carded, key=lambda r: [int(x) for x in re.findall(r"\d+", r)]):
        warns.append(f"statement {ref} is examined but has no card")
    for a, b, why in possible_duplicates(cards):
        warns.append(f"possible duplicate: {a} and {b} ({why})")
    for w in warns:
        print("WARN", w)
    for f in fails:
        print("FAIL", f)
    write_json(cfg.out_dir / f"audit_t{topic}.json", {"failures": fails, "warnings": warns,
                                                       "cards": len(cards)})
    print(f"audit topic {topic}: {len(cards)} cards, {len(fails)} failures, {len(warns)} warnings")
    return 1 if fails else 0


def audit_all(cfg: SubjectConfig) -> int:
    """Possible duplicates between cards of DIFFERENT topics (each topic audit checks its own)."""
    cards = []
    for number in cfg.topics:
        path = cfg.out_dir / f"cards_t{number}.json"
        if path.exists():
            cards += read_json(path)["cards"]
    topic_of = {c["id"]: c["topic"] for c in cards}
    pairs = [(a, b, why) for a, b, why in possible_duplicates(cards) if topic_of[a] != topic_of[b]]
    for a, b, why in pairs:
        print(f"WARN cross-topic possible duplicate: {a} and {b} ({why})")
    print(f"audit-all: {len(cards)} cards, {len(pairs)} cross-topic pairs to review")
    return 0


def run(cfg: SubjectConfig, step: str, *, topic: str | None) -> int:
    if step == "merge-cards":
        return merge_cards(cfg, topic)
    if step == "audit":
        return audit(cfg, topic)
    if step == "audit-all":
        return audit_all(cfg)
    if step == "publish":
        from lib.flashcards_publish import publish

        return publish(cfg)
    if step == "preview":
        from lib.flashcards_preview import write_preview

        return write_preview(cfg)
    raise SystemExit(f"unknown step {step}")
