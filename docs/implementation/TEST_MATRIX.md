# Test Matrix (Verified 2026-12-28)

| Test Suite | File | Scope | Status |
|---|---|---|---|
| Database Abstractions | `packages/database-abstractions/tests/database-abstractions.spec.ts` | SQL identifier safety, 4 DB dialects, dry-run migrations | **PASS (4/4)** |
| Conversations & MongoDB | `apps/ai-api/tests/conversations-mongodb.spec.ts` | Persistence, redaction, deletion, outage policy | **PASS (4/4)** |
| Enterprise Modernization (Phases 1–8) | `apps/ai-api/tests/enterprise-platform.spec.ts` | Multi-tenancy, AI Gateway, RAM policy, KG, Agents/Tools/MCP, Workflows, Guardrails, Governance, Eval, Onboarding | **PASS (4/4)** |
| Phases B, D, E Remediation | `apps/ai-api/tests/p3-remediation.spec.ts` | Real HTTP model readiness, no fake LLM output, RAM persistence, Agent+Gateway integration, Workflow TTL `EXPIRED` | **PASS (2/2)** |
| Core Security & Integration | `apps/ai-api/tests/security-and-integration.spec.ts` | Setup bootstrap, Public isolation, SSE streaming | **PASS (3/3)** |
| Security, Storage & Backup | `apps/ai-api/tests/security-storage-backup.spec.ts` | MongoDB CIDR, storage migration, AES-256-GCM backup/restore | **PASS (4/4)** |
| Phase A Multi-Tenant Isolation | `apps/ai-api/tests/tenant-isolation.spec.ts` | Cross-tenant document publish/archive denial, `organizationId` retrieval scope, FAQ isolation | **PASS (2/2)** |
| Qdrant Tenant Migration Utility | `services/rag-engine/test_tenant_migration.py` | Dry-run scan & quarantine of unscoped Qdrant vectors | **PASS (2/2)** |
| Document Worker Parser | `services/document-worker/test_parser.py` | CSV/HTML extraction & chunking | **BLOCKED_ON_HOST** (`ModuleNotFoundError: No module named 'fitz'`; requires Docker container deps) |
