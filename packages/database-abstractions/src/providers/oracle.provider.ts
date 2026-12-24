import oracledb from 'oracledb';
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

export class OracleProvider implements IDatabaseProvider {
  private pool: oracledb.Pool | null = null;
  private config: DatabaseConnectionConfig | null = null;

  getDialect(): DatabaseEngine {
    return DatabaseEngine.ORACLE;
  }

  async connect(config: DatabaseConnectionConfig): Promise<void> {
    this.config = config;
    const connectString = config.serviceName
      ? `${config.host}:${config.port}/${config.serviceName}`
      : `${config.host}:${config.port}/${config.database}`;
    this.pool = await oracledb.createPool({
      user: config.username,
      password: config.password,
      connectString,
      poolMin: 1,
      poolMax: 10,
    });
  }

  async disconnect(): Promise<void> {
    if (this.pool) {
      await this.pool.close(0);
      this.pool = null;
    }
  }

  private ensurePool(): oracledb.Pool {
    if (!this.pool) {
      throw new Error('OracleProvider is not connected');
    }
    return this.pool;
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const start = Date.now();
    let conn: oracledb.Connection | undefined;
    try {
      conn = await this.ensurePool().getConnection();
      const res = await conn.execute<{ BANNER: string }>(
        'SELECT BANNER FROM V$VERSION WHERE ROWNUM = 1',
        [],
        { outFormat: oracledb.OUT_FORMAT_OBJECT },
      );
      return {
        success: true,
        engine: DatabaseEngine.ORACLE,
        serverVersion: String(res.rows?.[0]?.BANNER ?? 'Oracle Database'),
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        engine: DatabaseEngine.ORACLE,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Connection failed',
      };
    } finally {
      if (conn) await conn.close();
    }
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    let conn: oracledb.Connection | undefined;
    try {
      conn = await this.ensurePool().getConnection();
      const normalizedSql = sql.replace(/\$(\d+)/g, (_, num) => `:${num}`);
      const res = await conn.execute<T>(normalizedSql, params as oracledb.BindParameters, {
        outFormat: oracledb.OUT_FORMAT_OBJECT,
      });
      const rows = res.rows ?? [];
      return { rows, rowCount: rows.length };
    } finally {
      if (conn) await conn.close();
    }
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ affectedRows: number }> {
    if (this.config?.readOnly) {
      throw new Error('Write operations are forbidden on a read-only connection');
    }
    let conn: oracledb.Connection | undefined;
    try {
      conn = await this.ensurePool().getConnection();
      const normalizedSql = sql.replace(/\$(\d+)/g, (_, num) => `:${num}`);
      const res = await conn.execute(normalizedSql, params as oracledb.BindParameters, {
        autoCommit: true,
      });
      return { affectedRows: res.rowsAffected ?? 0 };
    } finally {
      if (conn) await conn.close();
    }
  }

  async discoverSchemas(): Promise<string[]> {
    const res = await this.query<{ USERNAME: string }>(
      `SELECT USERNAME FROM ALL_USERS WHERE ORACLE_MAINTAINED = 'N' ORDER BY USERNAME`,
    );
    return res.rows.map((r) => r.USERNAME);
  }

  async discoverTables(schema?: string): Promise<TableInfo[]> {
    const owner = assertSafeIdentifier(
      (schema ?? this.config?.schema ?? this.config?.username ?? 'SYSTEM').toUpperCase(),
      'schema',
    );
    const res = await this.query<{ OWNER: string; TABLE_NAME: string }>(
      `SELECT OWNER, TABLE_NAME FROM ALL_TABLES WHERE OWNER = $1 ORDER BY TABLE_NAME`,
      [owner],
    );
    return res.rows.map((r) => ({
      schema: r.OWNER,
      name: r.TABLE_NAME,
      type: 'TABLE',
    }));
  }

