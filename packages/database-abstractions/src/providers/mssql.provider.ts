import sql from 'mssql';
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

export class SQLServerProvider implements IDatabaseProvider {
  private pool: sql.ConnectionPool | null = null;
  private config: DatabaseConnectionConfig | null = null;

  getDialect(): DatabaseEngine {
    return DatabaseEngine.MSSQL;
  }

  async connect(config: DatabaseConnectionConfig): Promise<void> {
    this.config = config;
    this.pool = await new sql.ConnectionPool({
      server: config.host,
      port: config.port,
      database: config.database,
      user: config.username,
      password: config.password,
      connectionTimeout: config.connectionTimeoutMs ?? 5000,
      options: {
        encrypt: Boolean(config.ssl),
        trustServerCertificate: true,
      },
    }).connect();
  }

  async disconnect(): Promise<void> {
    if (this.pool) {
      await this.pool.close();
      this.pool = null;
    }
  }

  private ensurePool(): sql.ConnectionPool {
    if (!this.pool) {
      throw new Error('SQLServerProvider is not connected');
    }
    return this.pool;
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const start = Date.now();
    try {
      const res = await this.ensurePool().request().query('SELECT @@VERSION AS version');
      return {
        success: true,
        engine: DatabaseEngine.MSSQL,
        serverVersion: String(res.recordset[0]?.version ?? 'SQL Server').split('\n')[0],
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        engine: DatabaseEngine.MSSQL,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Connection failed',
      };
    }
  }

  async query<T = Record<string, unknown>>(queryText: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const request = this.ensurePool().request();
    params.forEach((p, idx) => request.input(`p${idx}`, p));
    const normalizedSql = queryText.replace(/\$(\d+)/g, (_, num) => `@p${Number(num) - 1}`);
    const res = await request.query(normalizedSql);
    return {
      rows: (res.recordset ?? []) as T[],
      rowCount: res.recordset?.length ?? 0,
    };
  }

  async execute(queryText: string, params: unknown[] = []): Promise<{ affectedRows: number }> {
    if (this.config?.readOnly) {
      throw new Error('Write operations are forbidden on a read-only connection');
    }
    const request = this.ensurePool().request();
    params.forEach((p, idx) => request.input(`p${idx}`, p));
    const normalizedSql = queryText.replace(/\$(\d+)/g, (_, num) => `@p${Number(num) - 1}`);
    const res = await request.query(normalizedSql);
    return { affectedRows: res.rowsAffected.reduce((a, b) => a + b, 0) };
  }

  async discoverSchemas(): Promise<string[]> {
    const res = await this.query<{ name: string }>(
      `SELECT name FROM sys.schemas
       WHERE name NOT IN ('sys', 'INFORMATION_SCHEMA', 'guest')
       ORDER BY name`,
    );
    return res.rows.map((r) => r.name);
  }

  async discoverTables(schema = 'dbo'): Promise<TableInfo[]> {
    const safeSchema = assertSafeIdentifier(schema, 'schema');
    const res = await this.query<{ TABLE_SCHEMA: string; TABLE_NAME: string; TABLE_TYPE: string }>(
      `SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE
       FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = $1
       ORDER BY TABLE_NAME`,
      [safeSchema],
    );
    return res.rows.map((r) => ({
      schema: r.TABLE_SCHEMA,
      name: r.TABLE_NAME,
      type: r.TABLE_TYPE === 'VIEW' ? 'VIEW' : 'TABLE',
    }));
  }

  async discoverColumns(schema: string, table: string): Promise<ColumnInfo[]> {
    const safeSchema = assertSafeIdentifier(schema, 'schema');
    const safeTable = assertSafeIdentifier(table, 'table');
    const res = await this.query<{
      COLUMN_NAME: string;
      DATA_TYPE: string;
      IS_NULLABLE: string;
      CHARACTER_MAXIMUM_LENGTH: number | null;
      COLUMN_DEFAULT: string | null;
    }>(
      `SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH, COLUMN_DEFAULT
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = $1 AND TABLE_NAME = $2
       ORDER BY ORDINAL_POSITION`,
      [safeSchema, safeTable],
    );
    return res.rows.map((r) => ({
      name: r.COLUMN_NAME,
      dataType: r.DATA_TYPE,
      nullable: r.IS_NULLABLE === 'YES',
      maxLength: r.CHARACTER_MAXIMUM_LENGTH ?? undefined,
      defaultValue: r.COLUMN_DEFAULT ?? undefined,
    }));
  }

  async discoverPrimaryKeys(schema: string, table: string): Promise<PrimaryKeyInfo[]> {
    const safeSchema = assertSafeIdentifier(schema, 'schema');
    const safeTable = assertSafeIdentifier(table, 'table');
    const res = await this.query<{
      CONSTRAINT_NAME: string;
      COLUMN_NAME: string;
      ORDINAL_POSITION: number;
    }>(
      `SELECT tc.CONSTRAINT_NAME, kcu.COLUMN_NAME, kcu.ORDINAL_POSITION
       FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
       JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
         ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
        AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
       WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
         AND tc.TABLE_SCHEMA = $1 AND tc.TABLE_NAME = $2
       ORDER BY kcu.ORDINAL_POSITION`,
      [safeSchema, safeTable],
    );
    return res.rows.map((r) => ({
      constraintName: r.CONSTRAINT_NAME,
      columnName: r.COLUMN_NAME,
      ordinalPosition: Number(r.ORDINAL_POSITION),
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
      `SELECT fk.name AS constraint_name,
              cp.name AS column_name,
              OBJECT_SCHEMA_NAME(fk.referenced_object_id) AS referenced_schema,
              OBJECT_NAME(fk.referenced_object_id) AS referenced_table,
              cr.name AS referenced_column
       FROM sys.foreign_keys fk
       JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
       JOIN sys.columns cp ON fkc.parent_object_id = cp.object_id AND fkc.parent_column_id = cp.column_id
       JOIN sys.columns cr ON fkc.referenced_object_id = cr.object_id AND fkc.referenced_column_id = cr.column_id
       WHERE OBJECT_SCHEMA_NAME(fk.parent_object_id) = $1
         AND OBJECT_NAME(fk.parent_object_id) = $2`,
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
        ? columns.map((c) => quoteIdentifier(c, DatabaseEngine.MSSQL)).join(', ')
        : '*';
    const target = qualifyTable(schema, table, DatabaseEngine.MSSQL);
    const res = await this.query(`SELECT TOP (${safeLimit}) ${selectCols} FROM ${target}`);
    return res.rows;
  }
}
