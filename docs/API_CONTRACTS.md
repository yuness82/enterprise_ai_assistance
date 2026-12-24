# Versioned REST API Contracts (`/api/v1`)

All endpoints are served under `/api/v1` via `ai-api` (NestJS) with OpenAPI/Swagger at `/api/docs`.

## 1. Setup Wizard (`/api/v1/setup`)
- `GET /setup/status` — Returns initialization state (`setupCompleted`, `currentStep`, `identityMode`).
- `POST /setup/database/test` — Tests internal DB connection (`POSTGRES | MSSQL | ORACLE | MYSQL`).
- `POST /setup/database/discover` — Discovers existing schemas/tables for adoption mode.
- `POST /setup/database/initialize` — Applies schema migrations (new or dry-run/adopt existing) and seeds system roles (`SUPER_ADMIN`, `ADMIN`, `USER`, `PUBLIC`).
- `POST /setup/identity-mode` — Configures `SSO_INTEGRATED` or `STANDALONE` and `ssoStrategy`.
- `POST /setup/bootstrap-admin` — Creates initial Super Administrator (disabled permanently once `setupCompleted = true`).

## 2. Authentication (`/api/v1/auth`)
- `POST /auth/local/login` — Authenticates Standalone user, returns access + refresh tokens.
- `POST /auth/local/refresh` — Rotates refresh token.
- `POST /auth/local/logout` — Revokes session & refresh token.
- `POST /auth/local/change-password` — Changes authenticated user's password.
- `POST /auth/sso/exchange` — Backend-to-backend token exchange for host NestJS apps; validates SSO session and issues short-lived Assistant JWT.
- `POST /auth/public/session` — Creates an `ANONYMOUS_PUBLIC` session if global/app public access is enabled.
- `GET /auth/me` — Returns resolved principal profile & effective permissions.

## 3. Identity & RBAC (`/api/v1/iam`)
- `GET/POST/PATCH/DELETE /iam/users` — Admin-only local user CRUD, activation, lockout reset, password reset.
- `GET/POST/PATCH/DELETE /iam/roles` — Role CRUD.
- `GET /iam/permissions` — List system permissions.
- `PUT /iam/roles/:id/permissions` — Assign permissions to role.
- `PUT /iam/users/:id/roles` — Assign roles to user.
- `PUT /iam/users/:id/applications` — Assign applications to user.

## 4. Public Access Management (`/api/v1/public-access`)
- `GET/PUT /public-access/policy` — Global public access toggle, rate limits, session TTL, allowed origins.
- `PUT /public-access/applications/:appCode` — Enable/disable public access for an application.
- `GET /public-access/stats` — Anonymous session & usage metrics.

## 5. SSO Configuration & Sync (`/api/v1/sso`)
- `GET/PUT /sso/api-config` — Configure SSO endpoints, auth method, response mappings (secrets masked).
- `POST /sso/api-config/test/:target` — Test connection, auth, token validation, profile, apps, menus, roles.
- `GET/PUT /sso/db-config` — Configure external read-only SSO DB connection.
- `POST /sso/db-config/test` — Test external SSO DB connection.
- `GET /sso/db-config/discover` — Discover schemas, tables, columns, PKs, FKs.
- `POST /sso/db-config/preview` — Preview mapped records safely (limit 20, read-only).
- `POST /sso/sync/run` — Trigger manual synchronization (API, DB, or both).
- `GET /sso/sync/history` — View sync jobs, status, and snapshot timestamps.

## 6. Application & Menu Registry (`/api/v1/registry`)
- `GET/POST/PATCH /registry/applications` — Manage registered applications.
- `GET/POST/PATCH /registry/menus` — Manage hierarchical menus, routes, Persian keywords.
- `POST /registry/navigation/resolve` — Permission-aware semantic + keyword navigation search.

## 7. Document Management (`/api/v1/documents`)
- `POST /documents/upload` — Multipart upload with metadata & collection assignment.
- `GET /documents` — List documents with lifecycle & classification filters.
- `POST /documents/:id/approve` — Approve pending document.
- `POST /documents/:id/publish` — Publish document (with explicit public confirmation if `isPublic`).
- `POST /documents/:id/archive` — Archive or mark obsolete.
- `GET /documents/:id/status` — Processing/OCR/embedding job status.

## 8. Chat, RAG & Models (`/api/v1/chat`, `/api/v1/rag`, `/api/v1/models`)
- `POST /chat/message` — Send message (supports SSE streaming, context hints, citations, navigation).
- `GET /chat/conversations` — List principal's own conversations.
- `GET /chat/conversations/:id/messages` — Get messages (enforces principal ownership).
- `GET/PUT /rag/config` — Configure hybrid weights, top-K, reranker, Persian normalization.
- `POST /rag/test-retrieval` — Admin retrieval sandbox.
- `GET/PUT /models` — List GGUF models, active model, concurrency settings, run benchmark.

## 9. Administration & Health (`/api/v1/admin`)
- `GET /admin/dashboard` — Overview stats (users, apps, docs, queries, queue depth).
- `GET /admin/audit-logs` — Searchable audit trail.
- `GET /admin/health` — Aggregated health of all 13 services.
- `POST /admin/backup` — Trigger operational DB + config snapshot export.
