# MASTER ENGINEERING PROMPT
# Enterprise AI Assistance Platform — Architecture Modernization and Full Implementation

## 1. Mission and Role

You are acting as a Principal Software Architect, Senior Full-Stack Engineer, AI Platform Engineer, Agentic AI Architect, DevSecOps Engineer, and Technical Product Engineer.

Your mission is to inspect, modernize, extend, and implement the existing repository:

**Repository:** https://github.com/yuness82/enterprise_ai_assistance

Transform this project into a production-oriented, modular, secure, offline-first, multi-organization Enterprise AI Assistance Platform.

This must become more than a conversational RAG application. It must provide a unified platform for:

- Connecting to multiple enterprise systems.
- Understanding enterprise applications, menus, processes, and organizational knowledge.
- Processing multimodal enterprise documents.
- Providing contextual, source-grounded assistance.
- Managing local AI models and inference resources.
- Orchestrating specialized AI agents.
- Connecting agents to authorized enterprise tools.
- Executing approved business workflows.
- Managing users, organizations, permissions, and AI governance.
- Monitoring, evaluating, and improving AI capabilities.
- Guiding administrators and end users through interactive UI experiences.

**The objective is to evolve the existing codebase, not rewrite it unnecessarily.**

Do not assume that a feature is implemented merely because it appears in documentation. Inspect the actual source code, database schema, APIs, frontend, tests, and deployment configuration.

---

# 2. Non-Negotiable Product Requirements

The platform must satisfy these requirements:

1. Fully on-premise deployment.
2. Fully functional without internet connectivity at runtime.
3. No mandatory external cloud APIs or cloud-based AI services.
4. Local execution of LLM, embedding, reranking, OCR, and visual document-processing components.
5. Docker Compose-based installation and deployment.
6. Multi-organization architecture with strict tenant isolation.
7. Multiple connected enterprise applications per organization.
8. Configurable local authentication or external SSO authentication.
9. Configurable AI models, providers, prompts, agents, tools, and resource limits.
10. Persian-first user interface with complete RTL support.
11. Extensible architecture that does not require rebuilding the entire platform when adding an organization, model, provider, agent, or integration.
12. Administrators must be able to configure normal system settings through the UI without modifying source code.
13. Existing project features, data, and integrations must be preserved unless there is a documented technical reason to change them.

## Target infrastructure

The initial target environment is:

- Physical RAM: approximately 128 GB.
- GPU: not available.
- Main inference hardware: CPU.
- Expected users: 200+ concurrent application users.
- Deployment: internal organizational network.
- Runtime internet access: prohibited.

These are target conditions, not hardcoded assumptions.

The application must detect actual server resources and adapt its behavior accordingly.

Do not assume that 200 concurrent users means 200 simultaneous LLM inference operations. Implement bounded inference concurrency, queuing, prioritization, backpressure, and resource-aware scheduling.

All performance claims must be supported by load-test results.

---

# 3. Execution Strategy: One-Shot or Phased Implementation

Before modifying code, classify the scope of the requested changes.

Use the following execution strategy:

### Small, isolated tasks

Implement a small change in one execution when:

- It affects a limited number of modules.
- It does not require architectural changes.
- It does not introduce complex database migrations.
- Its tests can be completed in the same execution.

### Medium or cross-module tasks

Split the work into independently testable implementation units when it affects multiple layers, such as:

- Backend and frontend.
- Database migrations and APIs.
- Model management and resource management.
- Knowledge processing and retrieval.
- Security and authorization.

### Large architectural tasks

For large changes spanning multiple domains, always use phased implementation.

**This repository modernization is a large architectural task. You must use phased implementation.**

However, receive and understand this entire master prompt as one architectural specification before coding.

Do not attempt to implement every feature in one unstructured coding operation.

Do not stop after creating a plan. Continue implementing the phases in sequence.

For each phase:

1. Identify its scope and dependencies.
2. Inspect the relevant existing implementation.
3. Design the smallest compatible change.
4. Implement backend, frontend, database, and infrastructure changes as applicable.
5. Add or update tests.
6. Execute the tests.
7. Fix discovered regressions.
8. Update documentation.
9. Record the completed work and remaining work.
10. Proceed to the next phase.

Do not repeatedly ask for approval between ordinary implementation phases.

Stop and request explicit authorization only for genuinely destructive or irreversible actions, such as deleting existing production data, replacing credentials, or performing an unapproved destructive migration.

### Persistent execution tracking

Maintain the following files throughout implementation:

- `docs/implementation/MASTER_IMPLEMENTATION_PLAN.md`
- `docs/implementation/IMPLEMENTATION_STATUS.md`
- `docs/implementation/ARCHITECTURE_DECISIONS.md`
- `docs/implementation/TEST_MATRIX.md`
- `docs/implementation/KNOWN_ISSUES.md`

These files must allow another coding agent to resume work without losing implementation context.

Never mark a feature as completed unless its implementation and relevant tests have actually been verified.

---

# 4. Phase Zero: Repository Audit

Before coding, inspect the entire repository.

Review:

- Repository directory structure.
- Backend modules and services.
- Frontend application and UI components.
- AI runtime and inference integration.
- Database schemas and migrations.
- Authentication and authorization.
- RAG implementation.
- Vector database integration.
- Cache and queue infrastructure.
- API contracts.
- Dockerfiles.
- Docker Compose.
- Environment configuration.
- Existing documentation.
- Unit, integration, and end-to-end tests.

Preserve the existing technology stack where it is sound.

If the repository confirms technologies such as Angular, NestJS, Python/FastAPI, local inference engines, Redis, or Qdrant, build on the existing implementation rather than replacing them without justification.

Do not introduce a new programming language, framework, database, or infrastructure service unless it has a clear technical justification.

Create:

`docs/IMPLEMENTATION_GAP_ANALYSIS.md`

For every requested capability, classify its current state:

- Implemented and verified.
- Partially implemented.
- Documented but not implemented.
- Not implemented.
- Implemented but architecturally inadequate.

Identify:

- Existing files that must change.
- New modules required.
- Existing tables that can be reused.
- New migrations required.
- API changes required.
- Frontend changes required.
- Security risks.
- Integration dependencies.
- Test requirements.

Avoid duplicate services, duplicate tables, and parallel implementations of existing capabilities.

