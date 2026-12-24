import { DatabaseEngine } from '@enterprise-ai/shared-types';
import { IDatabaseProvider } from '../interfaces/database-provider.interface';

export interface MigrationPlanItem {
  version: string;
  name: string;
  action: 'CREATE_TABLE' | 'CREATE_INDEX' | 'SKIP_EXISTING';
  sql: string;
}

export interface MigrationReport {
  dryRun: boolean;
  engine: DatabaseEngine;
  existingTables: string[];
  plan: MigrationPlanItem[];
  appliedCount: number;
}

const CORE_TABLES = [
  'schema_migrations',
  'system_settings',
  'identity_config',
  'sso_api_configs',
  'db_connections',
  'users',
  'roles',
  'permissions',
  'user_roles',
  'role_permissions',
  'user_applications',
  'applications',
  'menus',
  'public_access_policies',
  'knowledge_collections',
  'documents',
  'document_versions',
  'conversations',
  'messages',
  'audit_logs',
  'sync_jobs',
];

function ddlForEngine(engine: DatabaseEngine): Record<string, string> {
  const txt = engine === DatabaseEngine.ORACLE ? 'CLOB' : engine === DatabaseEngine.MSSQL ? 'NVARCHAR(MAX)' : 'TEXT';
  const str = (n: number) => (engine === DatabaseEngine.ORACLE ? `VARCHAR2(${n})` : `VARCHAR(${n})`);
  const bool = (def: boolean) => {
    if (engine === DatabaseEngine.ORACLE) return `NUMBER(1) DEFAULT ${def ? 1 : 0}`;
    if (engine === DatabaseEngine.MSSQL) return `BIT DEFAULT ${def ? 1 : 0}`;
    return `BOOLEAN DEFAULT ${def ? 'TRUE' : 'FALSE'}`;
  };
  const ts = engine === DatabaseEngine.ORACLE ? 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP' : 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP';
  const json = engine === DatabaseEngine.POSTGRES ? 'JSONB' : txt;

  return {
    schema_migrations: `CREATE TABLE schema_migrations (version ${str(64)} PRIMARY KEY, name ${str(255)} NOT NULL, applied_at ${ts})`,
    system_settings: `CREATE TABLE system_settings (id ${str(36)} PRIMARY KEY, setting_key ${str(128)} UNIQUE NOT NULL, value_encrypted ${txt}, is_secret ${bool(false)}, updated_at ${ts})`,
    identity_config: `CREATE TABLE identity_config (id ${str(36)} PRIMARY KEY, mode ${str(32)} NOT NULL, sso_strategy ${str(32)}, source_of_truth ${json}, public_access_enabled ${bool(false)}, setup_completed ${bool(false)}, updated_at ${ts})`,
    sso_api_configs: `CREATE TABLE sso_api_configs (id ${str(36)} PRIMARY KEY, name ${str(128)} NOT NULL, base_url ${str(512)} NOT NULL, auth_method ${str(64)} NOT NULL, endpoints ${json}, response_mappings ${json}, credentials_encrypted ${txt}, tls_verify ${bool(true)}, timeout_ms INT DEFAULT 10000)`,
    db_connections: `CREATE TABLE db_connections (id ${str(36)} PRIMARY KEY, purpose ${str(32)} NOT NULL, engine ${str(32)} NOT NULL, host ${str(255)} NOT NULL, port INT NOT NULL, database_name ${str(128)} NOT NULL, schema_name ${str(128)}, username ${str(128)} NOT NULL, password_encrypted ${txt} NOT NULL, ssl_enabled ${bool(false)})`,
    users: `CREATE TABLE users (id ${str(36)} PRIMARY KEY, username ${str(128)} UNIQUE NOT NULL, email ${str(255)}, full_name ${str(255)}, password_hash ${str(512)}, principal_type ${str(32)} NOT NULL, is_active ${bool(true)}, failed_attempts INT DEFAULT 0, locked_until TIMESTAMP NULL, created_at ${ts})`,
    roles: `CREATE TABLE roles (id ${str(36)} PRIMARY KEY, code ${str(64)} UNIQUE NOT NULL, name ${str(128)} NOT NULL, description ${txt}, is_system ${bool(false)})`,
    permissions: `CREATE TABLE permissions (id ${str(36)} PRIMARY KEY, code ${str(128)} UNIQUE NOT NULL, resource ${str(64)} NOT NULL, action ${str(64)} NOT NULL, description ${txt})`,
    user_roles: `CREATE TABLE user_roles (user_id ${str(36)} NOT NULL, role_id ${str(36)} NOT NULL, PRIMARY KEY (user_id, role_id))`,
    role_permissions: `CREATE TABLE role_permissions (role_id ${str(36)} NOT NULL, permission_id ${str(36)} NOT NULL, PRIMARY KEY (role_id, permission_id))`,
    user_applications: `CREATE TABLE user_applications (user_id ${str(36)} NOT NULL, application_code ${str(64)} NOT NULL, PRIMARY KEY (user_id, application_code))`,
    applications: `CREATE TABLE applications (id ${str(36)} PRIMARY KEY, code ${str(64)} UNIQUE NOT NULL, name ${str(255)} NOT NULL, description ${txt}, base_url ${str(512)}, source_type ${str(32)} NOT NULL, is_active ${bool(true)}, public_access_enabled ${bool(false)}, last_synced_at TIMESTAMP NULL, created_at ${ts})`,
    menus: `CREATE TABLE menus (id ${str(36)} PRIMARY KEY, application_id ${str(36)} NOT NULL, parent_menu_id ${str(36)}, code ${str(128)} NOT NULL, title ${str(255)} NOT NULL, description ${txt}, route ${str(512)} NOT NULL, keywords_fa ${txt}, sort_order INT DEFAULT 0, is_active ${bool(true)}, is_public ${bool(false)}, required_permission ${str(128)})`,
    public_access_policies: `CREATE TABLE public_access_policies (id ${str(36)} PRIMARY KEY, global_enabled ${bool(false)}, max_requests_per_min INT DEFAULT 20, max_conversation_minutes INT DEFAULT 30, session_ttl_seconds INT DEFAULT 1800, allowed_origins ${json}, allowed_capabilities ${json})`,
    knowledge_collections: `CREATE TABLE knowledge_collections (id ${str(36)} PRIMARY KEY, code ${str(64)} UNIQUE NOT NULL, name ${str(255)} NOT NULL, application_code ${str(64)} NOT NULL, classification ${str(32)} NOT NULL, is_public ${bool(false)})`,
    documents: `CREATE TABLE documents (id ${str(36)} PRIMARY KEY, collection_id ${str(36)}, title ${str(512)} NOT NULL, doc_number ${str(128)}, application_code ${str(64)} NOT NULL, classification ${str(32)} NOT NULL, status ${str(32)} NOT NULL, is_public ${bool(false)}, current_version INT DEFAULT 1, created_at ${ts})`,
    document_versions: `CREATE TABLE document_versions (id ${str(36)} PRIMARY KEY, document_id ${str(36)} NOT NULL, version_number INT NOT NULL, file_path ${str(512)} NOT NULL, file_hash ${str(128)} NOT NULL, mime_type ${str(128)}, chunk_count INT DEFAULT 0, ocr_status ${str(32)}, created_at ${ts})`,
    conversations: `CREATE TABLE conversations (id ${str(36)} PRIMARY KEY, principal_id ${str(128)} NOT NULL, principal_type ${str(32)} NOT NULL, application_code ${str(64)} NOT NULL, is_anonymous ${bool(false)}, expires_at TIMESTAMP NULL, created_at ${ts})`,
    messages: `CREATE TABLE messages (id ${str(36)} PRIMARY KEY, conversation_id ${str(36)} NOT NULL, role ${str(32)} NOT NULL, content ${txt} NOT NULL, citations ${json}, navigation_suggestions ${json}, created_at ${ts})`,
    audit_logs: `CREATE TABLE audit_logs (id ${str(36)} PRIMARY KEY, actor_id ${str(128)}, actor_type ${str(32)}, action ${str(128)} NOT NULL, resource_type ${str(64)}, resource_id ${str(128)}, status ${str(32)} NOT NULL, metadata ${json}, ip_address ${str(64)}, created_at ${ts})`,
    sync_jobs: `CREATE TABLE sync_jobs (id ${str(36)} PRIMARY KEY, source ${str(32)} NOT NULL, status ${str(32)} NOT NULL, records_synced INT DEFAULT 0, error_message ${txt}, started_at ${ts}, finished_at TIMESTAMP NULL)`,
  };
}

