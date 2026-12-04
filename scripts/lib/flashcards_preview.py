"""Static HTML preview of every topic's cards, for reviewing them before anything ships.

Layout: a deck of flip cards in the centre (previous / next, progress, Missed / Partly / Got it),
the card's past-paper questions on the left, and the chosen question or its mark scheme on
the right (local segment PDFs). A topic menu in the header switches decks; the "With the paper"
section holds question parts that need the paper's own diagram or data.
Styling uses the GradeMax design-refresh colours; CSS and JS live in flashcards_preview_assets/.
"""
from __future__ import annotations

import html
import json
import os
import re
from pathlib import Path

from lib.flashcards_pipeline import SubjectConfig, read_json

SESSIONS = {"jan": "January", "may-jun": "June", "oct-nov": "November"}
ASSETS = Path(__file__).resolve().parent / "flashcards_preview_assets"
FONT = ("<link rel=preconnect href=https://fonts.googleapis.com>"
        "<link rel=stylesheet href='https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400..900&display=swap'>")

BODY = """
<header>
  <div class="brand">Grade<span>Max</span></div>
  <div class="topicbox"><div class="crumb">{crumb}</div>
    <button class="topicbtn" id="topicbtn" aria-haspopup="listbox" aria-expanded="false">
      <span id="topicname"></span> <i>▾</i></button>
    <div class="topicmenu" id="topicmenu" role="listbox" hidden></div></div>
  <div class="chips"><button class="chip on" data-t="all">All cards</button>
    <button class="chip" data-t="1">Tier 1 · Basics</button><button class="chip" data-t="2">Tier 2 · Explain</button>
    <button class="chip" data-t="3">Tier 3 · Extended</button>
    <button class="chip paperchip" data-t="paper">With the paper</button></div>
  <div class="score" id="score">Not scored yet</div>
  <button class="theme" id="theme" title="Light or dark theme">☀</button>
</header>
<div class="app">
  <aside class="pane"><h3>Seen in past papers</h3><div class="papers" id="papers"></div></aside>
  <main class="centre">
    <div class="progress"><span id="count"></span><div class="bar"><i id="bar"></i></div></div>
    <div class="deck">
      <div class="ghost g2" id="g2"></div><div class="ghost g1" id="g1"></div>
      <div class="mover" id="mover"><div class="card" id="card">
        <div class="face" id="front"></div><div class="face back" id="back"></div></div></div>
    </div>
    <div class="controls">
      <button class="nav" id="prev" title="Previous (←)">‹</button>
      <button class="primary" id="flipbtn">Reveal answer</button>
      <div class="rate" id="rate"><button class="r0" data-v="0">Missed</button>
        <button class="r1" data-v="0.5">Partly</button><button class="r2" data-v="1">Got it</button></div>
      <button class="nav" id="next" title="Next (→)">›</button>
    </div>
    <div class="keys">Space: flip · ← →: move through the deck · 1 / 2 / 3: Missed / Partly / Got it</div>
  </main>
  <section class="pane viewer">
    <div class="viewer-head"><div class="viewer-title" id="vtitle"></div>
      <div class="toggle"><button data-d="qp" class="on">Question</button><button data-d="ms">Mark scheme</button></div>
      <a class="open" id="open" target="_blank" hidden>Open ↗</a></div>
    <div class="empty" id="vempty">Choose a past-paper question on the left to see it here, then switch to its mark scheme.</div>
    <iframe id="frame" title="Past-paper question" hidden></iframe>
  </section>
</div>
"""


def _paper_label(paper: str) -> str:
    year, session, comp = paper.split("_")
    m = re.match(r"P?(\d)P?(R?)", comp)
    num = f"{m.group(1)}{m.group(2)}" if m else comp
    return f"{SESSIONS.get(session, session)} {year} Paper {num}"


def _with_links(cards: list[dict], rel) -> list[dict]:
    return [{**c, "questions": [{**q, "qp": rel(q["qp"]), "ms": rel(q["ms"]), "name": _paper_label(q["paper"])}
                                for q in c["questions"]]} for c in cards]


def _topics(cfg: SubjectConfig, rel) -> tuple[list[dict], int]:
    topics, sittings_total = [], 0
    for number, name in cfg.topics.items():
        path = cfg.out_dir / f"cards_t{number}.json"
        if not path.exists():
            continue
        merged = read_json(path)
        clusters = read_json(cfg.out_dir / f"clusters_t{number}.json")
        sittings_total = max(sittings_total, clusters["sittings_total"])
        topics.append({"number": number, "name": name, "cards": _with_links(merged["cards"], rel),
                       "paper_cards": _with_links(merged.get("paper_cards", []), rel)})
    return topics, sittings_total


def write_preview(cfg: SubjectConfig) -> int:
    """One page for every topic that has merged cards (cards_t<N>.json)."""
    out = cfg.out_dir / "preview.html"
    root = cfg.rebuild_dir.parents[3]  # repo root

    def rel(repo_path: str) -> str:
        return os.path.relpath(root / repo_path, out.parent).replace(os.sep, "/")

    topics, sittings_total = _topics(cfg, rel)
    if not topics:
        raise SystemExit("no merged cards yet; run merge-cards first")
    payload = json.dumps({"sittings": sittings_total, "topics": topics}, ensure_ascii=False)
    payload = payload.replace("</", "<\\/")
    crumb = f"Edexcel IGCSE {cfg.name} ({cfg.code}) · Flashcards · preview"
    body = BODY.replace("{crumb}", html.escape(crumb))
    css = (ASSETS / "preview.css").read_text(encoding="utf-8")
    js = (ASSETS / "preview.js").read_text(encoding="utf-8")
    page = ("<!doctype html><html lang=en class=dark><head><meta charset=utf-8>"
            "<meta name=viewport content='width=device-width,initial-scale=1'>"
            f"<title>{html.escape(cfg.name)} flashcards · {cfg.code}</title>{FONT}<style>{css}</style></head><body>"
            f"{body}<script type='application/json' id='cards'>{payload}</script><script>{js}</script></body></html>")
    out.write_text(page, encoding="utf-8")
    counts = ", ".join(f"T{t['number']} {len(t['cards'])}+{len(t['paper_cards'])}" for t in topics)
    print(f"wrote {out} (cards + with-the-paper per topic: {counts})")
    return 0
