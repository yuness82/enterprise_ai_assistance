# Remediation Gap Analysis (Level 0 Baseline Audit)

## Baseline Test Results (2026-12-28)
- `npm run test:packages` (`packages/database-abstractions`): **4/4 passed**
- `npm run test:api` (`apps/ai-api`): **15/15 passed (4 suites)**

## Verified Defects & Root Causes

| ID | Component | Verified Defect | Root Cause | Remediation Plan |
|---|---|---|---|---|
| GAP-01 | `ToolRegistryService` | `executeTool` returned synthetic `{ status: 'OK', echoParams: params }` without invoking adapters. | Stubbed return value at line 140 of `tool-registry.service.ts`. | Implement real `LOCAL_ADAPTER`, `INTERNAL_REST` (with SSRF guard), `DATABASE_ADAPTER` (read-only SELECT), and `MCP_SERVER` (JSON-RPC) adapters. |
| GAP-02 | `WorkflowEngineService` | `approveAndExecute` only toggled `status = 'EXECUTED'` without invoking any tool or verifying payload integrity. | Missing `ToolRegistryService` injection and payload hash check. | Bind SHA-256 `approvalPayloadHash`, invoke `ToolRegistryService.executeTool`, add `EXECUTING`/`FAILED` states + `retry`/`cancel`. |
| GAP-03 | `AgentRuntimeService` | Single hardcoded Persian regex `/کجا\|منو\|.../` and single `agent-supervisor` entry. | Missing specialist agents (`INTENT`, `NAVIGATION`, `RETRIEVAL`, `EVALUATION`) and step traces. | Implement multi-agent execution pipeline with specialist agents and `steps[]` trace persistence. |
| GAP-04 | `services/document-worker/parser.py` | Image formats (`.png`, `.jpg`, `.jpeg`, `.tiff`) and `.csv`/`.html` lacked dedicated multimodal/OCR handling. | Only PDF/DOCX/XLSX/PPTX/TXT branches implemented. | Add image metadata + local Tesseract OCR hook (when available) + CSV/HTML structured extraction. |
| GAP-05 | `apps/ai-admin` | Basic UI styling; tables lacked row numbers, pagination, and Jalali date filters; Guided Tour was static text instead of interactive DOM spotlight. | Minimal prototype implementation in `index.html` and `app.js`. | Upgrade to modern RTL benchmark UI, add row numbers + pagination + Jalali filters on grids, Persian-translated audit logs, and real DOM-highlighting Guided Tour. |