export class MigrationEngine {
  constructor(private readonly provider: IDatabaseProvider) {}

  async generatePlan(schema?: string): Promise<MigrationReport> {
    const engine = this.provider.getDialect();
    const tables = await this.provider.discoverTables(schema);
    const existingSet = new Set(tables.map((t) => t.name.toLowerCase()));
    const ddlMap = ddlForEngine(engine);

    const plan: MigrationPlanItem[] = CORE_TABLES.map((tableName, idx) => {
      const version = `001_${String(idx + 1).padStart(2, '0')}`;
      if (existingSet.has(tableName.toLowerCase())) {
        return {
          version,
          name: `create_${tableName}`,
          action: 'SKIP_EXISTING',
          sql: '',
        };
      }
      return {
        version,
        name: `create_${tableName}`,
        action: 'CREATE_TABLE',
        sql: ddlMap[tableName],
      };
    });

    return {
      dryRun: true,
      engine,
      existingTables: Array.from(existingSet),
      plan,
      appliedCount: 0,
    };
  }

  async applyMigrations(schema?: string, dryRun = false): Promise<MigrationReport> {
    const report = await this.generatePlan(schema);
    if (dryRun) {
      return report;
    }

    let applied = 0;
    for (const step of report.plan) {
      if (step.action === 'CREATE_TABLE' && step.sql) {
        await this.provider.execute(step.sql);
        applied++;
      }
    }

    return {
      ...report,
      dryRun: false,
      appliedCount: applied,
    };
  }
}