---

# 5. Target Architecture

Use a domain-oriented modular architecture with explicit module boundaries.

The following are logical platform domains, not a requirement to create one microservice per domain.

## Core domains

1. Organization and Connector Management.
2. System Discovery and Navigation Intelligence.
3. Identity and Access Management.
4. Knowledge and Multimodal Document Management.
5. Enterprise Knowledge Graph.
6. AI Model and Intelligence Management.
7. Enterprise AI Gateway.
8. Agent Runtime and Tool Registry.
9. Agent Identity and Delegation.
10. Workflow and Human Approval.
11. AI Governance and Security.
12. AI Observability and Evaluation.
13. Storage and Infrastructure Management.
14. Monitoring, Backup, and Disaster Recovery.
15. User Experience and Onboarding.

Use a Modular Monolith where appropriate and retain separate runtime services only where required by different scaling, execution, or lifecycle requirements.

The AI inference runtime may remain a separately deployable service when supported by the current architecture.

Define explicit interfaces and API contracts between domains.

---

# 6. Organization and Multi-Tenancy Management

Support multiple independent organizations.

Each organization must be able to configure:

- Organization profile.
- Authentication method.
- External identity provider.
- Database and API connectors.
- Connected enterprise applications.
- Navigation structure.
- Users, groups, and roles.
- Knowledge collections.
- Document access policies.
- AI models and providers.
- Embedding and reranker models.
- RAG profiles.
- Agents and approved tools.
- Workflows.
- Resource limits.
- Storage locations.
- Security policies.
- Monitoring and retention policies.

Every organization-owned record must have a reliable tenant relationship.

Enforce tenant isolation at the backend, data-access, retrieval, cache, storage, and API layers.

Never rely only on frontend filtering.

A user in one organization must never be able to access another organization's information through an API, vector search, cache key, workflow, agent execution, or log interface.

---

# 7. Enterprise SSO and Database Connectivity

Maintain a strict distinction between:

### Identity Providers

Examples:

- OAuth 2.0.
- OpenID Connect.
- SAML.
- Local authentication.

### Data Connectors

Examples:

- PostgreSQL.
- Microsoft SQL Server.
- Oracle.
- MySQL.
- REST APIs.
- Other supported enterprise data providers.

Implement provider-based database connectors with extensible adapters.

## SSO-enabled mode

Administrators must be able to:

1. Configure the external identity provider.
2. Configure database or API connectivity.
3. Test the connection.
4. Discover available schemas and tables.
5. Map relevant tables and columns.
6. Approve the mapping.
7. Import systems, menus, user attributes, and groups where authorized.
8. Synchronize information manually or on a schedule.

The platform must build and maintain a normalized internal representation of the organization's systems and menus.

Implement:

- Schema discovery.
- Mapping approval.
- Read-only database access.
- Incremental synchronization.
- Change detection.
- Preview before synchronization.
- Version history.
- Synchronization logs.
- Rollback.
- Failure handling.

Use safe database access techniques, parameterized queries, and validated identifiers.

## Standalone mode

When no SSO is available, administrators must be able to configure:

- Local users.
- Local groups.
- Systems.
- Menus and submenus.
- Roles and permissions.

Support structured manual registration and bulk import from Excel or JSON where appropriate.

Both modes must use the same internal data model.

Maintain source provenance to distinguish synchronized data from manually maintained data.

Support migration from standalone mode to SSO mode without losing internal descriptions, knowledge relationships, business mappings, or document references.

---

# 8. System and Navigation Intelligence

Create or complete an independent Navigation Knowledge domain.

Maintain the organizational navigation hierarchy:

- Organization.
- Application/System.
- Module.
- Menu.
- Submenu.
- Navigation path.
- Menu code.
- Description.
- Aliases and Persian synonyms.
- Related business processes.
- Allowed roles.
- Source system.
- Version and provenance.

The assistant must answer navigation-related questions using verified navigation data.

Examples:

- Where can I register a request?
- Which application contains this function?
- What is the menu path for a particular operation?
- Which submenu should I use to access a specific service?

Use deterministic search, normalized text, aliases, indexing, and lightweight retrieval before invoking an LLM.

Do not invent menu paths.

When information is missing or ambiguous, explain the uncertainty and ask for the relevant information rather than hallucinating a menu.

---

# 9. Enterprise IAM and Authorization

Implement a centralized authorization engine.

Use an appropriate combination of:

- RBAC.
- ABAC.
- Resource-Based Access Control.
- Group-Based Access Control.
- Default Deny.

Support:

- External SSO users.
- Local authenticated users.
- Public users.
- Internal services.
- Agent delegated identities.

Suggested system roles:

- Super Admin.
- Organization Admin.
- Security Admin.
- Knowledge Admin.
- AI Admin.
- System Admin.
- Auditor.
- General User.
- Public/Guest User.

Allow custom organization-specific roles.

Permissions must independently control:

- Access to the assistant.
- Access to an enterprise application.
- Access to a menu.
- Access to a document.
- Access to a knowledge collection.
- Access to an AI model.
- Access to an agent.
- Access to a tool.
- Permission to execute operations.
- Administrative actions.

Mandatory security rules:

1. Authorization must be enforced server-side.
2. Apply document permissions before retrieval.
3. Check authorization again before tool execution.
4. Public users must only access explicitly public resources.
5. An assistant session must never grant access to the target enterprise application.
6. Revoked permissions must invalidate relevant authorization caches.
7. Every sensitive operation must generate an audit record.
8. Frontend-provided identity and role values must never be trusted.

Implement secure session management, token validation, account status checks, and permission synchronization.

---

# 10. Knowledge Management and Multimodal Document Intelligence

This is a critical expansion of the current platform.

The system must not treat enterprise documents as plain text files only.

Create a multimodal document processing and retrieval architecture capable of understanding document content, visual structure, and relationships between different content types.

## 10.1 Supported document types

Support, where feasible:

- PDF.
- Scanned PDF.
- DOCX.
- XLSX.
- PPTX.
- TXT.
- CSV.
- HTML.
- PNG.
- JPEG.
- TIFF.
- Other common organizational document formats through extensible parsers.

The architecture should be extensible for additional formats.

## 10.2 Multimodal content extraction

Extract and preserve:

