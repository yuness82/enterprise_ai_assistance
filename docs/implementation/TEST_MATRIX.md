# Test Matrix

| Test Suite | File | Scope | Status |
|---|---|---|---|
| Database Abstractions | `packages/database-abstractions/tests/database-abstractions.spec.ts` | SQL identifier safety, 4 DB dialects, dry-run migrations | PASS (4/4) |
| SSO Adapter | `services/sso-adapter/tests/response-mapper.spec.ts` | Nested JSONPath & array mapping | PASS (1/1) |
| SSO Config Sync | `services/sso-config-sync/tests/sync-service.spec.ts` | External DB column mapping | PASS (1/1) |
| Core Security & Integration | `apps/ai-api/tests/security-and-integration.spec.ts` | Setup bootstrap, Public isolation, SSE streaming | PASS (4/4) |
| Conversations & MongoDB | `apps/ai-api/tests/conversations-mongodb.spec.ts` | Persistence, redaction, deletion, outage policy | PASS (4/4) |
| Security, Storage & Backup | `apps/ai-api/tests/security-storage-backup.spec.ts` | MongoDB CIDR, storage migration, AES-256-GCM backup/restore | PASS (4/4) |
| Enterprise Modernization (Phases 1–8) | `apps/ai-api/tests/enterprise-platform.spec.ts` | Multi-tenancy, AI Gateway, RAM policy, KG, Agents/Tools/MCP, Workflows, Guardrails, Governance, Eval, Onboarding | PASS (4/4) |