  async discoverColumns(schema: string, table: string): Promise<ColumnInfo[]> {
    const owner = assertSafeIdentifier(schema.toUpperCase(), 'schema');
    const safeTable = assertSafeIdentifier(table.toUpperCase(), 'table');
    const res = await this.query<{
      COLUMN_NAME: string;
      DATA_TYPE: string;
      NULLABLE: string;
      DATA_LENGTH: number;
    }>(
      `SELECT COLUMN_NAME, DATA_TYPE, NULLABLE, DATA_LENGTH
       FROM ALL_TAB_COLUMNS
       WHERE OWNER = $1 AND TABLE_NAME = $2
       ORDER BY COLUMN_ID`,
      [owner, safeTable],
    );
    return res.rows.map((r) => ({
      name: r.COLUMN_NAME,
      dataType: r.DATA_TYPE,
      nullable: r.NULLABLE === 'Y',
      maxLength: r.DATA_LENGTH,
    }));
  }

  async discoverPrimaryKeys(schema: string, table: string): Promise<PrimaryKeyInfo[]> {
    const owner = assertSafeIdentifier(schema.toUpperCase(), 'schema');
    const safeTable = assertSafeIdentifier(table.toUpperCase(), 'table');
    const res = await this.query<{
      CONSTRAINT_NAME: string;
      COLUMN_NAME: string;
      POSITION: number;
    }>(
      `SELECT ac.CONSTRAINT_NAME, acc.COLUMN_NAME, acc.POSITION
       FROM ALL_CONSTRAINTS ac
       JOIN ALL_CONS_COLUMNS acc
         ON ac.OWNER = acc.OWNER AND ac.CONSTRAINT_NAME = acc.CONSTRAINT_NAME
       WHERE ac.CONSTRAINT_TYPE = 'P' AND ac.OWNER = $1 AND ac.TABLE_NAME = $2
       ORDER BY acc.POSITION`,
      [owner, safeTable],
    );
    return res.rows.map((r) => ({
      constraintName: r.CONSTRAINT_NAME,
      columnName: r.COLUMN_NAME,
      ordinalPosition: Number(r.POSITION),
    }));
  }

  async discoverForeignKeys(schema: string, table: string): Promise<ForeignKeyInfo[]> {
    const owner = assertSafeIdentifier(schema.toUpperCase(), 'schema');
    const safeTable = assertSafeIdentifier(table.toUpperCase(), 'table');
    const res = await this.query<{
      CONSTRAINT_NAME: string;
      COLUMN_NAME: string;
      REFERENCED_SCHEMA: string;
      REFERENCED_TABLE: string;
      REFERENCED_COLUMN: string;
    }>(
      `SELECT ac.CONSTRAINT_NAME, acc.COLUMN_NAME,
              r.OWNER AS REFERENCED_SCHEMA, r.TABLE_NAME AS REFERENCED_TABLE, rcc.COLUMN_NAME AS REFERENCED_COLUMN
       FROM ALL_CONSTRAINTS ac
       JOIN ALL_CONS_COLUMNS acc ON ac.OWNER = acc.OWNER AND ac.CONSTRAINT_NAME = acc.CONSTRAINT_NAME
       JOIN ALL_CONSTRAINTS r ON ac.R_OWNER = r.OWNER AND ac.R_CONSTRAINT_NAME = r.CONSTRAINT_NAME
       JOIN ALL_CONS_COLUMNS rcc ON r.OWNER = rcc.OWNER AND r.CONSTRAINT_NAME = rcc.CONSTRAINT_NAME AND acc.POSITION = rcc.POSITION
       WHERE ac.CONSTRAINT_TYPE = 'R' AND ac.OWNER = $1 AND ac.TABLE_NAME = $2`,
      [owner, safeTable],
    );
    return res.rows.map((r) => ({
      constraintName: r.CONSTRAINT_NAME,
      columnName: r.COLUMN_NAME,
      referencedSchema: r.REFERENCED_SCHEMA,
      referencedTable: r.REFERENCED_TABLE,
      referencedColumn: r.REFERENCED_COLUMN,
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
        ? columns.map((c) => quoteIdentifier(c, DatabaseEngine.ORACLE)).join(', ')
        : '*';
    const target = qualifyTable(schema, table, DatabaseEngine.ORACLE);
    const res = await this.query(
      `SELECT ${selectCols} FROM ${target} FETCH NEXT $1 ROWS ONLY`,
      [safeLimit],
    );
    return res.rows;
  }
}
