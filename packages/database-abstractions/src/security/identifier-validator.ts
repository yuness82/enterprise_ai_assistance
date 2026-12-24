import { DatabaseEngine } from '@enterprise-ai/shared-types';

const SAFE_IDENTIFIER_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;

/**
 * Validates that a SQL identifier (schema, table, column) contains only safe
 * alphanumeric/underscore characters to prevent SQL injection during discovery
 * and configurable table mapping.
 */
export function assertSafeIdentifier(identifier: string, label = 'identifier'): string {
  if (!identifier || !SAFE_IDENTIFIER_REGEX.test(identifier)) {
    throw new Error(
      `Unsafe SQL ${label}: "${identifier}". Only [a-zA-Z_][a-zA-Z0-9_]{0,63} is permitted.`,
    );
  }
  return identifier;
}

export function quoteIdentifier(identifier: string, engine: DatabaseEngine): string {
  const safe = assertSafeIdentifier(identifier);
  switch (engine) {
    case DatabaseEngine.POSTGRES:
    case DatabaseEngine.ORACLE:
      return `"${safe}"`;
    case DatabaseEngine.MSSQL:
      return `[${safe}]`;
    case DatabaseEngine.MYSQL:
      return `\`${safe}\``;
  }
}

export function qualifyTable(
  schema: string | undefined,
  table: string,
  engine: DatabaseEngine,
): string {
  const quotedTable = quoteIdentifier(table, engine);
  if (!schema) {
    return quotedTable;
  }
  return `${quoteIdentifier(schema, engine)}.${quotedTable}`;
}
