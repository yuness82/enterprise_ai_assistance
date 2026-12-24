import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseEngine } from '@enterprise-ai/shared-types';
import {
  assertSafeIdentifier,
  quoteIdentifier,
  qualifyTable,
  DatabaseProviderFactory,
  MigrationEngine,
  IDatabaseProvider,
} from '../src';

describe('Database Abstractions & Security', () => {
  it('validates safe SQL identifiers and rejects SQL injection attempts', () => {
    assert.equal(assertSafeIdentifier('sso_applications'), 'sso_applications');
    assert.throws(() => assertSafeIdentifier('users; DROP TABLE users;--'));
    assert.throws(() => assertSafeIdentifier('123_invalid'));
    assert.throws(() => assertSafeIdentifier('table name'));
  });

  it('quotes identifiers properly per database engine', () => {
    assert.equal(quoteIdentifier('menus', DatabaseEngine.POSTGRES), '"menus"');
    assert.equal(quoteIdentifier('menus', DatabaseEngine.MSSQL), '[menus]');
    assert.equal(quoteIdentifier('menus', DatabaseEngine.MYSQL), '`menus`');
    assert.equal(quoteIdentifier('menus', DatabaseEngine.ORACLE), '"menus"');
    assert.equal(qualifyTable('dbo', 'apps', DatabaseEngine.MSSQL), '[dbo].[apps]');
  });

  it('creates all 4 database providers from factory', () => {
    assert.equal(DatabaseProviderFactory.create(DatabaseEngine.POSTGRES).getDialect(), DatabaseEngine.POSTGRES);
    assert.equal(DatabaseProviderFactory.create(DatabaseEngine.MSSQL).getDialect(), DatabaseEngine.MSSQL);
    assert.equal(DatabaseProviderFactory.create(DatabaseEngine.ORACLE).getDialect(), DatabaseEngine.ORACLE);
    assert.equal(DatabaseProviderFactory.create(DatabaseEngine.MYSQL).getDialect(), DatabaseEngine.MYSQL);
  });

  it('generates non-destructive migration plan and supports dry-run', async () => {
    const executedSql: string[] = [];
    const mockProvider: IDatabaseProvider = {
      getDialect: () => DatabaseEngine.POSTGRES,
      connect: async () => {},
      disconnect: async () => {},
      testConnection: async () => ({ success: true, engine: DatabaseEngine.POSTGRES, latencyMs: 1 }),
      query: async () => ({ rows: [], rowCount: 0 }),
      execute: async (sql: string) => {
        executedSql.push(sql);
        return { affectedRows: 0 };
      },
      discoverSchemas: async () => ['public'],
      discoverTables: async () => [{ schema: 'public', name: 'users', type: 'TABLE' }],
      discoverColumns: async () => [],
      discoverPrimaryKeys: async () => [],
      discoverForeignKeys: async () => [],
      previewTable: async () => [],
    };

    const engine = new MigrationEngine(mockProvider);
    const dryReport = await engine.applyMigrations('public', true);
    assert.equal(dryReport.dryRun, true);
    assert.equal(dryReport.appliedCount, 0);
    assert.equal(executedSql.length, 0);
    const usersStep = dryReport.plan.find((p) => p.name === 'create_users');
    assert.equal(usersStep?.action, 'SKIP_EXISTING');

    const realReport = await engine.applyMigrations('public', false);
    assert.equal(realReport.dryRun, false);
    assert.equal(realReport.appliedCount, 20);
    assert.equal(executedSql.length, 20);
  });
});