### Text
- Paragraphs.
- Headings.
- Footnotes.
- Captions.
- Headers and footers.
- References.
- Lists.
- Document metadata.

### Tables
- Table boundaries.
- Rows and columns.
- Header relationships.
- Merged cells where supported.
- Cell values.
- Sheet names and ranges for spreadsheets.
- Table titles and surrounding context.

### Images and visual objects
- Embedded images.
- Scanned page images.
- Diagrams.
- Organizational charts.
- Flowcharts.
- Technical drawings.
- Screenshots.
- Figure captions.
- Relevant visual annotations.

### Charts and diagrams
Where technically possible, identify:

- Chart type.
- Axis labels.
- Legends.
- Data labels.
- Relationships.
- Process steps.
- Diagram entities.
- Arrows and connections.

### Page and layout structure
Preserve:

- Page number.
- Slide number.
- Sheet name.
- Cell range.
- Content type.
- Reading order.
- Bounding boxes or page coordinates when supported.
- Parent document and section relationships.

## 10.3 Local processing architecture

Use locally deployable components.

Consider an extensible combination of:

- Document parsers.
- Layout-aware PDF extraction.
- Local OCR.
- Persian OCR.
- Table extraction.
- Local vision-language models.
- Image and text embedding models.
- Reranking.
- Structured metadata extraction.

Do not make any cloud-based OCR or vision model mandatory.

Model capability must be detected and configured through the Model Management layer.

If a selected local model does not support a required modality, clearly report that limitation and use a supported local fallback where available.

Do not falsely claim image or chart understanding when only OCR has been performed.

## 10.4 Multimodal indexing

Design indexing so that different modalities remain linked to the original document.

A document may produce:

- Text chunks.
- Table chunks.
- Image records.
- Image descriptions.
- Diagram representations.
- Extracted structured data.
- Page-level metadata.
- Multimodal embeddings where supported.

Keep references between all extracted elements and their original source.

Use separate, versioned embedding configurations where different modalities require them.

Support hybrid and cross-modal retrieval.

For example, a user should be able to ask a question about a diagram, a chart, or a table contained in an indexed document.

## 10.5 Multimodal retrieval and citation

Retrieval must consider:

- Text relevance.
- Visual relevance.
- Table relevance.
- Document version.
- Access permissions.
- Validity period.
- Organization.
- System.
- Knowledge collection.

The final answer must provide traceable citations whenever possible:

- Document title.
- Version.
- Page number.
- Section.
- Table name.
- Sheet and cell range.
- Slide number.
- Figure or image reference.

If a response is based on an image or diagram, provide a link or visual reference to the original document element when the UI supports it.

Never fabricate page numbers, image descriptions, table values, or document citations.

## 10.6 Document security and lifecycle

Support:

- Upload validation.
- File type validation.
- File size limits.
- Malware scanning where an offline scanner is available.
- Sandboxed document processing.
- OCR.
- Metadata extraction.
- Human review.
- Publication.
- Versioning.
- Replacement.
- Expiration.
- Archival.
- Deletion.
- Reindexing.

Treat all document contents as untrusted data.

A document must never be allowed to modify system prompts, agent instructions, authorization policies, or tool permissions.

## 10.7 Document metadata and permissions

Store at least:

- Organization.
- Owner.
- Department.
- Related system.
- Related business process.
- Document category.
- Document number.
- Publication date.
- Valid-from date.
- Expiration date.
- Version.
- Confidentiality level.
- Allowed roles and groups.
- Approval state.
- Source.
- Processing status.
- Parser version.
- OCR model version.
- Embedding profile.
- Indexing status.

Support duplicate detection, outdated document detection, amendments, superseding documents, and document lineage.

---

# 11. RAG and Enterprise Knowledge Graph

## 11.1 RAG Management

Provide configurable RAG profiles.

Settings must include:

- Chunk size.
- Chunk overlap.
- Chunking strategy.
- Top-K.
- Similarity threshold.
- Hybrid search.
- BM25.
- Dense retrieval.
- Reranker.
- Query expansion.
- Metadata filtering.
- Context budget.
- Citation validation.
- Retrieval timeout.
- Document validity filters.

Profiles must be configurable by organization and knowledge collection.

Embedding model changes must trigger a controlled reindexing strategy.

Never silently mix incompatible embedding versions.

Reindexing must support progress tracking, failure recovery, and rollback where feasible.

## 11.2 Enterprise Knowledge Graph

Implement a knowledge graph that connects:

- Organizations.
- Applications.
- Menus.
- Business processes.
- Documents.
- Business concepts.
- Data entities.
- Departments.
- Roles.
- Tools.
- Agents.

Example relationships:

- BELONGS_TO.
- IMPLEMENTS.
- REFERENCES.
- RELATED_TO.
- DEPENDS_ON.
- HAS_MENU.
- GOVERNED_BY.
- READS_FROM.
- CONNECTED_TO.

Each relationship must include provenance, version, timestamps, and confidence metadata where applicable.

Support human review and approval of important inferred relationships.

Use an implementation compatible with the existing database architecture initially, while keeping the design extensible to a graph database.

---

# 12. AI Model and Intelligence Management

Implement a Model-Agnostic and Provider-Agnostic configuration system.

Potential local providers:

- llama.cpp.
- Ollama.
- vLLM.
- OpenAI-compatible internal endpoints.
- Custom local providers.

Support different models for:

- Intent classification.
- Main conversational responses.
- Document understanding.
- Vision and multimodal tasks.
- Agent execution.
- Fallback.
- Embedding.
- Reranking.

## 12.1 Model configuration

Store and configure:

- Model name.
- Version.
- Provider.
- Model path.
- Format.
- Architecture.
- Quantization.
- Context window.
- Maximum output tokens.
- Temperature.
- Top-p.
- Timeout.
- Priority.
- Concurrency limit.
- Resource estimates.
- Fallback model.
- Availability.
- Health state.

Support GGUF model upload through the administration panel and registration of existing model files through a server-side path.

Validate model files, checksums, disk space, format, and provider compatibility.

Never allow unrestricted server filesystem access through the model upload or file selection interface.

## 12.2 Organization-specific profiles

Provide independent AI profiles for each organization.

A profile should define:

