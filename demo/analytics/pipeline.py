"""Streaming aggregation pipeline."""

from kafka import KafkaProducer

from analytics.collectors.events import EventCollector
from analytics.storage.warehouse import Warehouse
from analytics.metrics import rollup


class Pipeline:
    def __init__(self, collector: EventCollector, warehouse: Warehouse):
        self.collector = collector
        self.warehouse = warehouse

    def run(self):
        for batch in self.collector.batches():
            aggregated = rollup(batch)
            self.warehouse.write(aggregated)
