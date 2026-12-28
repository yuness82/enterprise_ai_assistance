# Implementation Gap Analysis (Phase 0 Audit)

**Audit Date:** 2026-12-28  
**Target Specification:** `pr.md` (Enterprise AI Assistance Platform Modernization)

## Summary of Current Repository State

The existing repository provides a solid NestJS + Angular/WebComponent + Python FastAPI + Docker Compose foundation (`ai-api`, `ai-admin`, `ai-widget`, `sso-adapter`, `sso-config-sync`, `rag-engine`, `document-worker`, `embedding-server`, `llm-server`, `postgres`, `mongodb`, `qdrant`, `redis`, `nginx`).

## Capability-by-Capability Gap Classification

| Domain / Capability | Current Status | Gap & Action Required |
|---|---|---|
| **Multi-Organization & Tenant Isolation** | Not implemented | Add `organizations` registry, `organizationId` scoping across users, apps, menus, docs, conversations, AI profiles, and Qdrant filters. Enforce server-side `TenantGuard`. |
| **SSO & Standalone IAM + Public Access** | Implemented and verified | Preserve existing `SetupService`, `AuthService`, `AuthorizationService`, `SsoController`; add `organizationId` scoping. |
| **Multi-Database Providers (PG/MSSQL/Oracle/MySQL)** | Implemented and verified | Preserve `packages/database-abstractions`; add `organizations` & new domain tables to `MigrationEngine`. |
| **Navigation Intelligence** | Partially implemented | `RegistryController` supports keyword/synonym navigation; enhance with deterministic multi-tenant hierarchy & ambiguity clarification. |
| **Multimodal Document Intelligence** | Partially implemented | `document-worker` parses PDF/DOCX/XLSX/PPTX/HTML/TXT; extend with table/image/figure/layout element metadata, parser/OCR provenance, and untrusted-content guard. |
| **Enterprise Knowledge Graph** | Not implemented | Add `KnowledgeGraphService` (`knowledge_nodes`, `knowledge_edges`, provenance, human approval). |
| **AI Gateway & Model Management** | Implemented but architecturally inadequate | Currently `ChatController` calls `rag-engine` directly; introduce centralized `AiGatewayService`, provider-agnostic `ModelRegistryService`, hot-reload lifecycle, and GGUF upload validation. |
| **Configurable RAM & Resource Management** | Not implemented | Add `ResourceManagementService` with all 11 configurable RAM settings, live `os`/cgroup detection, unsafe-threshold warnings, and resource-aware model loading/degraded fallback. |
| **Agent Runtime, Delegation & Tool/MCP Registry** | Not implemented | Add `ToolRegistryService` (REST/DB/MCP/local adapters), `AgentRuntimeService` (Supervisor + specialists + time-bound delegation). |
| **Workflow & Human-in-the-Loop** | Not implemented | Add `WorkflowEngineService` (prepare -> human approval -> execute, pause/resume/cancel, idempotency). |
| **AI Security & Guardrails** | Partially implemented | AuthN/AuthZ & path traversal exist; add dedicated `AiGuardrailsService` (prompt injection, PII masking, output validation). |
| **AI Governance, Evaluation & Feedback** | Not implemented | Add `AiGovernanceService`, `EvaluationService`, `FeedbackService`. |
| **AI Observability** | Partially implemented | Audit logs & MongoDB stats exist; add `ObservabilityService` with trace correlation, latency/RAM/queue metrics. |
| **Storage, MongoDB Security & Backup/Restore** | Implemented and verified | Preserve `MongoDBSecurityService`, `DocumentStorageAdminService`, `BackupManagementService`. |
| **Setup Wizard & End-User Guided Onboarding** | Partially implemented | 3-step Setup Wizard exists; expand to resumable multi-step wizard and add interactive `Help / Guided Tour` in `ai-widget` and `ai-admin`. |
