"""'With the paper' cards: question parts whose marks depend on the paper's own diagram, data,
graph or practical set-up (mapping reads with card_worthy = false).

They cannot stand alone as flashcards, so each one sends the student to the question PDF and
reveals the mark scheme exactly as Pearson printed it (no rewording, nothing invented).
One card per question part (paper, question, unit).
"""
from __future__ import annotations

from collections import defaultdict

from lib.flashcards_steps import sitting


def _topic_of(read: dict, item: dict, stmts: dict) -> str | None:
    refs = read.get("spec_refs") or []
    if refs and refs[0] in stmts:
        return stmts[refs[0]]["topic"]
    topics = item.get("live_topics") or []
    return topics[0] if topics else None


def _sub_label(item: dict) -> str:
    return item["label"]


def build_paper_cards(corpus: dict, item_map: dict, stmts: dict, topic: str, code: str) -> list[dict]:
    groups: dict[tuple, list[tuple[dict, dict]]] = defaultdict(list)
    for item_id, read in item_map.items():
        if read["card_worthy"]:
            continue
        item = corpus[item_id]
        if _topic_of(read, item, stmts) != topic:
            continue
        groups[(item["paper"], item["question"], item["unit"])].append((item, read))
    cards = []
    for (paper, question, unit), rows in groups.items():
        rows.sort(key=lambda r: r[0]["item_id"])
        first = rows[0][0]
        back, accept, reject, refs = [], [], [], []
        for item, read in rows:
            for p in item["points"]:
                back.append({"text": p["text"], "marks": p["marks"], "label": _sub_label(item),
                             "sources": [item["item_id"]]})
                accept += p.get("accept") or []
                reject += p.get("reject") or []
            refs += [r for r in read.get("spec_refs") or [] if r not in refs]
        marks = sum(item["marks"] for item, _ in rows)
        labels = sorted({item["label"] for item, _ in rows})
        cards.append({
            "id": f"{code}-P-{paper}-{question}-{unit}",
            "kind": "paper", "spec_ref": refs[0] if refs else None, "spec_refs": refs,
            "tier": None, "type": "paper", "answer_kind": "points", "marks": marks,
            "front": f"Question {', '.join(labels)}",
            "reasons": [read["reason"] for _, read in rows],
            "back": back, "accept": list(dict.fromkeys(accept)), "reject": list(dict.fromkeys(reject)),
            "examined": 1, "sitting": sitting(paper),
            "questions": [{"page_id": first["page_id"], "paper": paper, "question": question,
                           "label": labels[0], "qp": first["qp"], "ms": first["ms"]}],
        })
    cards.sort(key=lambda c: (c["questions"][0]["paper"], c["questions"][0]["question"], c["id"]), reverse=True)
    return cards
