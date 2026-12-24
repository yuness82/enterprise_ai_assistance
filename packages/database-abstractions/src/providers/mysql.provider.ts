import mysql from 'mysql2/promise';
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

export class MySQLProvider implements IDatabaseProvider {
  private pool: mysql.Pool | null = null;
  private config: DatabaseConnectionConfig | null = null;

  getDialect(): DatabaseEngine {
    return DatabaseEngine.MYSQL;
  }

  async connect(config: DatabaseConnectionConfig): Promise<void> {
    this.config = config;
    this.pool = mysql.createPool({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.username,
      password: config.password,
      ssl: config.ssl ? { rejectUnauthorized: false } : undefined,
      connectTimeout: config.connectionTimeoutMs ?? 5000,
      connectionLimit: 10,
    });
  }

  async disconnect(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }

  private ensurePool(): mysql.Pool {
    if (!this.pool) {
      throw new Error('MySQLProvider is not connected');
    }
    return this.pool;
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const start = Date.now();
    try {
      const [rows] = await this.ensurePool().query('SELECT VERSION() AS version');
      const list = rows as Array<{ version: string }>;
      return {
        success: true,
        engine: DatabaseEngine.MYSQL,
        serverVersion: String(list[0]?.version ?? 'MySQL'),
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        engine: DatabaseEngine.MYSQL,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Connection failed',
      };
    }
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const normalizedSql = sql.replace(/\$\d+/g, '?');
    const [rows] = await this.ensurePool().execute(normalizedSql, params as any[]);
    const list = Array.isArray(rows) ? (rows as T[]) : [];
    return { rows: list, rowCount: list.length };
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ affectedRows: number }> {
    if (this.config?.readOnly) {
      throw new Error('Write operations are forbidden on a read-only connection');
    }
    const normalizedSql = sql.replace(/\$\d+/g, '?');
    const [result] = await this.ensurePool().execute<mysql.ResultSetHeader>(normalizedSql, params as any[]);
    return { affectedRows: result.affectedRows ?? 0 };
  }

  async discoverSchemas(): Promise<string[]> {
    const res = await this.query<{ SCHEMA_NAME: string }>(
      `SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA
       WHERE SCHEMA_NAME NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')
       ORDER BY SCHEMA_NAME`,
    );
    return res.rows.map((r) => r.SCHEMA_NAME);
  }

  async discoverTables(schema?: string): Promise<TableInfo[]> {
    const safeSchema = assertSafeIdentifier(schema ?? this.config?.database ?? '', 'schema');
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
      `SELECT CONSTRAINT_NAME, COLUMN_NAME, ORDINAL_POSITION
       FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = $1 AND TABLE_NAME = $2 AND CONSTRAINT_NAME = 'PRIMARY'
       ORDER BY ORDINAL_POSITION`,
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
      CONSTRAINT_NAME: string;
      COLUMN_NAME: string;
      REFERENCED_TABLE_SCHEMA: string;
      REFERENCED_TABLE_NAME: string;
      REFERENCED_COLUMN_NAME: string;
    }>(
      `SELECT CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_TABLE_SCHEMA, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
       FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = $1 AND TABLE_NAME = $2 AND REFERENCED_TABLE_NAME IS NOT NULL`,
      [safeSchema, safeTable],
    );
    return res.rows.map((r) => ({
      constraintName: r.CONSTRAINT_NAME,
      columnName: r.COLUMN_NAME,
      referencedSchema: r.REFERENCED_TABLE_SCHEMA,
      referencedTable: r.REFERENCED_TABLE_NAME,
      referencedColumn: r.REFERENCED_COLUMN_NAME,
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
        ? columns.map((c) => quoteIdentifier(c, DatabaseEngine.MYSQL)).join(', ')
        : '*';
    const target = qualifyTable(schema, table, DatabaseEngine.MYSQL);
    const res = await this.query(`SELECT ${selectCols} FROM ${target} LIMIT ${safeLimit}`);
    return res.rows;
  }
}
