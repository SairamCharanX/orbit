"""Event stream collector."""

import json

import redis


class EventCollector:
    def __init__(self, source: str):
        self.source = source

    def batches(self, size: int = 100):
        # Simplified stand-in for a real consumer loop.
        yield [json.loads('{"type": "page_view"}') for _ in range(size)]
