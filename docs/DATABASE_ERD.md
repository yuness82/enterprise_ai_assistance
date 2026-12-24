# Database Architecture & Entity-Relationship Diagram (ERD)

## 1. Database Separation Strategy

The platform enforces strict logical and physical separation across three database roles:
1. **Internal Operational Database (`IDatabaseProvider`)**: Stores platform settings, identity mode, local users, roles, permissions, app/menu registry, public access policies, document metadata, conversations, audit logs, and sync snapshots. Supports **PostgreSQL**, **Microsoft SQL Server**, **Oracle**, and **MySQL**.
2. **External SSO Database (Optional, Read-Only)**: Accessed only by `sso-adapter` and `sso-config-sync` using validated identifiers and parameterized read-only queries. Never stores AI platform operational tables.
3. **Vector Database (`Qdrant`)**: Stores dense vectors and authorization-filterable payloads (`document_id`, `version`, `application_code`, `classification`, `is_public`, `allowed_roles`). Logically decoupled from the relational database.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    SYSTEM_SETTINGS {
        uuid id PK
        string key UK
        text value_encrypted
        boolean is_secret
        datetime updated_at
    }

    IDENTITY_CONFIG {
        uuid id PK
        string mode "SSO_INTEGRATED | STANDALONE"
        string sso_strategy "API_ONLY | DB_ONLY | API_AND_DB"
        jsonb source_of_truth
        boolean public_access_enabled
        boolean setup_completed
        datetime updated_at
    }

    SSO_API_CONFIGS {
        uuid id PK
        string name
        string base_url
        string auth_method
        jsonb endpoints
        jsonb response_mappings
        text credentials_encrypted
        boolean tls_verify
        int timeout_ms
    }

    DB_CONNECTIONS {
        uuid id PK
        string purpose "INTERNAL | SSO_EXTERNAL"
        string engine "POSTGRES | MSSQL | ORACLE | MYSQL"
        string host
        int port
        string database_name
        string schema_name
        string username
        text password_encrypted
        boolean ssl_enabled
    }

    USERS {
        uuid id PK
        string username UK
        string email
        string full_name
        string password_hash
        string principal_type "LOCAL_AUTHENTICATED | SSO_AUTHENTICATED"
        boolean is_active
        int failed_attempts
        datetime locked_until
        datetime created_at
    }

    ROLES {
        uuid id PK
        string code UK
        string name
        string description
        boolean is_system
    }

    PERMISSIONS {
        uuid id PK
        string code UK
        string resource
        string action
        string description
    }

    USER_ROLES {
        uuid user_id FK
        uuid role_id FK
    }

    ROLE_PERMISSIONS {
        uuid role_id FK
        uuid permission_id FK
    }

    APPLICATIONS {
        uuid id PK
        string code UK
        string name
        string description
        string base_url
        string source_type "LOCAL | SSO_API | SSO_DB"
        boolean is_active
        boolean public_access_enabled
        datetime last_synced_at
    }

    MENUS {
        uuid id PK
        uuid application_id FK
        uuid parent_menu_id FK
        string code
        string title
        string description
        string route
        string keywords_fa
        int sort_order
        boolean is_active
        boolean is_public
        string required_permission
    }

    PUBLIC_ACCESS_POLICIES {
        uuid id PK
        boolean global_enabled
        int max_requests_per_min
        int max_conversation_minutes
        int session_ttl_seconds
        jsonb allowed_origins
        jsonb allowed_capabilities
    }

    KNOWLEDGE_COLLECTIONS {
        uuid id PK
        string code UK
        string name
        string application_code
        string classification "PUBLIC | INTERNAL | RESTRICTED | CONFIDENTIAL"
        boolean is_public
    }

    DOCUMENTS {
        uuid id PK
        uuid collection_id FK
        string title
        string doc_number
        string application_code
        string classification "PUBLIC | INTERNAL | RESTRICTED | CONFIDENTIAL"
        string status "DRAFT | PROCESSING | PENDING_APPROVAL | PUBLISHED | REJECTED | ARCHIVED | OBSOLETE"
        boolean is_public
        int current_version
        datetime created_at
    }

    DOCUMENT_VERSIONS {
        uuid id PK
        uuid document_id FK
        int version_number
        string file_path
        string file_hash
        string mime_type
        int chunk_count
        string ocr_status
        datetime created_at
    }

    CONVERSATIONS {
        uuid id PK
        string principal_id
        string principal_type
        string application_code
        boolean is_anonymous
        datetime expires_at
        datetime created_at
    }

    MESSAGES {
        uuid id PK
        uuid conversation_id FK
        string role "USER | ASSISTANT | SYSTEM"
        text content
        jsonb citations
        jsonb navigation_suggestions
        datetime created_at
    }

    AUDIT_LOGS {
        uuid id PK
        string actor_id
        string actor_type
        string action
        string resource_type
        string resource_id
        string status "SUCCESS | DENIED | ERROR"
        jsonb metadata
        string ip_address
        datetime created_at
    }

    USERS ||--o{ USER_ROLES : has
    ROLES ||--o{ USER_ROLES : assigned
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : included_in
    APPLICATIONS ||--o{ MENUS : contains
    MENUS ||--o{ MENUS : parent_of
    KNOWLEDGE_COLLECTIONS ||--o{ DOCUMENTS : groups
    DOCUMENTS ||--o{ DOCUMENT_VERSIONS : versions
    CONVERSATIONS ||--o{ MESSAGES : contains
```