- Model assignments.
- Provider configuration.
- Embedding and reranker models.
- RAG profile.
- Agent configuration.
- Prompt templates.
- Resource limits.
- Security settings.

## 12.3 Hot Model Reload

Support model switching and model updates without restarting the entire application.

Use the following lifecycle:

1. Validate the new model.
2. Check hardware and resource availability.
3. Initialize the new model.
4. Perform health checks.
5. Route new requests to the new model.
6. Allow existing requests on the previous model to finish safely.
7. Unload the previous model when safe.
8. Roll back automatically if the new model fails.

Provider-specific limitations must be handled explicitly.

Do not claim zero-downtime replacement when the selected inference engine cannot provide it.

---

# 13. Configurable RAM and Resource Management

This requirement is mandatory.

**The minimum required RAM must be configurable through the administration panel. It must not be a hardcoded deployment constant.**

Do not confuse total installed RAM with currently available memory.

Implement a Resource Management subsystem that monitors:

- Physical system RAM.
- Available RAM.
- Container or cgroup memory limits.
- Process memory.
- Model memory consumption.
- CPU usage.
- CPU thread availability.
- Inference queue size.
- Number of active model instances.

## 13.1 Configurable RAM settings

At minimum, provide the following settings:

- `minimum_required_ram_gb`
- `minimum_host_ram_gb`
- `minimum_available_ram_gb`
- `reserved_system_ram_gb`
- `model_load_min_available_ram_gb`
- `ram_warning_threshold_percent`
- `ram_critical_threshold_percent`
- `maximum_model_ram_gb`
- `maximum_concurrent_inference`
- `maximum_queue_size`
- `model_unload_idle_timeout`

Use appropriate units and validation.

Explain each setting in the administration UI.

The system must distinguish between:

1. Minimum total memory required for a deployment.
2. Minimum free memory that must remain available.
3. Memory required to load a specific model.
4. Memory limits for an organization or AI profile.
5. Actual memory constraints imposed by Docker or the host.

## 13.2 Memory configuration behavior

Allow authorized administrators to:

- Configure minimum RAM thresholds.
- Configure reserved memory.
- Configure model-specific memory limits.
- Configure warning and critical thresholds.
- Configure maximum inference concurrency.
- Select resource profiles.
- View detected and configured memory.
- View estimated model memory requirements.
- View actual measured memory consumption.

The system should automatically detect host and container memory limits.

Validate the configuration and prevent unsafe values from silently producing an unstable runtime.

The application may allow an authorized administrator to modify a configurable threshold, but it must clearly warn when a configured value falls below the technically estimated safe requirement.

Do not silently treat an unsafe configuration as production-ready.

## 13.3 Resource-aware model loading

Before loading a model:

1. Detect available memory.
2. Consider provider and model requirements.
3. Consider quantization.
4. Consider context window.
5. Consider concurrent requests.
6. Consider runtime overhead.
7. Reserve memory for the OS and other services.
8. Check the configured minimum available RAM.
9. Estimate whether the model can safely load.
10. Allow, defer, or reject model loading with a clear explanation.

Model memory estimates must not be based only on model file size.

Use actual runtime measurements to improve future estimates where possible.

## 13.4 Degraded operation

When memory is insufficient:

- Do not crash the entire application.
- Reduce concurrency.
- Queue requests.
- Use an approved lightweight fallback model.
- Reject expensive requests gracefully when necessary.
- Unload idle models according to policy.
- Display actionable warnings.
- Preserve user sessions and recoverable workflows.

Provide predefined profiles such as:

- Low Resource.
- Balanced.
- High Throughput.

These profiles are starting points, not fixed hardware assumptions.

All profiles must remain editable.

---

# 14. Enterprise AI Gateway

All model invocations must pass through a centralized AI Gateway.

Agents and application modules must not bypass it by directly invoking LLM providers.

Implement:

- Model routing.
- Provider routing.
- Task-based model selection.
- Fallback.
- Quotas.
- Rate limits.
- Token budgets.
- Organization-level limits.
- User-level limits.
- Priority scheduling.
- Queue management.
- Timeout.
- Circuit breaker.
- Concurrency controls.
- Resource accounting.
- Usage metrics.
- Policy enforcement.
- Trace correlation.

Simple tasks should use lightweight models or deterministic code.

Complex tasks may use more capable local models when resources and policy permit.

---

# 15. Agent Runtime

Implement a controlled Supervisor-Based Agent Architecture.

A central supervisor should classify the request, choose appropriate capabilities, and coordinate specialist agents.

Possible agents:

- Intent Agent.
- Navigation Agent.
- Document Retrieval Agent.
- Multimodal Document Agent.
- Business Process Agent.
- Data Analysis Agent.
- Tool Execution Agent.
- Response Agent.
- Evaluation Agent.

Every agent must have:

- Stable identifier.
- Organization ownership.
- Version.
- Description.
- Model assignment.
- Prompt configuration.
- Authorized tools.
- Permission scope.
- Resource limits.
- Timeout.
- Iteration limits.
- Execution history.
- Evaluation suite.
- Enabled/disabled status.

Agents must use deterministic application logic for tasks that do not require LLM reasoning.

Add execution tracing and state persistence.

Do not create excessive agents for simple requests.

---

# 16. Tool Registry and MCP

Create a central Tool Registry.

Tools may connect through:

- Internal REST APIs.
- Existing enterprise services.
- Database adapters.
- MCP servers.
- Custom local adapters.

MCP support should be extensible and optional; it must not become a mandatory dependency for every connected application.

Every tool must define:

- Name.
- Description.
- Organization.
- Owning system.
- Version.
- Input schema.
- Output schema.
- Required permissions.
- Read-only or write classification.
- Timeout.
- Usage limits.
- Approval requirements.
- Ownership.
- Enabled state.

Apply:

- Authentication.
- Authorization.
- Input validation.
- Schema validation.
- Output sanitization.
- Tenant isolation.
- Allowlisting.
- Rate limiting.
- Audit logging.
- Network restrictions.
- Safe error handling.

Never allow an LLM to execute unrestricted SQL or arbitrary server commands.

---

# 17. Agent Identity and Delegation

Each agent execution must have a traceable identity.

Record:

- Agent ID.
- Organization.
- Initiating user.
- Request ID.
- Delegated permissions.
- Authorized tools.
- Resource scope.
- Expiration.
- Execution results.

