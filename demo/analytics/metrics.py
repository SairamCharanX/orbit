"""Metric rollup helpers."""

from collections import Counter


def rollup(events):
    counts = Counter(e.get("type", "unknown") for e in events)
    return [{"metric": k, "count": v} for k, v in counts.items()]
