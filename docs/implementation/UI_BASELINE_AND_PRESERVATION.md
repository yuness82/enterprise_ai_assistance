# UI Baseline and Preservation Inventory

**Last Updated:** 2026-12-28  
**Protected Asset:** `apps/ai-admin` (Admin Console) & `apps/ai-widget` (Embedded Assistant Widget)

## 1. Protected UI Surfaces & Tabs (`apps/ai-admin`)
All tabs, forms, tables, pagination toolbars, Jalali date filters, and interactive guided tours in `apps/ai-admin/index.html` and `apps/ai-admin/app.js` are preserved:
- `setup`: First-run Setup Wizard (Identity Mode, DB Connection Test/Discover/Initialize, Super Admin Bootstrap).
- `login`: Local / SSO Login screen with `.brand-icon` rotating SVG emblem.
- `dashboard`: Overview metrics, system health, and quick stats.
- `orgs`: Multi-Organization profile management.
- `iam`: Users, Roles, and Permissions management.
- `sso`: SSO API & DB Visual Schema/Table/Column Importer + Sync History.
- `registry`: Applications & Menus manual CRUD + direct shortcut to DB Importer.
- `public`: Anonymous Public Access policy & origin controls.
- `documents`: Document upload, approval/publish/archive, classification & OCR status.
- `rag`: RAG hybrid retrieval & Model parameters.
- `resources`: Configurable RAM resource policy, live telemetry, AI Gateway models & readiness verify.
- `agents-kg`: Multi-Agent definitions/executions, Tool Registry, Workflows & Knowledge Graph.
- `governance`: Guardrails, Eval runs, Feedback & Observability traces.
- `mongo-security` / `doc-storage` / `backups`: Security, Storage Migration & Encrypted Backup/Restore.
- `conversations` / `audit`: Paginated Jalali-filtered logs and conversation history.
- `faq-topics` / `faq-items`: FAQ Topics and Q&A Management with `formatAppLabel` (Name + Code).

## 2. Visual & Layout Conventions
- **Direction & Typography:** Full Persian RTL (`dir="rtl"`), `Vazirmatn` font stack, CSS variables (`--primary`, `--surface`, `--border`, `--ok`, `--warn`).
- **Components:** `.shell` (260px sidebar + fluid main area), `.card`, `.grid`, `.table-wrap`, `.badge-*`, `.brand-icon` (44x44 rounded gradient emblem with 360° hover rotation).

## 3. UI Change Log & Verification Scope
- **Modified Frontend Files (`p5`):** Only `apps/ai-admin/app.js` (`AI_BRAND_SVG` refined to an executive chat-assistant spark emblem; layout, routes, tabs, and CSS preserved).
- **Visual Regression Tooling Note:** No headless Playwright/Cypress browser is installed in this Windows environment; frontend verification uses `node --check apps/ai-admin/app.js` and live HTTP `200` verification on `https://aanet.ir/ai-admin/`.
