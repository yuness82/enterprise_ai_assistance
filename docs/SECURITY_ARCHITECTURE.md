# Identity, Authorization & Public Access Security Architecture

## 1. Principal Types

Every incoming HTTP request to `ai-api` is resolved by the central `IdentityResolutionMiddleware` into **exactly one** trusted principal type:

| Principal Type | Description | Credential Source |
|---|---|---|
| `SSO_AUTHENTICATED` | Authenticated employee via organizational SSO | Verified short-lived Assistant JWT issued via `/auth/sso/exchange` |
| `LOCAL_AUTHENTICATED` | Authenticated employee in Standalone Mode | Verified short-lived JWT issued via `/auth/local/login` (Argon2id) |
| `ANONYMOUS_PUBLIC` | Unauthenticated external/public visitor | Server-issued HttpOnly/Signed anonymous session token (`PUBLIC` role only) |
| `SYSTEM_SERVICE` | Internal service-to-service calls (`sso-config-sync`, `document-worker`) | Internal HMAC/mTLS service token |

**Zero-Trust Rule**: Browser-supplied headers/attributes (`application-code`, `role`, `userId`, `isPublic`) are treated strictly as contextual hints or rejected. The server resolves identity and permissions solely from cryptographic tokens and server-side database policies.

---

## 2. Public / Guest Access Security Model

1. **Disabled by Default**: `PUBLIC_ACCESS_POLICIES.global_enabled = false` on fresh install.
2. **Dedicated `PUBLIC` Role**: Built-in system role managed via RBAC, never assigned employee-specific permissions.
3. **Double Opt-In for Resources**:
   - An application must have `APPLICATIONS.public_access_enabled = true`.
   - A menu must have `MENUS.is_public = true`.
   - A document must have `DOCUMENTS.classification = 'PUBLIC'` **AND** `DOCUMENTS.is_public = true` **AND** `DOCUMENTS.status = 'PUBLISHED'`.
   - Making an application public **never** automatically exposes its internal documents.
4. **Anonymous Session Isolation**:
   - Generated server-side with `crypto.randomBytes(32)`.
   - Stored in Redis with TTL, origin binding, and per-session + per-IP rate limits.
   - Guest conversations are tagged `is_anonymous = true` and cannot be accessed by other guests or mixed with employee conversations.
5. **No Privilege Escalation**: An `ANONYMOUS_PUBLIC` principal cannot switch to `LOCAL_AUTHENTICATED` or `SSO_AUTHENTICATED` by altering widget attributes or request payloads.

---

## 3. Pre-Retrieval Authorization Enforcement

```
Incoming Query
  │
  ▼
1. Principal Resolution (JWT / Anonymous Session)
  │
  ▼
2. Policy Check (Can principal use chatbot in this applicationCode?)
  │
  ▼
3. Compute Allowed Scope Filter:
   - allowed_classifications (PUBLIC only for ANONYMOUS_PUBLIC)
   - allowed_application_codes (Global + permitted apps)
   - allowed_document_ids / collection_ids
   - allowed_menu_ids
  │
  ▼
4. Pass Trusted Filter to rag-engine (Qdrant Payload Filter + BM25 Filter)
   & Menu Registry Search (only authorized menus returned)
  │
  ▼
5. LLM receives ONLY authorized chunks & authorized menu candidates
```

The LLM **never** makes authorization decisions and **never** sees unauthorized chunks or restricted routes.

---

## 4. Cryptographic & Operational Controls
- **Passwords**: Argon2id (`memoryCost: 65536, timeCost: 3, parallelism: 1`).
- **Secrets at Rest**: AES-256-GCM using `MASTER_ENCRYPTION_KEY` for SSO client secrets, API keys, and external DB passwords. Secrets are never returned to the frontend or written to logs.
- **Tokens**: Short-lived access JWT (15m) + rotating refresh tokens stored hashed in DB/Redis with revocation support.
- **SQL Injection Prevention**: Strict identifier allowlisting (`^[a-zA-Z_][a-zA-Z0-9_]*$`) for schema discovery + parameterized queries everywhere. No arbitrary SQL execution endpoint.
