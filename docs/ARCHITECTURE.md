# Enterprise Central AI Assistant — Architecture Overview

## 1. System Overview

The **Enterprise Central AI Assistant** is a fully offline, self-hosted, Persian-capable AI platform designed to serve multiple independent enterprise applications (Loan, HRM, Payroll, Welfare, Attendance, Personnel Services, Finance, and future systems) from a single centralized service plane.

### Key Architectural Principles
1. **Zero Internet Dependency at Runtime**: All LLMs (`llama.cpp` + GGUF), embeddings (`BGE-M3` / ONNX / SentenceTransformers), OCR (`PaddleOCR` / Tesseract), vector search (`Qdrant`), and dependencies run locally inside an isolated Docker network.
2. **Identity-Mode Agnostic Core**: Supports **SSO Integrated Mode** (API Only, Database Only, API + Database), **Standalone Mode** (internal Argon2id IAM), and **Public/Guest Mode** (`ANONYMOUS_PUBLIC` with explicit `PUBLIC` role) simultaneously without core code changes.
3. **Database-Engine Independence**: Business logic interacts strictly with `IDatabaseProvider` and repository abstractions (`PostgreSQLProvider`, `SQLServerProvider`, `OracleProvider`, `MySQLProvider`).
4. **Pre-Retrieval Authorization**: Principal resolution and RBAC/ABAC/Public-policy filtering occur *before* Qdrant/BM25 retrieval and *before* any document or menu route enters the LLM prompt.
5. **Independent Service Upgradability**: Each capability is isolated into its own container/service with versioned contracts.

---

## 2. Component Diagram

```mermaid
flowchart TB
    subgraph ClientLayer["Client Layer (Internal Network)"]
        HostApp["Host Angular App (LOAN / HRM / PAYROLL / ...)"]
        Widget["ai-widget (Angular Web Component + Shadow DOM)"]
        AdminUI["ai-admin (Persian RTL Admin Dashboard)"]
        PublicUser["Anonymous Public Visitor"]
    end

    subgraph EdgeLayer["Edge & Reverse Proxy"]
        Nginx["nginx (TLS Termination, Rate Limit, CORS, Routing)"]
    end

    subgraph CoreAPILayer["Core Control & API Plane"]
        AiApi["ai-api (NestJS Central API Gateway)"]
        SsoAdapter["sso-adapter (SSO API + DB Token/Profile Adapter)"]
        SsoSync["sso-config-sync (Schema Discovery & App/Menu Sync)"]
    end

    subgraph AILayer["AI, RAG & Document Processing Plane (Python / C++)"]
        RagEngine["rag-engine (FastAPI: Query Analysis, Hybrid Search, Rerank, Citation Validation)"]
        DocWorker["document-worker (PyMuPDF, python-docx, OCR, Semantic Chunking)"]
        EmbedServer["embedding-server (FastAPI Local Multilingual Embeddings)"]
        LlmServer["llm-server (llama.cpp GGUF Local Inference + Queue)"]
    end

    subgraph DataLayer["Data & State Plane (Internal Network Only)"]
        OpDB[("Internal Operational DB (PG / MSSQL / Oracle / MySQL)")]
        Qdrant[("Qdrant Vector DB")]
        Redis[("Redis (Cache, BullMQ, Anonymous Sessions)")]
        ModelRepo[("Local Model Repository (/models)")]
        ExtSSO[("External Organizational SSO API / DB")]
    end

    HostApp --> Widget
    PublicUser --> Widget
    Widget --> Nginx
    AdminUI --> Nginx
    Nginx --> AiApi

    AiApi --> OpDB
    AiApi --> Redis
    AiApi --> SsoAdapter
    AiApi --> SsoSync
    AiApi --> RagEngine
    AiApi --> DocWorker

    SsoAdapter --> ExtSSO
    SsoSync --> ExtSSO
    SsoSync --> OpDB

    DocWorker --> Redis
    DocWorker --> EmbedServer
    DocWorker --> Qdrant
    DocWorker --> OpDB

    RagEngine --> EmbedServer
    RagEngine --> Qdrant
    RagEngine --> LlmServer

    EmbedServer --> ModelRepo
    LlmServer --> ModelRepo
```

---

## 3. Service Boundaries

| Service | Technology | Responsibility | Exposed Externally? |
|---|---|---|---|
| `nginx` | Nginx | TLS termination, routing `/api`, `/admin`, `/widget`, security headers | Yes (80/443) |
| `ai-api` | NestJS (TS) | AuthN/AuthZ, Setup Wizard, App/Menu Registry, Docs, Chat orchestration, Audit | Via Nginx only |
| `ai-admin` | Angular (RTL) | 26-module Persian RTL Admin Dashboard & Initial Setup Wizard | Via Nginx only |
| `ai-widget` | Angular Elements | Embeddable Shadow DOM Web Component (`<enterprise-ai-assistant>`) | Static JS via Nginx |
| `sso-adapter` | NestJS / TS | Configurable SSO API/DB auth, token exchange, response mapping | Internal only |
| `sso-config-sync` | NestJS / TS | Read-only SSO DB schema discovery, table mapping, scheduled/manual sync | Internal only |
| `rag-engine` | Python FastAPI | Persian normalization, BM25 + Qdrant hybrid search, reranking, citation check | Internal only |
| `document-worker` | Python + Redis | Async parsing, local OCR, metadata extraction, semantic chunking, indexing | Internal only |
| `embedding-server` | Python FastAPI | Local BGE-M3 / multilingual embedding generation (CPU/ONNX) | Internal only |
| `llm-server` | llama.cpp / FastAPI | Local GGUF inference, concurrency queue, streaming, hardware metrics | Internal only |
| `qdrant` | Qdrant | Vector storage & payload-filtered ANN search | Internal only |
| `postgres` | PostgreSQL 16 | Default internal operational DB (or external MSSQL/Oracle/MySQL) | Internal only |
| `redis` | Redis 7 | BullMQ queues, rate-limit counters, anonymous session store, response cache | Internal only |

---

## 4. Development Roadmap (13 Phases)

- **Phase 1**: Architecture, ERD, Security Model, API Contracts, Monorepo & Docker Foundation
- **Phase 2**: Multi-Database Provider Abstraction (`IDatabaseProvider` for PG, MSSQL, Oracle, MySQL)
- **Phase 3**: Initial Setup Wizard (Mode selection, DB init/adopt, Super Admin bootstrap)
- **Phase 4**: SSO Integration (`sso-adapter`, `sso-config-sync`, schema discovery, mapping, snapshots)
- **Phase 5**: Identity, RBAC, Local IAM, `PUBLIC` role, Anonymous Sessions, Authorization Engine
- **Phase 6**: Angular Web Component (`ai-widget`), `widget-sdk`, `auth-sdk`, NestJS integration example
- **Phase 7**: Application & Menu Registry, Hierarchical Navigation & Persian Synonym Search
- **Phase 8**: Enterprise Document Management, OCR Pipeline, Versioning & Lifecycle
- **Phase 9**: Persian-Capable Enterprise RAG Engine (Hybrid BM25 + Qdrant, Reranking, Citations)
- **Phase 10**: Local LLM Server (`llama.cpp` GGUF, concurrency queue, streaming, benchmarking)
- **Phase 11**: Complete Persian RTL Administration Dashboard (`ai-admin`)
- **Phase 12**: Automated Unit, Integration, Security (Scenarios A–J), & Performance Tests
- **Phase 13**: Production Offline Bundle, Backup/Restore Scripts, & `DEPLOYMENT_GUIDE_FA.md`
