import { Body, Controller, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DatabaseConnectionConfig } from '@enterprise-ai/database-abstractions';
import { PrincipalType } from '@enterprise-ai/shared-types';
import { CryptoService } from '../../common/crypto.service';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';

@ApiTags('SSO Integration & Schema Sync')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/sso')
export class SsoController {
  private readonly adapterUrl = process.env.SSO_ADAPTER_URL ?? 'http://sso-adapter:3010';
  private readonly syncUrl = process.env.SSO_SYNC_URL ?? 'http://sso-config-sync:3011';

  constructor(
    private readonly state: PlatformStateService,
    private readonly crypto: CryptoService,
  ) {}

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
    const resp = await fetch(`${this.adapterUrl}/test-endpoint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await resp.json();
    return { target, ...result };
  }

  @RequirePermissions('admin:sso')
  @Put('db-config')
  saveDbConfig(@Body() body: DatabaseConnectionConfig) {
    this.state.ssoDbConfig = {
      ...body,
      password: '***',
      passwordEncrypted: this.crypto.encryptSecret(body.password),
      readOnly: true,
    };
    return { saved: true, engine: body.engine, host: body.host };
  }

  @RequirePermissions('admin:sso')
  @Post('db-config/discover')
  async discoverSsoDb(@Body() config: DatabaseConnectionConfig) {
    const resp = await fetch(`${this.syncUrl}/discover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...config, readOnly: true }),
    });
    return resp.json();
  }

  @RequirePermissions('admin:sso')
  @Post('db-config/preview')
  async previewSsoDb(@Body() body: unknown) {
    const resp = await fetch(`${this.syncUrl}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return resp.json();
  }

  @RequirePermissions('admin:sso')
  @Get('sync/history')
  getSyncHistory() {
    return this.state.syncHistory;
  }
}
