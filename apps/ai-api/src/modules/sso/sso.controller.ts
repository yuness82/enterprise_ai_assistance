import { BadRequestException, Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  assertSafeIdentifier,
  DatabaseConnectionConfig,
  DatabaseProviderFactory,
  qualifyTable,
} from '@enterprise-ai/database-abstractions';
import { DatabaseEngine, PrincipalType, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { CryptoService } from '../../common/crypto.service';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';

interface SystemsMappingDto {
  table: string;
  codeCol: string;
  nameCol: string;
  urlCol?: string;
}

interface MenusMappingDto {
  table: string;
  appCol?: string;
  codeCol?: string;
  titleCol: string;
  routeCol: string;
  descCol?: string;
  publicCol?: string;
}

@ApiTags('SSO Integration & Schema Sync')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/sso')
export class SsoController {
  private readonly adapterUrl = process.env.SSO_ADAPTER_URL ?? 'http://sso-adapter:3010';

  constructor(
    private readonly state: PlatformStateService,
    private readonly crypto: CryptoService,
  ) {}

  private normalizeDbConfig(raw: DatabaseConnectionConfig): DatabaseConnectionConfig {
    return {
      ...raw,
      engine: raw.engine || DatabaseEngine.POSTGRES,
      port: Number(raw.port) || 5432,
      password: typeof raw.password === 'string' ? raw.password : String(raw.password ?? ''),
      readOnly: true,
    };
  }

  @RequirePermissions('admin:sso')
  @Get('api-config')
  getApiConfig() {
    if (!this.state.ssoApiConfig) return { configured: false };
    const { clientSecret, apiKey, ...masked } = this.state.ssoApiConfig;
    return {
      configured: true,
      ...masked,
      hasClientSecret: Boolean(clientSecret),
      hasApiKey: Boolean(apiKey),
    };
  }

  @RequirePermissions('admin:sso')
  @Put('api-config')
  saveApiConfig(@Body() body: Record<string, unknown>) {
    const copy = { ...body };
    if (typeof copy.clientSecret === 'string' && copy.clientSecret.length > 0) {
      copy.clientSecretEncrypted = this.crypto.encryptSecret(copy.clientSecret);
      delete copy.clientSecret;
    }
    if (typeof copy.apiKey === 'string' && copy.apiKey.length > 0) {
      copy.apiKeyEncrypted = this.crypto.encryptSecret(copy.apiKey);
      delete copy.apiKey;
    }
    this.state.ssoApiConfig = copy;
    this.state.recordAudit({
      actorId: 'ADMIN',
      actorType: PrincipalType.LOCAL_AUTHENTICATED,
      action: 'SSO_API_CONFIG_UPDATED',
      resourceType: 'SSO',
      status: 'SUCCESS',
    });
    return { saved: true };
  }

  @RequirePermissions('admin:sso')
  @Post('api-config/test/:target')
  async testApiEndpoint(@Param('target') target: string, @Body() body: { url: string; method?: string }) {
    try {
      const resp = await fetch(`${this.adapterUrl}/test-endpoint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await resp.json();
      return { target, ...result };
    } catch {
      const direct = await fetch(body.url, { method: body.method || 'GET' });
      return { target, ok: direct.ok, status: direct.status };
    }
  }

  @RequirePermissions('admin:sso')
  @Get('db-config')
  getDbConfig() {
    if (!this.state.ssoDbConfig) return { configured: false };
    const { passwordEncrypted, password, ...safe } = this.state.ssoDbConfig as unknown as Record<string, unknown>;
    return { configured: true, ...safe, hasPassword: Boolean(passwordEncrypted || password) };
  }

  @RequirePermissions('admin:sso')
  @Put('db-config')
  saveDbConfig(@Body() body: DatabaseConnectionConfig) {
    const normalized = this.normalizeDbConfig(body);
    this.state.ssoDbConfig = {
      ...normalized,
      password: '***',
      passwordEncrypted: this.crypto.encryptSecret(normalized.password),
      readOnly: true,
    };
    return { saved: true, engine: normalized.engine, host: normalized.host, database: normalized.database };
  }

  @RequirePermissions('admin:sso')
  @Post('db-config/test')
  async testSsoDb(@Body() raw: DatabaseConnectionConfig) {
    const config = this.normalizeDbConfig(raw);
    const provider = DatabaseProviderFactory.create(config.engine);
    try {
      await provider.connect(config);
      return await provider.testConnection();
    } catch (err) {
      return {
        success: false,
        engine: config.engine,
        latencyMs: 0,
        error: err instanceof Error ? err.message : 'اتصال به دیتابیس SSO ناموفق بود',
      };
    } finally {
      await provider.disconnect().catch(() => undefined);
    }
  }

  @RequirePermissions('admin:sso')
  @Post('db-config/discover')
  async discoverSsoDb(@Body() raw: DatabaseConnectionConfig & { schema?: string }) {
    const config = this.normalizeDbConfig(raw);
    const provider = DatabaseProviderFactory.create(config.engine);
    await provider.connect(config);
    try {
      const schemas = await provider.discoverSchemas();
      const activeSchema = raw.schema && schemas.includes(raw.schema)
        ? raw.schema
        : schemas.includes('public')
          ? 'public'
          : (schemas[0] ?? 'public');
      const tables = await provider.discoverTables(activeSchema);
      return { schemas, activeSchema, tables };
    } finally {
      await provider.disconnect().catch(() => undefined);
    }
  }

  @RequirePermissions('admin:sso')
  @Post('db-config/columns')
  async inspectTableColumns(
    @Body() body: DatabaseConnectionConfig & { schema?: string; table: string },
  ) {
    if (!body.table) throw new BadRequestException('نام جدول الزامی است');
    const config = this.normalizeDbConfig(body);
    const schema = body.schema || 'public';
    const provider = DatabaseProviderFactory.create(config.engine);
    await provider.connect(config);
    try {
      const columns = await provider.discoverColumns(schema, body.table);
      const qualified = qualifyTable(assertSafeIdentifier(schema, 'schema'), assertSafeIdentifier(body.table, 'table'), config.engine as DatabaseEngine);
      const preview = await provider.query(`SELECT * FROM ${qualified} LIMIT 5`);
      return { schema, table: body.table, columns, previewRows: preview.rows };
    } finally {
      await provider.disconnect().catch(() => undefined);
    }
  }

  @RequirePermissions('admin:sso')
  @Post('db-config/preview')
  async previewSsoDb(
    @Body() body: DatabaseConnectionConfig & { schema?: string; table: string; limit?: number },
  ) {
    return this.inspectTableColumns(body);
  }

  @RequirePermissions('admin:sso')
  @Post('db-config/import')
  async importSystemsAndMenus(
    @Req() req: { principal: ResolvedPrincipal },
    @Body()
    body: {
      config: DatabaseConnectionConfig;
      schema?: string;
      defaultAppCode?: string;
      systemsMapping?: SystemsMappingDto;
      menusMapping?: MenusMappingDto;
    },
  ) {
    const config = this.normalizeDbConfig(body.config);
    const schema = assertSafeIdentifier(body.schema || 'public', 'schema');
    const orgId = req.principal?.organizationId || 'default-org';
    const provider = DatabaseProviderFactory.create(config.engine);
    await provider.connect(config);

    let importedApps = 0;
    let importedMenus = 0;
    const appIdToCode = new Map<string, string>();

    try {
      if (body.systemsMapping?.table && body.systemsMapping?.codeCol && body.systemsMapping?.nameCol) {
        const sysTable = qualifyTable(schema, assertSafeIdentifier(body.systemsMapping.table, 'table'), config.engine as DatabaseEngine);
        assertSafeIdentifier(body.systemsMapping.codeCol, 'codeCol');
        assertSafeIdentifier(body.systemsMapping.nameCol, 'nameCol');
        if (body.systemsMapping.urlCol) assertSafeIdentifier(body.systemsMapping.urlCol, 'urlCol');

        const sysRes = await provider.query<Record<string, unknown>>(`SELECT * FROM ${sysTable} LIMIT 500`);
        for (const row of sysRes.rows) {
          const rawCode = String(row[body.systemsMapping.codeCol] ?? '').trim();
          const name = String(row[body.systemsMapping.nameCol] ?? '').trim();
          const baseUrl = body.systemsMapping.urlCol
            ? String(row[body.systemsMapping.urlCol] ?? '').trim() || 'https://aanet.ir'
            : 'https://aanet.ir';
          if (!rawCode || !name) continue;
          const code = rawCode.toUpperCase();
          if (row.id !== undefined) appIdToCode.set(String(row.id), code);
          appIdToCode.set(rawCode, code);

          const existing = this.state.applications.get(code);
          this.state.applications.set(code, {
            id: existing?.id ?? uuid(),
            organizationId: existing?.organizationId ?? orgId,
            code,
            name,
            description: existing?.description ?? `ایمپورت‌شده از جدول ${body.systemsMapping.table}`,
            baseUrl,
            sourceType: 'SSO_DB',
            isActive: true,
            publicAccessEnabled: existing?.publicAccessEnabled ?? false,
            lastSyncedAt: new Date().toISOString(),
          });
          importedApps += 1;
        }
      }

      if (body.menusMapping?.table && body.menusMapping?.titleCol && body.menusMapping?.routeCol) {
        const menuTable = qualifyTable(schema, assertSafeIdentifier(body.menusMapping.table, 'table'), config.engine as DatabaseEngine);
        assertSafeIdentifier(body.menusMapping.titleCol, 'titleCol');
        assertSafeIdentifier(body.menusMapping.routeCol, 'routeCol');
        if (body.menusMapping.appCol) assertSafeIdentifier(body.menusMapping.appCol, 'appCol');
        if (body.menusMapping.codeCol) assertSafeIdentifier(body.menusMapping.codeCol, 'codeCol');

        const menuRes = await provider.query<Record<string, unknown>>(`SELECT * FROM ${menuTable} LIMIT 2000`);
        for (let idx = 0; idx < menuRes.rows.length; idx++) {
          const row = menuRes.rows[idx];
          const title = String(row[body.menusMapping.titleCol] ?? '').trim();
          const route = String(row[body.menusMapping.routeCol] ?? '').trim();
          if (!title || !route) continue;

          const rawApp = body.menusMapping.appCol ? String(row[body.menusMapping.appCol] ?? '').trim() : '';
          const appCode = (appIdToCode.get(rawApp) || rawApp || body.defaultAppCode || 'HOZOORINO').toUpperCase();
          const code = body.menusMapping.codeCol && row[body.menusMapping.codeCol]
            ? String(row[body.menusMapping.codeCol]).trim()
            : `MENU_${idx + 1}`;
          const desc = body.menusMapping.descCol
            ? String(row[body.menusMapping.descCol] ?? '').trim()
            : `مسیر «${title}» در سامانه ${appCode}`;
          const isPublic = body.menusMapping.publicCol ? Boolean(row[body.menusMapping.publicCol]) : false;
          const keywordsFa = title
            .split(/[\s،,/]+/)
            .map((w) => w.trim())
            .filter((w) => w.length >= 2);

          const menuKey = `${appCode}:${code}`;
          const existing = this.state.menus.get(menuKey);
          this.state.menus.set(menuKey, {
            id: existing?.id ?? uuid(),
            organizationId: existing?.organizationId ?? orgId,
            applicationCode: appCode,
            code,
            title,
            description: desc,
            route,
            keywordsFa: Array.from(new Set([...(existing?.keywordsFa ?? []), ...keywordsFa])),
            sortOrder: idx + 1,
            isActive: true,
            isPublic,
          });
          importedMenus += 1;
        }
      }

      const now = new Date().toISOString();
      const syncEntry = {
        id: uuid(),
        source: `${config.host}/${config.database} (${schema})`,
        status: 'SUCCESS',
        records: importedApps + importedMenus,
        syncedAt: now,
      };
      this.state.syncHistory.unshift(syncEntry);
      this.state.recordAudit({
        actorId: req.principal?.principalId || 'ADMIN',
        actorType: PrincipalType.LOCAL_AUTHENTICATED,
        action: 'SSO_DB_IMPORTED',
        resourceType: 'SSO',
        status: 'SUCCESS',
        metadata: { importedApps, importedMenus },
      });
      return { ...syncEntry, importedApps, importedMenus, schema };
    } finally {
      await provider.disconnect().catch(() => undefined);
    }
  }

  @RequirePermissions('admin:sso')
  @Get('sync/history')
  getSyncHistory() {
    return this.state.syncHistory;
  }
}
