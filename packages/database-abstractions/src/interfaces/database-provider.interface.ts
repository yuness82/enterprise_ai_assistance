import { DatabaseEngine } from '@enterprise-ai/shared-types';

export interface DatabaseConnectionConfig {
  engine: DatabaseEngine;
  host: string;
  port: number;
  database: string;
  schema?: string;
  serviceName?: string;
  username: string;
  password: string;
  ssl?: boolean;
  connectionTimeoutMs?: number;
  readOnly?: boolean;
}

export interface ConnectionTestResult {
  success: boolean;
  engine: DatabaseEngine;
  serverVersion?: string;
  latencyMs: number;
  error?: string;
}

export interface TableInfo {
  schema: string;
  name: string;
  type: 'TABLE' | 'VIEW';
}

export interface ColumnInfo {
  name: string;
  dataType: string;
  nullable: boolean;
  maxLength?: number;
  defaultValue?: string;
}

export interface PrimaryKeyInfo {
  constraintName: string;
  columnName: string;
  ordinalPosition: number;
}

export interface ForeignKeyInfo {
  constraintName: string;
  columnName: string;
  referencedSchema: string;
  referencedTable: string;
  referencedColumn: string;
}

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface IDatabaseProvider {
  getDialect(): DatabaseEngine;
  connect(config: DatabaseConnectionConfig): Promise<void>;
  disconnect(): Promise<void>;
  testConnection(): Promise<ConnectionTestResult>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  execute(sql: string, params?: unknown[]): Promise<{ affectedRows: number }>;
  discoverSchemas(): Promise<string[]>;
  discoverTables(schema?: string): Promise<TableInfo[]>;
  discoverColumns(schema: string, table: string): Promise<ColumnInfo[]>;
  discoverPrimaryKeys(schema: string, table: string): Promise<PrimaryKeyInfo[]>;
  discoverForeignKeys(schema: string, table: string): Promise<ForeignKeyInfo[]>;
  previewTable(
    schema: string,
    table: string,
    columns: string[],
    limit?: number,
  ): Promise<Record<string, unknown>[]>;
}
