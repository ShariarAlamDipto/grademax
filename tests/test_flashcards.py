"""Tests for the flashcard pipeline helpers (scripts/lib/flashcards_*.py).

Run: .venv/Scripts/python -X utf8 -m unittest tests/test_flashcards.py
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from lib.flashcards_cards import _card_marks, _support, check_card, possible_duplicates  # noqa: E402
from lib.flashcards_paper import build_paper_cards  # noqa: E402
from lib.flashcards_corpus import question_texts  # noqa: E402
from lib.flashcards_spec import check_statements, parse_statements  # noqa: E402
from lib.flashcards_steps import clean_question_text, sitting  # noqa: E402

TOPICS = {"1": "Forces and motion", "2": "Electricity"}

SPEC = """Contents
1.1
2
Electricity
(a)
Units
Students should:
2.1
use the following units: ampere (A), volt (V)
(b)
Mains electricity
Students should:
2.2
know and use the relationship between power, current and voltage:
power = current × voltage
Pearson Edexcel International GCSE in Physics
Specification – Issue 4 – September 2024 © Pearson Education Limited 2024
15
2.3P explain some uses of electrostatic charges
4 Assessment information
"""


class SpecParsing(unittest.TestCase):
    def test_statements_flags_and_subtopics(self) -> None:
        stmts = parse_statements(SPEC, start_marker="2.1", end_marker="Assessment information",
                                 topics=TOPICS)
        self.assertEqual([s.ref for s in stmts], ["2.1", "2.2", "2.3P"])
        self.assertEqual(stmts[0].subtopic_name, "Units")
        self.assertEqual(stmts[1].subtopic, "b")
        self.assertTrue(stmts[1].know_and_use)
        self.assertIn("power = current × voltage", stmts[1].text)
        self.assertNotIn("Pearson", stmts[1].text)
        self.assertTrue(stmts[2].physics_only)
        self.assertFalse(stmts[0].physics_only)
        self.assertEqual(check_statements(stmts), [])

    def test_missing_marker_raises(self) -> None:
        with self.assertRaises(ValueError):
            parse_statements(SPEC, start_marker="9.9", end_marker="x", topics=TOPICS)

    def test_gap_in_numbering_is_reported(self) -> None:
        stmts = parse_statements(SPEC.replace("2.2\n", "2.5\n"), start_marker="2.1",
                                 end_marker="Assessment information", topics=TOPICS)
        self.assertTrue(any("not consecutive" in p for p in check_statements(stmts)))


class CorpusParsing(unittest.TestCase):
    def test_question_text_with_nested_label(self) -> None:
        txt = ("=== UNIT 2019_jan_P1 | Q2 | unit a (2(a)) | 2 marks\ndraft status: X\n"
               "--- QUESTION TEXT\nWhich symbol is an LDR?\n--- SCHEME ITEMS\n[a] 1 mark\n"
               "=== UNIT 2019_jan_P1 | Q2 | unit b.ii (2(b)(ii)) | 1 marks\n--- QUESTION TEXT\nState P = IV.\n")
        out = question_texts(txt)
        self.assertEqual(out[(2, "a")], "Which symbol is an LDR?")
        self.assertEqual(out[(2, "b.ii")], "State P = IV.")

    def test_clean_question_text(self) -> None:
        raw = "DO NOT WRITE IN THIS AREA\n*P61936A0632*\n\t\n2 This question\n6\nTurn over\n(a) State"
        self.assertEqual(clean_question_text(raw), "2 This question\n(a) State")

    def test_sitting_merges_components_and_variants(self) -> None:
        self.assertEqual(sitting("2022_may-jun_P1R"), "2022_may-jun")
        self.assertEqual(sitting("2026_may-jun_P2P"), "2026_may-jun")


def _fixture():
    corpus = {"p|1|a|0": {"points": [{"text": "fuse wire melts", "accept": ["fuse blows"]}]},
              "p|1|a|1": {"points": [{"text": "circuit is broken", "accept": []}]}}
    item_map = {"p|1|a|0": {"spec_refs": ["2.2"]}, "p|1|a|1": {"spec_refs": ["2.7"]}}
    stmts = {"2.2": {"topic": "2"}, "2.7": {"topic": "2"}, "1.1": {"topic": "1"}}
    return corpus, item_map, stmts


def _card(**kw) -> dict:
    card = {"id": "c1", "spec_ref": "2.2", "tier": 1, "type": "recall", "answer_kind": "points",
            "front": "What happens to a fuse when the current is too high?",
            "back": [{"text": "the fuse wire melts", "marks": 1, "sources": ["p|1|a|0"]}]}
    return {**card, **kw}


class CardChecks(unittest.TestCase):
    def setUp(self) -> None:
        self.corpus, self.item_map, self.stmts = _fixture()

    def check(self, card: dict) -> list[str]:
        return check_card(card, corpus=self.corpus, item_map=self.item_map, stmts=self.stmts, topic="2")

    def test_valid_card(self) -> None:
        self.assertEqual(self.check(_card()), [])

    def test_source_must_be_mapped_to_the_card_statement(self) -> None:
        bad = _card(back=[{"text": "circuit breaks", "marks": 1, "sources": ["p|1|a|1"]}])
        self.assertTrue(any("not mapped to 2.2" in e for e in self.check(bad)))

    def test_unsourced_point_fails(self) -> None:
        bad = _card(back=[{"text": "made up", "marks": 1, "sources": []}])
        self.assertTrue(any("cites no source" in e for e in self.check(bad)))

    def test_spec_source_only_for_own_statement(self) -> None:
        self.assertEqual(self.check(_card(back=[{"text": "P = IV", "marks": 1, "sources": ["spec:2.2"]}])), [])
        bad = _card(back=[{"text": "x", "marks": 1, "sources": ["spec:2.7"]}])
        self.assertTrue(any("another statement" in e for e in self.check(bad)))

    def test_tier1_mark_cap_and_any_n(self) -> None:
        big = _card(back=[{"text": f"p{i}", "marks": 1, "sources": ["spec:2.2"]} for i in range(3)])
        self.assertTrue(any("tier 1 card worth 3" in e for e in self.check(big)))
        any2 = _card(answer_kind="any_n", choose=2, back=big["back"])
        self.assertEqual(_card_marks(any2), 2)
        self.assertEqual(self.check(any2), [])
        self.assertTrue(any("needs choose" in e for e in self.check(_card(answer_kind="any_n"))))

    def test_wrong_topic_statement(self) -> None:
        self.assertTrue(self.check(_card(spec_ref="1.1")))

    def test_support_score(self) -> None:
        item = [self.corpus["p|1|a|0"]]
        self.assertGreaterEqual(_support("the fuse wire melts", item), 0.99)
        self.assertLess(_support("electrons gain kinetic energy", item), 0.3)


class SymbolsAndDuplicates(unittest.TestCase):
    def setUp(self) -> None:
        self.corpus, self.item_map, self.stmts = _fixture()

    def test_symbol_card_needs_known_symbol(self) -> None:
        good = _card(type="symbol", symbol="ldr", back=[{"text": "LDR", "marks": 1, "sources": ["spec:2.2"]}])
        bad = {**good, "symbol": "toaster"}
        check = lambda c: check_card(c, corpus=self.corpus, item_map=self.item_map, stmts=self.stmts, topic="2")
        self.assertEqual(check(good), [])
        self.assertTrue(any("known symbol" in e for e in check(bad)))

    def test_duplicates_found_but_symbol_cards_skipped(self) -> None:
        a = _card(id="a")
        b = _card(id="b", front="What happens to a fuse when the current is too high??")
        s1 = _card(id="s1", type="symbol", symbol="lamp", front="Which component is this?")
        s2 = _card(id="s2", type="symbol", symbol="fuse", front="Which component is this?")
        pairs = {(x, y) for x, y, _ in possible_duplicates([a, b, s1, s2])}
        self.assertIn(("a", "b"), pairs)
        self.assertNotIn(("s1", "s2"), pairs)


class PaperCards(unittest.TestCase):
    def test_groups_non_card_worthy_items_by_question_part(self) -> None:
        base = {"paper": "2023_may-jun_P1", "question": 2, "unit": "c", "page_id": "pid", "qp": "q.pdf",
                "ms": "m.pdf", "live_topics": ["2"], "marks": 1}
        corpus = {
            "x|0": {**base, "item_id": "x|0", "label": "2(c)(i)", "points": [{"text": "plot points", "marks": 1}]},
            "x|1": {**base, "item_id": "x|1", "label": "2(c)(ii)", "points": [{"text": "line of best fit", "marks": 1,
                                                                             "reject": ["dot to dot"]}]},
            "y|0": {**base, "item_id": "y|0", "unit": "a", "label": "2(a)", "points": [{"text": "fact", "marks": 1}]},
        }
        item_map = {"x|0": {"card_worthy": False, "spec_refs": ["2.9"], "reason": "plot"},
                    "x|1": {"card_worthy": False, "spec_refs": ["2.9"], "reason": "curve"},
                    "y|0": {"card_worthy": True, "spec_refs": ["2.9"], "reason": "fact"}}
        stmts = {"2.9": {"topic": "2"}}
        cards = build_paper_cards(corpus, item_map, stmts, "2", "4PH1")
        self.assertEqual(len(cards), 1)
        card = cards[0]
        self.assertEqual(card["marks"], 2)
        self.assertEqual([p["label"] for p in card["back"]], ["2(c)(i)", "2(c)(ii)"])
        self.assertEqual(card["reject"], ["dot to dot"])
        self.assertEqual(card["questions"][0]["page_id"], "pid")
        self.assertEqual(build_paper_cards(corpus, item_map, stmts, "3", "4PH1"), [])


if __name__ == "__main__":
    unittest.main()
