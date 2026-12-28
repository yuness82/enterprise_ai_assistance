"""Safe migration & quarantine utility for unscoped Qdrant vectors.

Inspects Qdrant collection points lacking `organization_id` in their payload.
By default runs in dry-run mode (`dry_run=True`) and either assigns a specified
`default_organization_id` or quarantines (`is_quarantined=True`) / deletes them.
"""

from __future__ import annotations

import argparse
from typing import Any, Dict, List, Optional


def inspect_and_migrate_points(
    client: Any,
    collection_name: str,
    target_organization_id: Optional[str] = None,
    quarantine_unscoped: bool = True,
    dry_run: bool = True,
    batch_size: int = 100,
) -> Dict[str, int]:
    """Scan Qdrant points and remediate records missing `organization_id`."""
    scanned = 0
    unscoped_ids: List[Any] = []
    offset = None

    while True:
        records, next_offset = client.scroll(
            collection_name=collection_name,
            limit=batch_size,
            offset=offset,
            with_payload=True,
            with_vectors=False,
        )
        if not records:
            break
        for rec in records:
            scanned += 1
            payload = getattr(rec, "payload", None) or {}
            org = payload.get("organization_id")
            if not isinstance(org, str) or not org.strip():
                unscoped_ids.append(rec.id)
        if next_offset is None:
            break
        offset = next_offset

    remediated = 0
    if unscoped_ids and not dry_run:
        if target_organization_id and target_organization_id.strip():
            client.set_payload(
                collection_name=collection_name,
                payload={"organization_id": target_organization_id.strip()},
                points=unscoped_ids,
            )
            remediated = len(unscoped_ids)
        elif quarantine_unscoped:
            client.set_payload(
                collection_name=collection_name,
                payload={"organization_id": "__quarantined__", "is_quarantined": True},
                points=unscoped_ids,
            )
            remediated = len(unscoped_ids)

    return {
        "scanned": scanned,
        "unscoped_found": len(unscoped_ids),
        "remediated": remediated,
        "dry_run": int(dry_run),
    }


if __name__ == "__main__":
    from qdrant_client import QdrantClient
    import os

    parser = argparse.ArgumentParser(description="Migrate unscoped Qdrant vectors.")
    parser.add_argument("--collection", default=os.getenv("QDRANT_COLLECTION", "enterprise_docs"))
    parser.add_argument("--qdrant-url", default=os.getenv("QDRANT_URL", "http://qdrant:6333"))
    parser.add_argument("--target-org", default=None, help="Assign missing organization_id to this value.")
    parser.add_argument("--apply", action="store_true", help="Apply changes (otherwise dry-run).")
    args = parser.parse_args()

    qdrant = QdrantClient(url=args.qdrant_url)
    summary = inspect_and_migrate_points(
        client=qdrant,
        collection_name=args.collection,
        target_organization_id=args.target_org,
        dry_run=not args.apply,
    )
    print(summary)