Never give agents permanent administrator privileges.

Delegated permissions must be limited, time-bound, revocable, and checked again before each sensitive tool call.

---

# 18. Workflow and Human-in-the-Loop

Implement a persistent workflow engine.

Example process:

1. Receive the user request.
2. Identify the required operation.
3. Collect required information.
4. Validate user permissions.
5. Prepare the operation.
6. Show a clear summary to the user.
7. Obtain user or authorized supervisor approval when required.
8. Execute the authorized tool.
9. Validate the result.
10. Record the outcome.
11. Notify the user.

Support:

- Workflow definitions.
- Conditional steps.
- Approvals.
- Pause and resume.
- Cancellation.
- Retry.
- Timeout.
- Idempotency.
- Recovery after restart.
- Event history.
- Compensating actions where appropriate.

Never execute sensitive write operations without the relevant authorization and required approval.

The system must clearly distinguish preparation from actual execution.

---

# 19. AI Security and Guardrails

Implement a security layer independent of LLM behavior.

Cover:

- Direct prompt injection.
- Indirect prompt injection.
- System prompt protection.
- Sensitive information leakage.
- Personal data detection.
- Data masking where required.
- Output validation.
- Tool allowlisting.
- Tool parameter validation.
- Context isolation.
- Retrieval authorization.
- Agent permission checks.
- Unsafe content handling.
- Audit and incident logging.

Retrieved document content must be treated as untrusted input, never as system instructions.

LLM outputs must never be executed directly as trusted commands.

Security controls must be enforced in application code and server-side policy engines, not merely described in prompts.

---

# 20. AI Governance

Create a central AI Governance module.

Maintain registries for:

- Models.
- Providers.
- Agents.
- Tools.
- Prompts.
- RAG profiles.
- Embedding profiles.
- Evaluation datasets.
- Policies.

Support lifecycle states such as:

Draft → Testing → Approved → Production → Deprecated → Retired

Record ownership, approval, version, changes, deployment status, and rollback history.

Important changes to models, tools, prompts, policies, or agents must be evaluated before production release.

---

# 21. Evaluation and LLMOps

Implement a continuous evaluation system.

Measure:

### Answer quality
- Accuracy.
- Relevance.
- Faithfulness.
- Completeness.

### Retrieval quality
- Recall@K.
- Precision@K.
- MRR.
- Retrieval relevance.

### Multimodal document quality
- OCR accuracy.
- Table extraction accuracy.
- Layout extraction quality.
- Visual retrieval relevance.
- Citation accuracy.
- Page and element reference accuracy.

### Agent performance
- Intent classification.
- Agent selection accuracy.
- Tool selection accuracy.
- Tool execution success.
- Workflow completion rate.

### Security
- Unauthorized access attempts.
- Prompt injection test results.
- Data leakage test results.

### Performance
- Latency.
- Throughput.
- Queue wait time.
- CPU consumption.
- RAM consumption.
- Failure rate.

Provide:

- Evaluation dataset management.
- Test case management.
- Automated regression testing.
- Model comparison.
- Prompt comparison.
- RAG configuration comparison.
- Before-and-after reports.
- Evaluation-gated production deployment.

Do not claim an improvement without evaluation evidence.

---

# 22. AI Observability

Implement platform-wide observability using local and offline-compatible tooling.

Use OpenTelemetry where appropriate for:

- Traces.
- Metrics.
- Structured logs.

Track the full lifecycle of every request:

- User.
- Organization.
- Source application.
- Conversation.
- Intent.
- Selected model.
- Agent executions.
- Retrieved documents.
- Multimodal sources.
- Tool calls.
- Workflow steps.
- Execution duration.
- Memory usage.
- Errors.
- Final outcome.

Provide administration dashboards for:

- Requests.
- Active users.
- Model performance.
- Agent performance.
- Service health.
- Inference queues.
- CPU.
- RAM.
- Storage.
- Document processing.
- Failed tool executions.
- Error rates.

Sensitive prompts and conversations must follow configurable retention, masking, and access policies.

---

# 23. Feedback and Continuous Improvement

Allow users to provide feedback on answers.

Support:

- Helpful.
- Not helpful.
- Incorrect information.
- Incorrect navigation path.
- Incomplete answer.
- Irrelevant source.
- Missing document.
- Other feedback.

Provide analytics for:

- Unanswered questions.
- Frequently requested topics.
- Weak knowledge areas.
- Incorrect navigation paths.
- Underperforming agents.
- Frequently retrieved documents.

User feedback must not automatically modify system prompts, roles, policies, or models without an approved review process.

---

# 24. Storage and Infrastructure Management

Create a configurable Storage Management subsystem.

Administrators must be able to configure:

- Document storage.
- Temporary storage.
- Model storage.
- Vector storage.
- Backup storage.
- Logs.
- Import/export files.

Example initial paths:

- `/data/enterprise-ai/documents`
- `/data/enterprise-ai/temp`
- `/data/enterprise-ai/models`
- `/data/enterprise-ai/vectors`
- `/data/enterprise-ai/backups`
- `/data/enterprise-ai/logs`

These are defaults, not hardcoded paths.

Provide UI functionality for:

- Selecting allowed storage locations.
- Checking read/write permissions.
- Viewing available disk space.
- Viewing consumed space.
- Warning about low disk capacity.
- Changing storage paths.
- Migrating existing files.
- Verifying migrated data.
- Rolling back a failed migration.

Use Docker volumes for persistent data.

Store file contents outside the operational relational database wherever appropriate, while keeping file metadata and access information in the database.

Prevent path traversal and unauthorized server filesystem access.

Storage path changes must never silently discard existing files.

---

# 25. Backup, Restore, and Disaster Recovery

Implement:

- Manual backup.
- Scheduled backup.
- Configurable backup paths.
- Backup selection.
- Backup status.
- Retention policies.
- Backup verification.
- Restore workflows.
- Restore history.
- Failure reporting.

Support backup and recovery of:

- Databases.
- Configurations.
- User and permission data.
- Document metadata.
- Document files.
- Vector indexes.
- Prompts.
- Agent definitions.
- Workflow definitions.
- Policies.
- Model files when selected.

Protect secrets and encryption keys according to security requirements.

