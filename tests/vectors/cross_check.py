#!/usr/bin/env python3
"""Third, language-independent recomputation of tests/vectors/reference-vectors.json (SPEC §4).

Uses only the Python standard library (hmac, hashlib, fractions) and shares no code with the
TypeScript oracle. Run by hand: `python3 tests/vectors/cross_check.py`. Exit code 0 = all match.
"""
import hashlib
import hmac
import json
import math
import pathlib
import sys
from fractions import Fraction

DRAW_SPACE = 2**52


def raw_cents(draw: int, house_edge: str) -> int:
    raw = (1 - Fraction(house_edge)) / (1 - Fraction(draw, DRAW_SPACE))
    return math.floor(raw * 100)


def crash_point_cents(draw: int, house_edge: str, max_cents: int) -> int:
    return min(max(100, raw_cents(draw, house_edge)), max_cents)


def main() -> int:
    path = pathlib.Path(__file__).with_name("reference-vectors.json")
    data = json.loads(path.read_text(encoding="utf-8"))
    errors = 0
    for v in data["seedVectors"]:
        digest = hmac.new(bytes.fromhex(v["seed"]), v["publicSalt"].encode("utf-8"), hashlib.sha256).hexdigest()
        draw = int(digest[:13], 16)
        got = (digest, str(draw), str(raw_cents(draw, v["houseEdge"])),
               crash_point_cents(draw, v["houseEdge"], v["maxMultiplierCents"]))
        want = (v["digest"], v["draw"], v["rawCents"], v["crashPointCents"])
        if got != want:
            errors += 1
            print(f"MISMATCH seed vector {v['name']}: {got} != {want}")
    for v in data["drawVectors"]:
        draw = int(v["draw"])
        got = (str(raw_cents(draw, v["houseEdge"])), crash_point_cents(draw, v["houseEdge"], v["maxMultiplierCents"]))
        want = (v["rawCents"], v["crashPointCents"])
        if got != want:
            errors += 1
            print(f"MISMATCH draw vector {v['name']}: {got} != {want}")
    for v in data["chainVectors"]:
        if hashlib.sha256(bytes.fromhex(v["seed"])).hexdigest() != v["seedHash"]:
            errors += 1
            print(f"MISMATCH chain vector {v['seed']}")
    total = len(data["seedVectors"]) + len(data["drawVectors"]) + len(data["chainVectors"])
    print(f"{total - errors}/{total} vectors match")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
