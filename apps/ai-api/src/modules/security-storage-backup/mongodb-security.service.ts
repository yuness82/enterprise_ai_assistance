import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { MongoClient } from 'mongodb';
import { PrincipalType, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { CryptoService } from '../../common/crypto.service';
import { PlatformStateService } from '../../common/platform-state.service';

export interface MongoConnectionProfile {
  host: string;
  port: number;
  database: string;
  authMechanism: 'SCRAM-SHA-256' | 'SCRAM-SHA-1' | 'MONGODB-X509';
  username: string;
  passwordEncrypted?: string;
  authDatabase: string;
  tlsEnabled: boolean;
  caCertPath?: string;
  clientCertPath?: string;
  timeoutMs: number;
  maxPoolSize: number;
  retryWrites: boolean;
  lastConnectedAt?: string;
  lastStatus: 'CONNECTED' | 'DISCONNECTED' | 'UNCONFIGURED';
}

export interface NetworkAccessRule {
  id: string;
  cidr: string;
  action: 'ALLOW' | 'DENY';
  description: string;
  createdAt: string;
}

export interface MongoRoleAccount {
  id: string;
  username: string;
  roleType: 'APP_SERVICE' | 'READ_ONLY' | 'BACKUP_SERVICE' | 'ADMIN';
  database: string;
  isActive: boolean;
  passwordEncrypted: string;
  lastRotatedAt: string;
}

function ipToInt(ip: string): number | null {
  const clean = ip.replace(/^::ffff:/, '').trim();
  const parts = clean.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

function matchCidr(ip: string, cidr: string): boolean {
  const [netStr, prefixStr] = cidr.split('/');
  const ipNum = ipToInt(ip);
  const netNum = ipToInt(netStr);
  if (ipNum === null || netNum === null) return false;
  const prefix = prefixStr !== undefined ? Number(prefixStr) : 32;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (ipNum & mask) === (netNum & mask);
}

@Injectable()
export class MongoDBSecurityService {
  private profile: MongoConnectionProfile = {
    host: process.env.MONGODB_HOST ?? 'mongodb',
    port: Number(process.env.MONGODB_PORT ?? 27017),
    database: process.env.MONGODB_DB ?? 'ai_conversations',
    authMechanism: 'SCRAM-SHA-256',
    username: process.env.MONGODB_USER ?? 'ai_mongo_app',
    authDatabase: 'admin',
    tlsEnabled: process.env.MONGODB_TLS === 'true',
    timeoutMs: 5000,
    maxPoolSize: 20,
    retryWrites: true,
    lastStatus: process.env.MONGODB_URI ? 'CONNECTED' : 'UNCONFIGURED',
  };

  private networkRules: NetworkAccessRule[] = [
    {
      id: 'rule-docker-internal',
      cidr: '172.16.0.0/12',
      action: 'ALLOW',
      description: 'شبکه داخلی Docker Compose (ai_internal)',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'rule-localhost',
      cidr: '127.0.0.1/32',
      action: 'ALLOW',
      description: 'دسترسی محلی سرویس‌های هسته',
      createdAt: new Date().toISOString(),
    },
  ];

  private accounts: MongoRoleAccount[] = [];
  private connectionEvents: Array<{
    id: string;
    sourceIp: string;
    service: string;
    allowed: boolean;
    reason: string;
    timestamp: string;
  }> = [];
  private rateLimitPerMin = 120;

  constructor(
    private readonly crypto: CryptoService,
    private readonly state: PlatformStateService,
  ) {
    this.accounts.push({
      id: 'acc-app',
      username: 'ai_mongo_app',
      roleType: 'APP_SERVICE',
      database: this.profile.database,
      isActive: true,
      passwordEncrypted: this.crypto.encryptSecret(process.env.MONGODB_PASSWORD ?? 'init-app-secret'),
      lastRotatedAt: new Date().toISOString(),
    });
    this.accounts.push({
      id: 'acc-backup',
      username: 'ai_mongo_backup',
      roleType: 'BACKUP_SERVICE',
      database: this.profile.database,
      isActive: true,
      passwordEncrypted: this.crypto.encryptSecret('init-backup-secret'),
      lastRotatedAt: new Date().toISOString(),
    });
  }

  getMaskedConfig() {
    const { passwordEncrypted, ...safe } = this.profile;
    return {
      ...safe,
      hasPassword: Boolean(passwordEncrypted),
      rateLimitPerMin: this.rateLimitPerMin,
    };
  }

  updateConfig(
    dto: Partial<MongoConnectionProfile> & { password?: string; rateLimitPerMin?: number },
    actor: ResolvedPrincipal,
  ) {
    if (dto.password) {
      this.profile.passwordEncrypted = this.crypto.encryptSecret(dto.password);
    }
    if (dto.rateLimitPerMin !== undefined) {
      this.rateLimitPerMin = Math.max(10, Number(dto.rateLimitPerMin));
    }
    const { password: _p, rateLimitPerMin: _r, ...fields } = dto;
    Object.assign(this.profile, fields);

    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'MONGODB_SECURITY_CONFIG_UPDATED',
      resourceType: 'MONGODB_SECURITY',
      status: 'SUCCESS',
      metadata: {
        host: this.profile.host,
        port: this.profile.port,
        tlsEnabled: this.profile.tlsEnabled,
        authMechanism: this.profile.authMechanism,
      },
    });
    return this.getMaskedConfig();
  }

  async testConnection(): Promise<{ success: boolean; latencyMs: number; message: string }> {
    const start = Date.now();
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      return {
        success: false,
        latencyMs: Date.now() - start,
        message: 'متغیر MONGODB_URI در این محیط تنظیم نشده است (اتصال واقعی MongoDB برقرار نشد).',
      };
    }
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: this.profile.timeoutMs,
      maxPoolSize: 2,
    });
    try {
      await client.connect();
      await client.db(this.profile.database).command({ ping: 1 });
      this.profile.lastConnectedAt = new Date().toISOString();
      this.profile.lastStatus = 'CONNECTED';
      return { success: true, latencyMs: Date.now() - start, message: 'اتصال امن به MongoDB برقرار است.' };
    } catch (err) {
      this.profile.lastStatus = 'DISCONNECTED';
      return {
        success: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'خطا در اتصال به MongoDB',
      };
    } finally {
      await client.close().catch(() => undefined);
    }
  }

  evaluateNetworkAccess(sourceIp: string, service = 'external'): { allowed: boolean; reason: string } {
    const cleanIp = sourceIp.replace(/^::ffff:/, '').trim();
    const denyRule = this.networkRules.find((r) => r.action === 'DENY' && matchCidr(cleanIp, r.cidr));
    if (denyRule) {
      this.recordConnectionAttempt(cleanIp, service, false, `Blocked by DENY rule ${denyRule.cidr}`);
      return { allowed: false, reason: `IP ${cleanIp} در فهرست مسدود (${denyRule.cidr}) قرار دارد.` };
    }
    const allowRule = this.networkRules.find((r) => r.action === 'ALLOW' && matchCidr(cleanIp, r.cidr));
    if (!allowRule) {
      this.recordConnectionAttempt(cleanIp, service, false, 'Not in any ALLOW CIDR');
      return { allowed: false, reason: `IP ${cleanIp} در فهرست شبکه‌های مجاز نیست.` };
    }
    this.recordConnectionAttempt(cleanIp, service, true, `Allowed by ${allowRule.cidr}`);
    return { allowed: true, reason: `مجاز (${allowRule.cidr})` };
  }

  assertNetworkAccess(sourceIp: string, service = 'external') {
    const res = this.evaluateNetworkAccess(sourceIp, service);
    if (!res.allowed) {
      throw new ForbiddenException(res.reason);
    }
  }

  private recordConnectionAttempt(sourceIp: string, service: string, allowed: boolean, reason: string) {
    this.connectionEvents.unshift({
      id: uuid(),
      sourceIp,
      service,
      allowed,
      reason,
      timestamp: new Date().toISOString(),
    });
    if (this.connectionEvents.length > 500) this.connectionEvents.length = 500;
    if (!allowed) {
      this.state.recordAudit({
        actorId: sourceIp,
        actorType: PrincipalType.SYSTEM_SERVICE,
        action: 'MONGODB_UNAUTHORIZED_NETWORK_ATTEMPT',
        resourceType: 'MONGODB_NETWORK',
        status: 'DENIED',
        metadata: { sourceIp, service, reason },
      });
    }
  }

  listNetworkRules() {
    return this.networkRules;
  }

  addNetworkRule(
    dto: { cidr: string; action: 'ALLOW' | 'DENY'; description: string },
    actor: ResolvedPrincipal,
  ) {
    if (!dto.cidr || !ipToInt(dto.cidr.split('/')[0])) {
      throw new BadRequestException('فرمت IP یا CIDR نامعتبر است');
    }
    const rule: NetworkAccessRule = {
      id: uuid(),
      cidr: dto.cidr.trim(),
      action: dto.action,
      description: dto.description || '',
      createdAt: new Date().toISOString(),
    };
    this.networkRules.push(rule);
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'MONGODB_IP_ALLOWLIST_CHANGED',
      resourceType: 'MONGODB_NETWORK',
      resourceId: rule.id,
      status: 'SUCCESS',
      metadata: { cidr: rule.cidr, action: rule.action },
    });
    return rule;
  }

  deleteNetworkRule(id: string, actor: ResolvedPrincipal) {
    const idx = this.networkRules.findIndex((r) => r.id === id);
    if (idx === -1) return { deleted: false };
    const [removed] = this.networkRules.splice(idx, 1);
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'MONGODB_IP_ALLOWLIST_CHANGED',
      resourceType: 'MONGODB_NETWORK',
      resourceId: id,
      status: 'SUCCESS',
      metadata: { removedCidr: removed.cidr },
    });
    return { deleted: true };
  }

  listAccounts() {
    return this.accounts.map(({ passwordEncrypted: _p, ...safe }) => safe);
  }

  createOrRotateAccount(
    dto: {
      username: string;
      roleType: MongoRoleAccount['roleType'];
      database: string;
      password: string;
    },
    actor: ResolvedPrincipal,
  ) {
    if (!dto.password || dto.password.length < 10) {
      throw new BadRequestException('رمز عبور حساب MongoDB باید حداقل ۱۰ کاراکتر باشد');
    }
    if (dto.username.toLowerCase() === 'root' || dto.username.toLowerCase() === 'ai_mongo_admin') {
      throw new BadRequestException('استفاده از حساب root برای عملیات عادی سرویس‌ها مجاز نیست');
    }
    const existing = this.accounts.find((a) => a.username === dto.username);
    if (existing) {
      existing.passwordEncrypted = this.crypto.encryptSecret(dto.password);
      existing.lastRotatedAt = new Date().toISOString();
      existing.roleType = dto.roleType;
    } else {
      this.accounts.push({
        id: uuid(),
        username: dto.username,
        roleType: dto.roleType,
        database: dto.database,
        isActive: true,
        passwordEncrypted: this.crypto.encryptSecret(dto.password),
        lastRotatedAt: new Date().toISOString(),
      });
    }
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'MONGODB_ACCOUNT_UPDATED',
      resourceType: 'MONGODB_ACCOUNT',
      resourceId: dto.username,
      status: 'SUCCESS',
      metadata: { roleType: dto.roleType },
    });
    return this.listAccounts();
  }

  toggleAccount(id: string, isActive: boolean, actor: ResolvedPrincipal) {
    const acc = this.accounts.find((a) => a.id === id);
    if (!acc) throw new BadRequestException('حساب یافت نشد');
    acc.isActive = isActive;
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'MONGODB_ACCOUNT_TOGGLED',
      resourceType: 'MONGODB_ACCOUNT',
      resourceId: acc.username,
      status: 'SUCCESS',
      metadata: { isActive },
    });
    return this.listAccounts();
  }

  getSecurityDashboard() {
    const failedAttempts = this.connectionEvents.filter((e) => !e.allowed).length;
    const warnings: string[] = [];
    if (!this.profile.tlsEnabled) {
      warnings.push('رمزنگاری TLS برای اتصال MongoDB غیرفعال است.');
    }
    if (this.networkRules.some((r) => r.action === 'ALLOW' && r.cidr === '0.0.0.0/0')) {
      warnings.push('هشدار بحرانی: دسترسی 0.0.0.0/0 در فهرست مجاز قرار دارد.');
    }
    return {
      connection: this.getMaskedConfig(),
      networkRulesCount: this.networkRules.length,
      accountsCount: this.accounts.length,
      failedConnectionAttempts: failedAttempts,
      recentEvents: this.connectionEvents.slice(0, 20),
      warnings,
    };
  }
}