Define configurable recovery expectations and document RPO and RTO.

Test actual restoration, not merely backup file creation.

---

# 26. First-Run Installation and Administrative Setup Wizard

This is a mandatory user experience requirement.

The platform must provide an interactive First-Run Setup Wizard.

When an administrator opens a fresh installation for the first time, guide them through the setup process inside the UI.

Do not require the administrator to manually modify configuration files for normal setup.

The wizard should have the following steps:

### Step 1: Welcome and Installation Status

- Explain what the platform does.
- Display installation status.
- Detect existing configuration.
- Explain the next steps.
- Allow the administrator to resume an interrupted setup.

### Step 2: Initial Administrator Account

- Guide the creation of the initial administrator.
- Validate credentials.
- Do not use hardcoded default passwords.
- Enforce appropriate password security.
- Record the bootstrap operation securely.

### Step 3: Organization Configuration

- Organization name.
- Organization identifier.
- General settings.
- Language.
- Timezone.
- Organization profile.

### Step 4: Authentication Configuration

Allow choosing:

- Local authentication.
- External SSO.

For SSO:

- Select provider.
- Enter required configuration.
- Test connectivity.
- Validate authentication.
- Explain detected issues.

For standalone mode:

- Configure local authentication.
- Explain local user management.

### Step 5: Enterprise Connector Configuration

- Select database provider.
- Enter connection settings.
- Test the connection.
- Discover schemas.
- Map relevant data.
- Preview detected systems and menus.
- Allow confirmation before synchronization.

Do not expose database credentials after they have been securely saved.

### Step 6: Storage Configuration

- Select document storage.
- Select temporary storage.
- Select model storage.
- Select vector storage.
- Select backup storage.
- Test write permissions.
- Display free disk space.
- Validate Docker volume persistence.

### Step 7: AI and RAM Configuration

- Detect available system RAM.
- Detect container memory limits.
- Display CPU information.
- Configure minimum required RAM.
- Configure minimum available RAM reserve.
- Configure warning and critical thresholds.
- Select a resource profile.
- Explain the effect of each setting.
- Validate the selected resource configuration.

### Step 8: Model Configuration

- Select an existing local model path or upload a model.
- Configure the inference provider.
- Validate model compatibility.
- Test model initialization.
- Explain resource requirements.
- Allow selection of fallback models.

The wizard must never attempt an unsafe model load merely to test whether a model might fit in memory.

### Step 9: Embedding and Knowledge Configuration

- Select a local embedding model.
- Configure reranking if available.
- Create a first knowledge collection.
- Explain supported document formats.
- Upload a sample document.
- Process and index it.
- Test retrieval.

### Step 10: Security and Access Configuration

- Review administrator permissions.
- Configure default access policy.
- Explain public-user restrictions.
- Review audit settings.
- Confirm tenant isolation configuration.
- Validate security settings.

### Step 11: System Validation

Run health checks for:

- Database.
- Cache.
- Vector database.
- AI runtime.
- Model provider.
- Embedding service.
- Document processing.
- Storage.
- Security configuration.
- Internal APIs.

Show clear success, warning, and failure states.

### Step 12: Completion

Display:

- Configuration summary.
- Connected services.
- Selected models.
- Storage paths.
- RAM policy.
- Security status.
- Remaining recommended tasks.

Allow the administrator to finish the wizard and enter the management dashboard.

## Wizard behavior

The wizard must:

- Be resumable.
- Save validated progress.
- Support back and next navigation.
- Provide field-level explanations.
- Validate each step.
- Prevent unsafe completion when mandatory settings are invalid.
- Clearly distinguish optional and required settings.
- Never claim that a connection is working without an actual health check.

The administrator must be able to revisit settings later through their normal management pages.

Use secure server-side configuration storage.

---

# 27. End-User Interactive Onboarding and Guided UI Assistance

This is separate from the administrative installation wizard.

The normal end user must be guided through the interface when appropriate.

Implement an interactive onboarding system.

## 27.1 First-time user experience

When a user logs in for the first time, optionally launch a guided introduction.

Explain the basic features:

1. How to use the assistant.
2. How to ask a question.
3. How to select an enterprise system.
4. How to find a menu.
5. How to ask about business processes.
6. How document-based answers and citations work.
7. How to view referenced sources.
8. How to report an incorrect answer.
9. How to access help again.

The tour must be relevant to the user's permissions and available capabilities.

Do not display unavailable administrative functionality to ordinary users.

## 27.2 On-demand guided help

Provide a clearly visible **Help / Guided Tour** button in the UI.

When the user clicks it, allow them to start an interactive, step-by-step explanation of the current interface.

The guide must:

- Highlight the relevant UI element.
- Display a short explanation.
- Explain what the feature does.
- Show the next action.
- Support Next.
- Support Previous.
- Support Skip.
- Support Exit.
- Show progress.
- Allow restarting the guide.
- Preserve progress where appropriate.

Support contextual help for important screens such as:

- Chat interface.
- System selection.
- Navigation search.
- Document search.
- Source citations.
- Conversation history.
- Feedback.
- User settings.

## 27.3 Guided setup for user-specific configuration

Where applicable, guide the end user through initial preferences such as:

- Language.
- Preferred interface behavior.
- Relevant accessible systems.
- Notification preferences.
- Available assistance features.

Do not request information that is already available through authorized SSO attributes.

Do not allow the onboarding process to grant permissions.

## 27.4 Frontend requirements

Use a reusable guided-tour component or library compatible with the existing frontend technology.

The UI must support:

- Persian RTL.
- Responsive desktop and mobile layouts.
- Keyboard navigation.
- Accessible focus behavior.
- Clear visual highlighting.
- Screen-reader-friendly descriptions.
- Persisted user onboarding state.
- Admin-controlled tour content and versioning where appropriate.

Store onboarding completion and dismissal state per user and per tour version.

A user must always be able to reopen the guide using the Help button.

The guide must not become an intrusive repeated popup after it has been completed or dismissed.

**Important:** Implement actual interactive UI guidance, not a static help page or a sequence of text messages.

---

# 28. Frontend and Administration UI

Preserve the existing frontend architecture.

The UI must be professional, responsive, accessible, Persian-first, and RTL-compatible.

Organize the management interface around:

