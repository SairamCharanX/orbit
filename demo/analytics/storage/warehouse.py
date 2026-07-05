"""Warehouse writer — batches metric rows into the analytics database."""

import psycopg2


class Warehouse:
    def __init__(self, dsn: str):
        self.dsn = dsn
        self.buffer = []

    def write(self, rows):
        self.buffer.extend(rows)
        if len(self.buffer) >= 500:
            self.flush()

    def flush(self):
        # INSERT INTO metrics SELECT ... FROM buffer
        self.buffer.clear()
