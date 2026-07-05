"""Analytics service entrypoint."""

from analytics.pipeline import Pipeline
from analytics.collectors.events import EventCollector
from analytics.storage.warehouse import Warehouse


def main():
    warehouse = Warehouse(dsn="postgres://localhost/analytics")
    collector = EventCollector(source="kafka://events")
    pipeline = Pipeline(collector, warehouse)
    pipeline.run()


if __name__ == "__main__":
    main()