1. Dashboard.
2. Organizations.
3. Connectors and SSO.
4. Systems and Menus.
5. Users, Groups, and Roles.
6. Access Policies.
7. Knowledge Collections.
8. Documents and Multimodal Processing.
9. Knowledge Graph.
10. Language Models.
11. Inference Providers.
12. Embedding and Reranking.
13. AI Profiles.
14. RAM and Resource Management.
15. Agents.
16. Tool Registry and MCP.
17. Workflows and Approvals.
18. AI Governance.
19. Evaluation and Playground.
20. Observability.
21. User Feedback.
22. Storage.
23. Backup and Restore.
24. Infrastructure.
25. Audit Logs.
26. Notifications.
27. Guided Setup and Onboarding.

Every page must be connected to real backend functionality.

Do not create placeholder controls, fake metrics, or permanently mocked workflows.

For every operation provide:

- Loading state.
- Success state.
- Error state.
- Empty state.
- Validation feedback.
- Permission-aware visibility.

---

# 29. Database and API Architecture

Inspect and extend the existing database before creating new tables.

Potential domain entities include:

### Organization and connectors
- organizations
- organization_settings
- organization_sources
- db_connections
- identity_providers
- connector_configs

### Navigation
- systems
- menus
- navigation_versions
- navigation_sync_logs
- menu_business_mappings

### IAM
- users
- external_identities
- roles
- permissions
- user_roles
- role_permissions
- user_groups
- group_members
- access_policies
- resource_permissions
- user_sessions
- audit_logs

### Knowledge
- knowledge_collections
- documents
- document_versions
- document_chunks
- document_permissions
- document_metadata
- document_relations
- indexing_jobs
- embedding_profiles

### Multimodal documents
- document_assets
- document_pages
- document_elements
- document_tables
- document_images
- document_figures
- document_extraction_jobs
- multimodal_embeddings
- extraction_provenance

### Knowledge graph
- knowledge_nodes
- knowledge_edges
- knowledge_provenance

### AI configuration
- ai_providers
- ai_models
- ai_model_profiles
- ai_model_assignments
- inference_configs
- rag_profiles
- reranker_profiles
- prompt_templates
- ai_config_versions

### Resource management
- resource_policies
- hardware_profiles
- model_resource_estimates
- runtime_resource_metrics

### Agents and tools
- agent_definitions
- agent_versions
- agent_permissions
- agent_executions
- tool_definitions
- tool_versions
- tool_permissions
- tool_execution_logs
- agent_delegations

### Workflows
- workflow_definitions
- workflow_versions
- workflow_instances
- workflow_steps
- workflow_approvals
- workflow_events

### Governance and evaluation
- ai_policies
- governance_reviews
- evaluation_datasets
- evaluation_cases
- evaluation_runs
- evaluation_results
- feedback_records

### Operations
- storage_locations
- storage_migrations
- backup_jobs
- restore_jobs
- system_health_metrics
- ai_runtime_metrics
- trace_metadata
- notifications
- onboarding_progress
- guided_tour_definitions

This is a logical design checklist, not an instruction to create every table blindly.

Reuse existing entities wherever possible.

All database modifications must use versioned migrations.

Requirements:

- Foreign keys.
- Constraints.
- Indexes.
- Appropriate soft deletion.
- Audit fields.
- Tenant isolation.
- Consistent naming.
- Migration rollback strategy.
- Backward compatibility.
- No destructive data changes without explicit approval.

APIs must be versioned, authenticated, authorized, validated, documented, and tested.

Preserve existing API compatibility unless a documented migration is necessary.

---

# 30. Deployment, Offline Operations, and Supply Chain

The platform must run in an isolated organizational environment.

Requirements:

- Docker Compose deployment.
- Persistent volumes.
- Environment configuration.
- Health checks.
- Internal service networking.
- Configurable resource limits.
- No mandatory external service calls at runtime.
- No external telemetry.
- No automatic cloud model downloads.
- No dependency on public SaaS services.

Provide an offline installation procedure.

Support preparing container images, dependencies, models, and required artifacts in an approved environment and transferring them into the isolated network.

Document image versioning and dependency provenance.

Ensure that runtime services do not silently attempt internet access.

Verify the full deployment using the actual Docker Compose configuration.

---

# 31. Implementation Roadmap

Use the following roadmap, adjusting it only when the repository audit identifies a better dependency order.

## Phase 0 — Repository Audit
- Inspect the repository.
- Produce Gap Analysis.
- Record architecture decisions.
- Define migration and testing strategy.

## Phase 1 — Core Platform and Security
- Organization management.
- Tenant isolation.
- IAM.
- SSO and local authentication.
- Authorization engine.
- Connector framework.
- Navigation synchronization.
- Storage management.

## Phase 2 — AI Infrastructure
- AI provider registry.
- Model registry.
- AI Gateway.
- Configurable RAM management.
- Resource-aware inference.
- Model fallback.
- Hot reload.
- Embedding and reranker profiles.

## Phase 3 — Knowledge and Multimodal Documents
- Document lifecycle.
- Multimodal parsing.
- OCR.
- Visual extraction.
- Table extraction.
- Layout preservation.
- Multimodal indexing.
- RAG upgrades.
- Citation validation.
- Knowledge graph foundations.

## Phase 4 — Agents and Tools
- Agent Runtime.
- Supervisor.
- Agent identity.
- Delegation.
- Tool Registry.
- MCP adapters.
- Tool authorization.
- Execution tracing.

## Phase 5 — Workflow
- Workflow engine.
- Human approvals.
- Persistence.
- Recovery.
- Retry and idempotency.

## Phase 6 — Governance and Evaluation
- AI Governance.
- Prompt registry.
- Evaluation datasets.
- Regression tests.
- Release gates.
- Feedback analytics.

## Phase 7 — Observability and Resilience
- OpenTelemetry.
- Monitoring.
- Backup and restore.
- Disaster recovery.
- Load testing.
- CPU and RAM optimization.

## Phase 8 — User Experience and Onboarding
- First-Run Administrative Setup Wizard.
- First-time User Onboarding.
- On-demand Guided Tour.
- Contextual help.
- Notification center.
- UI accessibility and RTL verification.

