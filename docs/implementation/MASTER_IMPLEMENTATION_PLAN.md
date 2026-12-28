# Master Implementation Plan

| Phase | Scope | Dependencies | Target Verification |
|---|---|---|---|
| **Phase 0** | Repository Audit, Gap Analysis, Tracking Docs | None | All tracking docs created |
| **Phase 1** | Multi-Organization & Tenant Isolation (`organizations`, `TenantGuard`, scoped queries) | Phase 0 | Cross-tenant isolation tests pass |
| **Phase 2** | AI Gateway, Provider/Model Registry, Hot Reload, Configurable RAM & Resource Management | Phase 1 | RAM policy, unsafe threshold warning, gateway routing & circuit-breaker tests pass |
| **Phase 3** | Multimodal Document Intelligence & Enterprise Knowledge Graph | Phase 1, 2 | Multimodal extraction metadata & KG node/edge approval tests pass |
| **Phase 4** | Supervisor Agent Runtime, Agent Identity/Delegation, Tool Registry & MCP Adapters | Phase 1, 2 | Agent delegation, tool allowlist, and unauthorized tool rejection tests pass |
| **Phase 5** | Persistent Workflow Engine & Human-in-the-Loop Approvals | Phase 4 | Prepare -> Approve -> Execute & idempotency tests pass |
| **Phase 6** | AI Guardrails (Prompt Injection / PII), AI Governance, Evaluation & Feedback | Phase 2, 4 | Prompt injection defense, governance lifecycle, eval & feedback tests pass |
| **Phase 7** | AI Observability & Telemetry Correlation | Phase 2, 4, 5 | Trace correlation & metrics dashboard tests pass |
| **Phase 8** | Resumable Setup Wizard & Interactive End-User Guided Tour (`ai-widget` & `ai-admin`) | Phase 1–7 | Onboarding state persistence & RTL UI checks |
| **Phase 9** | Full Test Matrix Execution, Documentation & GitHub Sync | All Phases | All suites green & pushed |
