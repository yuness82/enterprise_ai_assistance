import {
  DatabaseConnectionConfig,
  DatabaseProviderFactory,
} from '@enterprise-ai/database-abstractions';

export interface TableMappingConfig {
  schema: string;
  table: string;
  columns: Record<string, string>; // internalField -> externalColumn
}

export interface SyncMappingConfig {
  applications: TableMappingConfig;
  menus: TableMappingConfig;
}

export interface NormalizedAppRecord {
  externalId: string;
  code: string;
  name: string;
  description?: string;
  baseUrl?: string;
  isActive: boolean;
}

export interface NormalizedMenuRecord {
  externalId: string;
  applicationCode: string;
  code: string;
  title: string;
  parentExternalId?: string;
  route: string;
  isActive: boolean;
}

export interface SyncResult {
  success: boolean;
  applications: NormalizedAppRecord[];
  menus: NormalizedMenuRecord[];
  syncedAt: string;
  error?: string;
}

export function mapRecords<T>(
  rows: Record<string, unknown>[],
  columnMap: Record<string, string>,
): T[] {
  return rows.map((row) => {
    const mapped: Record<string, unknown> = {};
    for (const [internalKey, externalCol] of Object.entries(columnMap)) {
      mapped[internalKey] = row[externalCol];
    }
    return mapped as T;
  });
}

export class SsoSyncService {
  async discoverDatabase(config: DatabaseConnectionConfig) {
    const provider = DatabaseProviderFactory.create(config.engine);
    await provider.connect({ ...config, readOnly: true });
    try {
      const test = await provider.testConnection();
      if (!test.success) {
        return { test, schemas: [], tables: [] };
      }
      const schemas = await provider.discoverSchemas();
      const targetSchema = config.schema ?? schemas[0];
      const tables = targetSchema ? await provider.discoverTables(targetSchema) : [];
      return { test, schemas, tables };
    } finally {
      await provider.disconnect();
    }
  }

  async discoverTableDetails(config: DatabaseConnectionConfig, schema: string, table: string) {
    const provider = DatabaseProviderFactory.create(config.engine);
    await provider.connect({ ...config, readOnly: true });
    try {
      const [columns, primaryKeys, foreignKeys] = await Promise.all([
        provider.discoverColumns(schema, table),
        provider.discoverPrimaryKeys(schema, table),
        provider.discoverForeignKeys(schema, table),
      ]);
      return { columns, primaryKeys, foreignKeys };
    } finally {
      await provider.disconnect();
    }
  }

  async previewMapping(
    config: DatabaseConnectionConfig,
    mapping: TableMappingConfig,
    limit = 20,
  ): Promise<Record<string, unknown>[]> {
    const provider = DatabaseProviderFactory.create(config.engine);
    await provider.connect({ ...config, readOnly: true });
    try {
      const cols = Object.values(mapping.columns).filter(Boolean);
      const raw = await provider.previewTable(mapping.schema, mapping.table, cols, limit);
      return mapRecords(raw, mapping.columns);
    } finally {
      await provider.disconnect();
    }
  }

  async runSync(
    config: DatabaseConnectionConfig,
    mapping: SyncMappingConfig,
  ): Promise<SyncResult> {
    const provider = DatabaseProviderFactory.create(config.engine);
    await provider.connect({ ...config, readOnly: true });
    try {
      const appCols = Object.values(mapping.applications.columns).filter(Boolean);
      const menuCols = Object.values(mapping.menus.columns).filter(Boolean);

      const rawApps = await provider.previewTable(
        mapping.applications.schema,
        mapping.applications.table,
        appCols,
        100,
      );
      const rawMenus = await provider.previewTable(
        mapping.menus.schema,
        mapping.menus.table,
        menuCols,
        100,
      );

      const applications = mapRecords<NormalizedAppRecord>(rawApps, mapping.applications.columns).map(
        (a) => ({
          ...a,
          isActive: Boolean(a.isActive ?? true),
        }),
      );
      const menus = mapRecords<NormalizedMenuRecord>(rawMenus, mapping.menus.columns).map((m) => ({
        ...m,
        isActive: Boolean(m.isActive ?? true),
      }));

      return {
        success: true,
        applications,
        menus,
        syncedAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        success: false,
        applications: [],
        menus: [],
        syncedAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'Sync failed',
      };
    } finally {
      await provider.disconnect();
    }
  }
}