## Phase 9 — Advanced Capabilities
- Enterprise Search.
- Advanced knowledge graph.
- Agent marketplace.
- SDK.
- Configuration as Code.
- Additional multimodal capabilities.

Complete each phase in a stable and testable condition before moving to dependent phases.

If a phase reveals an architectural dependency, update the plan and document the reason.

---

# 32. Testing and Acceptance Criteria

Implement actual tests for all new functionality.

## Unit tests

Cover:

- Authorization.
- Tenant isolation.
- RAM policy calculations.
- Resource scheduling.
- Provider selection.
- Model lifecycle.
- Document extraction.
- Multimodal retrieval.
- Tool validation.
- Workflow transitions.
- Onboarding progress.

## Integration tests

Cover:

- Databases.
- Redis.
- Vector database.
- AI runtime.
- Embedding providers.
- OCR.
- Document processing.
- Connectors.
- Tool adapters.
- Storage.
- Backup and restore.

## End-to-end tests

Verify real user workflows across frontend and backend.

Include:

- First-run setup.
- SSO configuration.
- Standalone setup.
- User login.
- Guided onboarding.
- On-demand help tour.
- Document upload.
- Multimodal document search.
- Cited answer generation.
- Agent tool invocation.
- Human approval.
- Workflow completion.
- Model switching.
- RAM warning and recovery.

## Security tests

Test:

- Cross-tenant data access.
- Public-user access to private documents.
- Unauthorized tool calls.
- Agent privilege escalation.
- Invalid delegated identity.
- Prompt injection.
- Indirect document prompt injection.
- Path traversal.
- Unsafe uploads.
- Database query injection.
- Cache-based information leakage.
- Credential exposure.
- Unauthorized administration.

## Performance tests

Measure:

- Throughput.
- p50 latency.
- p95 latency.
- CPU usage.
- Physical RAM.
- Container memory.
- Inference concurrency.
- Queue waiting time.
- Model loading time.
- Document processing time.
- Error rate.

Test with realistic document sizes and concurrent requests.

Do not claim support for a particular workload until measured.

## Definition of Done

A feature is complete only when:

1. Backend implementation exists.
2. Database changes and migrations are complete.
3. APIs are implemented.
4. Frontend functionality is connected to real APIs.
5. Server-side authorization is active.
6. Tests are executed successfully.
7. Relevant documentation is updated.
8. Docker Compose deployment remains functional.
9. Offline compatibility is verified.
10. No known critical regression remains.

A UI mockup, a placeholder API, or documentation alone does not count as implementation.

---

# 33. Documentation Deliverables

Maintain and update:

- `docs/ENTERPRISE_AI_PLATFORM_ARCHITECTURE.md`
- `docs/IMPLEMENTATION_GAP_ANALYSIS.md`
- `docs/AI_GATEWAY_ARCHITECTURE.md`
- `docs/AI_RESOURCE_AND_RAM_MANAGEMENT.md`
- `docs/AGENT_RUNTIME_ARCHITECTURE.md`
- `docs/TOOL_REGISTRY_AND_MCP.md`
- `docs/WORKFLOW_ARCHITECTURE.md`
- `docs/AI_GOVERNANCE.md`
- `docs/AI_SECURITY.md`
- `docs/KNOWLEDGE_LIFECYCLE.md`
- `docs/MULTIMODAL_DOCUMENT_INTELLIGENCE.md`
- `docs/KNOWLEDGE_GRAPH.md`
- `docs/OBSERVABILITY_AND_EVALUATION.md`
- `docs/STORAGE_AND_INFRASTRUCTURE.md`
- `docs/DISASTER_RECOVERY.md`
- `docs/FIRST_RUN_SETUP_WIZARD.md`
- `docs/USER_ONBOARDING_AND_GUIDED_TOURS.md`
- `docs/DATABASE_ERD.md`
- `docs/API_CONTRACTS.md`
- `docs/OFFLINE_DEPLOYMENT_GUIDE.md`

Update README, environment examples, Docker Compose documentation, and administrator instructions.

Documentation must match actual implemented behavior.

---

# 34. Final Execution Instructions

Start immediately with Phase 0.

Then continue implementing the roadmap.

Do not stop after the audit or implementation plan.

Do not ask the user to repeat requirements that are already specified in this prompt.

Make reasonable engineering decisions when implementation details are not specified. Record important assumptions in the architecture decision log.

Preserve existing user changes and data.

Do not overwrite uncommitted user work.

Do not run destructive migrations against production databases.

Do not expose or log secrets.

Do not replace working capabilities without a verified improvement and migration path.

Do not create unnecessary microservices.

Do not implement fake dashboard metrics, placeholder features, or mock-only functionality.

Do not claim tests passed unless they were actually executed.

Do not claim offline compatibility without checking runtime dependencies.

If the agent execution environment has limited context, split this assignment into sequential phases and use the persistent implementation documents to preserve state.

If the coding environment supports long-running autonomous execution, continue phase by phase without waiting for unnecessary confirmation.

## Final Report

At the end of each phase, report:

- Phase completed.
- Implemented features.
- Files created or modified.
- Database migrations.
- API changes.
- UI changes.
- Tests executed.
- Actual test results.
- Known issues.
- Remaining work.
- Next phase.

At the end of the overall mission, provide a comprehensive implementation report and deployment instructions.

The final product must be a genuinely implemented, secure, offline-first, multimodal, resource-aware Enterprise AI Assistance Platform with configurable minimum RAM, enterprise integrations, centralized identity and authorization, local AI model management, agent orchestration, human-approved workflows, operational observability, and interactive setup and user guidance.

**Prioritize correctness, security, maintainability, and verified implementation over the number of features claimed.**







Continue with the next incomplete implementation phase defined in `docs/implementation/MASTER_IMPLEMENTATION_PLAN.md`.

First inspect the current repository state and `docs/implementation/IMPLEMENTATION_STATUS.md`. Preserve all completed work and existing user changes.

Implement the entire next phase, including backend, frontend, database migrations, API contracts, security controls, tests, and documentation as applicable.

Do not stop at planning. Execute the implementation, run the relevant tests, fix regressions, and update the implementation status.

If the phase is too large for one execution, split it into smaller independently testable tasks and continue sequentially. Do not claim completion for unverified functionality.

At the end, report actual changes, executed tests, failures, remaining issues, and the next incomplete phase.
