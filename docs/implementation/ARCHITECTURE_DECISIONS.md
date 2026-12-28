# Architecture Decision Log (ADR)

## ADR-001: Modular Monolith in `ai-api` + Dedicated Python AI/Document Services
- **Decision:** Keep `apps/ai-api` (NestJS) as the centralized control plane (Modular Monolith) housing Organization, IAM, AI Gateway, Resource Management, Agent Runtime, Tool Registry, Workflow, Governance, Evaluation, Observability, Storage, and Backup modules, while keeping `rag-engine`, `document-worker`, `embedding-server`, `llm-server`, `sso-adapter`, and `sso-config-sync` as independent runtime services.
- **Rationale:** Matches existing repository stack without introducing unnecessary microservices or new languages.

## ADR-002: Tenant Isolation via `organizationId` Everywhere
- **Decision:** Every tenant-owned record (users, apps, menus, documents, conversations, AI profiles, agents, tools, workflows, KG nodes) carries `organizationId`. A server-side `TenantService` resolves the caller's `organizationId` from their verified principal (never trusting frontend headers alone unless `SUPER_ADMIN` explicitly selects an org).

## ADR-003: Configurable RAM Policy Without Hardcoded Constants
- **Decision:** All 11 RAM & concurrency parameters (`minimum_required_ram_gb`, `minimum_host_ram_gb`, `minimum_available_ram_gb`, `reserved_system_ram_gb`, `model_load_min_available_ram_gb`, `ram_warning_threshold_percent`, `ram_critical_threshold_percent`, `maximum_model_ram_gb`, `maximum_concurrent_inference`, `maximum_queue_size`, `model_unload_idle_timeout`) are stored in `ResourceManagementService`, editable via UI/API, and validated against live `os.totalmem()`/`os.freemem()`.
