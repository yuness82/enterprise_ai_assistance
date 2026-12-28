import unittest
from types import SimpleNamespace
from migrate_tenant_scope import inspect_and_migrate_points


class _FakeQdrantClient:
    def __init__(self, records):
        self.records = records
        self.updated = []

    def scroll(self, collection_name, limit=100, offset=None, with_payload=True, with_vectors=False):
        return self.records, None

    def set_payload(self, collection_name, payload, points):
        self.updated.append((collection_name, payload, list(points)))
        for rec in self.records:
            if rec.id in points:
                rec.payload.update(payload)


class TestTenantIsolationAndMigration(unittest.TestCase):
    def test_dry_run_detects_unscoped_vectors_without_mutating(self):
        records = [
            SimpleNamespace(id="p1", payload={"document_id": "d1", "organization_id": "org-a"}),
            SimpleNamespace(id="p2", payload={"document_id": "d2"}),
            SimpleNamespace(id="p3", payload={"document_id": "d3", "organization_id": ""}),
        ]
        client = _FakeQdrantClient(records)
        summary = inspect_and_migrate_points(client, "enterprise_docs", dry_run=True)
        self.assertEqual(summary["scanned"], 3)
        self.assertEqual(summary["unscoped_found"], 2)
        self.assertEqual(summary["remediated"], 0)
        self.assertEqual(client.updated, [])

    def test_apply_quarantines_unscoped_vectors_by_default(self):
        records = [
            SimpleNamespace(id="p1", payload={"document_id": "d1", "organization_id": "org-a"}),
            SimpleNamespace(id="p2", payload={"document_id": "d2"}),
        ]
        client = _FakeQdrantClient(records)
        summary = inspect_and_migrate_points(client, "enterprise_docs", dry_run=False)
        self.assertEqual(summary["remediated"], 1)
        self.assertEqual(records[1].payload["organization_id"], "__quarantined__")
        self.assertTrue(records[1].payload["is_quarantined"])


if __name__ == "__main__":
    unittest.main()
