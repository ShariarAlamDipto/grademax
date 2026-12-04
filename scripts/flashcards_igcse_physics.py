"""Flashcards for Edexcel International GCSE Physics 4PH1 (plan: docs/flashcards-plan-2026-12-04.md).

Steps (run from the repo root):
  spec        parse data/analysis/specs/4PH1_spec.pdf into flashcards/spec_statements.json
  corpus      one row per 2019+ mark-scheme item -> flashcards/corpus.json (reads live pages, no writes)
  dump-map    --topic N: review text for mapping items to spec statements -> flashcards/map_review/
  merge-map   validate flashcards/map_reads/*.json -> flashcards/item_map.json
  cluster     --topic N: group mapped items per statement -> flashcards/clusters_<N>.json
  merge-cards validate flashcards/card_reads/*.json -> flashcards/cards.json
  audit       fail on unsourced back points, stale hashes, duplicate fronts, bad tiers
  audit-all   possible duplicates between topics
  preview     static HTML of the cards -> flashcards/preview.html
  publish     the deck the website reads -> src/data/flashcards/4PH1.json (reads live pages, no writes)

Usage: .venv/Scripts/python -X utf8 scripts/flashcards_igcse_physics.py <step> [--topic N]
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib.flashcards_pipeline import SubjectConfig, run_step  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]

CONFIG = SubjectConfig(
    code="4PH1",
    name="Physics",
    spec_pdf=ROOT / "data/analysis/specs/4PH1_spec.pdf",
    spec_start="1.1",
    spec_end="Assessment information",
    topics={
        "1": "Forces and motion", "2": "Electricity", "3": "Waves",
        "4": "Energy resources and energy transfers", "5": "Solids, liquids and gases",
        "6": "Magnetism and electromagnetism", "7": "Radioactivity and particles",
        "8": "Astrophysics",
    },
    rebuild_dir=ROOT / "data/analysis/live_rebuild/4PH1",
    first_year=2019,
    # The specification typesets these equations as fractions, so the PDF text layer comes
    # out scrambled. Each override was checked against the rendered specification page.
    text_overrides={
        "1.4": "know and use the relationship between average speed, distance moved and time taken: average speed = distance moved ÷ time taken",
        "1.6": "know and use the relationship between acceleration, change in velocity and time taken: acceleration = change in velocity ÷ time taken; a = (v − u) ÷ t",
        "1.28P": "use the relationship between force, change in momentum and time taken: force = change in momentum ÷ time taken; F = (mv − mu) ÷ t",
        "3.6": "use the relationship between frequency and time period: frequency = 1 ÷ time period; f = 1 ÷ T",
        "3.18": "know and use the relationship between refractive index, angle of incidence and angle of refraction: n = sin i ÷ sin r",
        "3.22": "know and use the relationship between critical angle and refractive index: sin c = 1 ÷ n",
        "4.4": "know and use the relationship between efficiency, useful energy output and total energy output: efficiency = (useful energy output ÷ total energy output) × 100%",
        "4.14": "know and use the relationship: kinetic energy = ½ × mass × speed²; KE = ½ × m × v²",
        "4.17": "use the relationship between power, work done (energy transferred) and time taken: power = work done ÷ time taken; P = W ÷ t",
        "5.3": "know and use the relationship between density, mass and volume: density = mass ÷ volume; ρ = m ÷ V",
        "5.5": "know and use the relationship between pressure, force and area: pressure = force ÷ area; p = F ÷ A",
        "5.21": "use the relationship between the pressure and Kelvin temperature of a fixed mass of gas at constant volume: p1 ÷ T1 = p2 ÷ T2",
        "5.22": "use the relationship between the pressure and volume of a fixed mass of gas at constant temperature: p1 × V1 = p2 × V2",
        "6.19P": "know and use the relationship between input (primary) and output (secondary) voltages and the turns ratio for a transformer: input (primary) voltage ÷ output (secondary) voltage = primary turns ÷ secondary turns; Vp ÷ Vs = np ÷ ns",
        "6.20P": "know and use the relationship: input power = output power; Vp × Ip = Vs × Is for 100% efficiency",
        "8.6": "use the relationship between orbital speed, orbital radius and time period: orbital speed = (2 × π × orbital radius) ÷ time period; v = 2πr ÷ T",
        "8.16P": "use the equation relating to change in wavelength, reference wavelength, velocity of a galaxy and the speed of light: change in wavelength ÷ reference wavelength = velocity of a galaxy ÷ speed of light; Δλ ÷ λ0 = v ÷ c",
    },
)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["spec", "corpus", "dump-map", "merge-map", "cluster",
                                     "merge-cards", "audit", "audit-all", "preview", "publish"])
    ap.add_argument("--topic", help="spec topic number (dump-map, cluster)")
    args = ap.parse_args()
    return run_step(CONFIG, args.step, topic=args.topic)


if __name__ == "__main__":
    raise SystemExit(main())
