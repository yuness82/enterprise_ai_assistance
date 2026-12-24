import { Pool } from 'pg';
import { DatabaseEngine } from '@enterprise-ai/shared-types';
import {
  ColumnInfo,
  ConnectionTestResult,
  DatabaseConnectionConfig,
  ForeignKeyInfo,
  IDatabaseProvider,
  PrimaryKeyInfo,
  QueryResult,
  TableInfo,
} from '../interfaces/database-provider.interface';
import { assertSafeIdentifier, qualifyTable, quoteIdentifier } from '../security/identifier-validator';

export class PostgreSQLProvider implements IDatabaseProvider {
  private pool: Pool | null = null;
  private config: DatabaseConnectionConfig | null = null;

  getDialect(): DatabaseEngine {
    return DatabaseEngine.POSTGRES;
  }

  async connect(config: DatabaseConnectionConfig): Promise<void> {
    this.config = config;
    this.pool = new Pool({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.username,
      password: typeof config.password === 'string' ? config.password : String(config.password ?? ''),
      ssl: config.ssl ? { rejectUnauthorized: false } : false,
      connectionTimeoutMillis: config.connectionTimeoutMs ?? 5000,
      max: 10,
    });
  }

  async disconnect(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }

  private ensurePool(): Pool {
    if (!this.pool) {
      throw new Error('PostgreSQLProvider is not connected');
    }
    return this.pool;
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const start = Date.now();
    try {
      const res = await this.ensurePool().query('SELECT version() AS version');
      return {
        success: true,
        engine: DatabaseEngine.POSTGRES,
        serverVersion: String(res.rows[0]?.version ?? 'PostgreSQL'),
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        engine: DatabaseEngine.POSTGRES,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Connection failed',
      };
    }
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const res = await this.ensurePool().query(sql, params);
    return {
      rows: res.rows as T[],
      rowCount: res.rowCount ?? res.rows.length,
    };
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ affectedRows: number }> {
    if (this.config?.readOnly) {
      throw new Error('Write operations are forbidden on a read-only connection');
    }
    const res = await this.ensurePool().query(sql, params);
    return { affectedRows: res.rowCount ?? 0 };
  }

  async discoverSchemas(): Promise<string[]> {
    const res = await this.query<{ schema_name: string }>(
      `SELECT schema_name FROM information_schema.schemata
       WHERE schema_name NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
       ORDER BY schema_name`,
    );
    return res.rows.map((r) => r.schema_name);
  }

  async discoverTables(schema = 'public'): Promise<TableInfo[]> {
    const safeSchema = assertSafeIdentifier(schema, 'schema');
    const res = await this.query<{ table_schema: string; table_name: string; table_type: string }>(
      `SELECT table_schema, table_name, table_type
       FROM information_schema.tables
       WHERE table_schema = $1
       ORDER BY table_name`,
      [safeSchema],
    );
    return res.rows.map((r) => ({
      schema: r.table_schema,
      name: r.table_name,
      type: r.table_type === 'VIEW' ? 'VIEW' : 'TABLE',
    }));
  }

  async discoverColumns(schema: string, table: string): Promise<ColumnInfo[]> {
    const safeSchema = assertSafeIdentifier(schema, 'schema');
    const safeTable = assertSafeIdentifier(table, 'table');
    const res = await this.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      character_maximum_length: number | null;
      column_default: string | null;
    }>(
      `SELECT column_name, data_type, is_nullable, character_maximum_length, column_default
       FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2
       ORDER BY ordinal_position`,
      [safeSchema, safeTable],
    );
    return res.rows.map((r) => ({
      name: r.column_name,
      dataType: r.data_type,
      nullable: r.is_nullable === 'YES',
      maxLength: r.character_maximum_length ?? undefined,
      defaultValue: r.column_default ?? undefined,
    }));
  }

  async discoverPrimaryKeys(schema: string, table: string): Promise<PrimaryKeyInfo[]> {
    const safeSchema = assertSafeIdentifier(schema, 'schema');
    const safeTable = assertSafeIdentifier(table, 'table');
    const res = await this.query<{
      constraint_name: string;
      column_name: string;
      ordinal_position: number;
    }>(
      `SELECT tc.constraint_name, kcu.column_name, kcu.ordinal_position
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'PRIMARY KEY'
         AND tc.table_schema = $1 AND tc.table_name = $2
       ORDER BY kcu.ordinal_position`,
      [safeSchema, safeTable],
    );
    return res.rows.map((r) => ({
      constraintName: r.constraint_name,
      columnName: r.column_name,
      ordinalPosition: Number(r.ordinal_position),
    }));
  }

  async discoverForeignKeys(schema: string, table: string): Promise<ForeignKeyInfo[]> {
    const safeSchema = assertSafeIdentifier(schema, 'schema');
    const safeTable = assertSafeIdentifier(table, 'table');
    const res = await this.query<{
      constraint_name: string;
      column_name: string;
      referenced_schema: string;
      referenced_table: string;
      referenced_column: string;
    }>(
      `SELECT tc.constraint_name, kcu.column_name,
              ccu.table_schema AS referenced_schema,
              ccu.table_name AS referenced_table,
              ccu.column_name AS referenced_column
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name
       WHERE tc.constraint_type = 'FOREIGN KEY'
         AND tc.table_schema = $1 AND tc.table_name = $2`,
      [safeSchema, safeTable],
    );
    return res.rows.map((r) => ({
      constraintName: r.constraint_name,
      columnName: r.column_name,
      referencedSchema: r.referenced_schema,
      referencedTable: r.referenced_table,
      referencedColumn: r.referenced_column,
    }));
  }

  async previewTable(
    schema: string,
    table: string,
    columns: string[],
    limit = 20,
  ): Promise<Record<string, unknown>[]> {
    const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 100);
    const selectCols =
      columns.length > 0
        ? columns.map((c) => quoteIdentifier(c, DatabaseEngine.POSTGRES)).join(', ')
        : '*';
    const target = qualifyTable(schema, table, DatabaseEngine.POSTGRES);
    const res = await this.query(`SELECT ${selectCols} FROM ${target} LIMIT $1`, [safeLimit]);
    return res.rows;
  }
}
