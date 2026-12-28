# Test Matrix (Verified 2026-12-28 — p4)

| Test Suite | File | Scope | Status |
|---|---|---|---|
| Root Lint / Typecheck | `package.json` (`npm run lint`) | Packages build + `ai-api` `tsc --noEmit` | **PASS** |
| Database Abstractions | `packages/database-abstractions/tests/database-abstractions.spec.ts` | SQL identifier safety, 4 DB dialects, dry-run migrations | **PASS (4/4)** |
| Conversations & MongoDB | `apps/ai-api/tests/conversations-mongodb.spec.ts` | Persistence, redaction, deletion, outage policy | **PASS (4/4)** |
| Enterprise Modernization (Phases 1–8) | `apps/ai-api/tests/enterprise-platform.spec.ts` | Multi-tenancy, AI Gateway, RAM policy, KG, Agents/Tools/MCP, Workflows, Guardrails, Governance, Eval, Onboarding | **PASS (4/4)** |
| Phases B, D, E Remediation (`p3`) | `apps/ai-api/tests/p3-remediation.spec.ts` | Real HTTP model readiness, no fake LLM output, RAM persistence, Agent+Gateway, Workflow TTL `EXPIRED`, `PlatformStateService` restart persistence | **PASS (3/3)** |
| Phases A–E Remediation (`p4`) | `apps/ai-api/tests/p4-remediation.spec.ts` | Cross-org Agent/Tool isolation, permission-gated menus, missing-tool workflow rejection, concurrency slot enforcement & timeout | **PASS (3/3)** |
| Core Security & Integration | `apps/ai-api/tests/security-and-integration.spec.ts` | Setup bootstrap, Public isolation, SSE streaming | **PASS (3/3)** |
| Security, Storage & Backup | `apps/ai-api/tests/security-storage-backup.spec.ts` | MongoDB CIDR, storage migration, AES-256-GCM backup/restore | **PASS (4/4)** |
| Phase A Multi-Tenant Isolation | `apps/ai-api/tests/tenant-isolation.spec.ts` | Cross-tenant document publish/archive denial, `organizationId` retrieval scope, FAQ isolation | **PASS (2/2)** |
| Qdrant Tenant Migration Utility | `services/rag-engine/test_tenant_migration.py` | Dry-run scan & quarantine of unscoped Qdrant vectors | **PASS (2/2)** |
| LLM Server No-Fake-Fallback | `services/llm-server/test_llm_server.py` | HTTP 503 when `_llm is None` | **BLOCKED_ON_HOST** (`ModuleNotFoundError: No module named 'fastapi'`; requires Docker container deps) |
| Document Worker Parser | `services/document-worker/test_parser.py` | CSV/HTML extraction & chunking | **BLOCKED_ON_HOST** (`ModuleNotFoundError: No module named 'fitz'`; requires Docker container deps) |
