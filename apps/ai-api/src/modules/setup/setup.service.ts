import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import {
  DatabaseEngine,
  IdentityMode,
  PrincipalType,
  SsoStrategy,
  SystemRole,
} from '@enterprise-ai/shared-types';
import {
  DatabaseConnectionConfig,
  DatabaseProviderFactory,
  MigrationEngine,
} from '@enterprise-ai/database-abstractions';
import { CryptoService } from '../../common/crypto.service';
import { PlatformStateService } from '../../common/platform-state.service';
import { v4 as uuid } from 'uuid';

const FORBIDDEN_DEFAULT_PASSWORDS = new Set([
  'admin',
  'admin123',
  'password',
  '123456',
  '12345678',
  'root',
  'qwerty',
]);

@Injectable()
export class SetupService {
  constructor(
    private readonly state: PlatformStateService,
    private readonly crypto: CryptoService,
  ) {}

  getStatus() {
    return {
      setupCompleted: this.state.identityConfig.setupCompleted,
      identityMode: this.state.identityConfig.mode,
      ssoStrategy: this.state.identityConfig.ssoStrategy,
      databaseEngine: this.state.identityConfig.databaseEngine,
      hasSuperAdmin: Array.from(this.state.users.values()).some((u) =>
        u.roles.includes(SystemRole.SUPER_ADMIN),
      ),
    };
  }

  async testDatabaseConnection(config: DatabaseConnectionConfig) {
    const normalized: DatabaseConnectionConfig = {
      ...config,
      password: typeof config.password === 'string' ? config.password : String(config.password ?? ''),
    };
    const provider = DatabaseProviderFactory.create(normalized.engine);
    try {
      await provider.connect(normalized);
      return await provider.testConnection();
    } catch (err) {
      return {
        success: false,
        engine: normalized.engine,
        latencyMs: 0,
        error: err instanceof Error ? err.message : 'Database connection failed',
      };
    } finally {
      await provider.disconnect().catch(() => undefined);
    }
  }

  async discoverExistingDatabase(config: DatabaseConnectionConfig) {
    const normalized: DatabaseConnectionConfig = {
      ...config,
      password: typeof config.password === 'string' ? config.password : String(config.password ?? ''),
      readOnly: true,
    };
    const provider = DatabaseProviderFactory.create(normalized.engine);
    await provider.connect(normalized);
    try {
      const schemas = await provider.discoverSchemas();
      const targetSchema = normalized.schema ?? schemas[0];
      const tables = targetSchema ? await provider.discoverTables(targetSchema) : [];
      return { schemas, tables };
    } finally {
      await provider.disconnect();
    }
  }

  async initializeDatabase(config: DatabaseConnectionConfig, dryRun = false) {
    if (this.state.identityConfig.setupCompleted) {
      throw new ForbiddenException('Setup is already completed');
    }
    const normalized: DatabaseConnectionConfig = {
      ...config,
      password: typeof config.password === 'string' ? config.password : String(config.password ?? ''),
    };
    const provider = await this.state.attachProvider(normalized);
    const migrator = new MigrationEngine(provider);
    const report = await migrator.applyMigrations(config.schema, dryRun);
    this.state.recordAudit({
      actorId: 'SETUP_WIZARD',
      actorType: PrincipalType.SYSTEM_SERVICE,
      action: dryRun ? 'DB_MIGRATION_DRY_RUN' : 'DB_INITIALIZED',
      resourceType: 'DATABASE',
      status: 'SUCCESS',
      metadata: { engine: config.engine, appliedCount: report.appliedCount },
    });
    return report;
  }

  configureIdentityMode(mode: IdentityMode, ssoStrategy?: SsoStrategy) {
    if (this.state.identityConfig.setupCompleted) {
      throw new ForbiddenException('Use admin settings after setup completion');
    }
    this.state.identityConfig.mode = mode;
    if (ssoStrategy) {
      this.state.identityConfig.ssoStrategy = ssoStrategy;
    }
    return this.state.identityConfig;
  }

  async bootstrapSuperAdmin(dto: {
    username: string;
    password: string;
    fullName: string;
    email?: string;
  }) {
    if (this.state.identityConfig.setupCompleted) {
      throw new ForbiddenException('Bootstrap endpoint is permanently disabled after setup');
    }
    if (!dto.username || dto.username.trim().length < 3) {
      throw new BadRequestException('Username must be at least 3 characters');
    }
    if (!dto.password || dto.password.length < 10) {
      throw new BadRequestException('Super Admin password must be at least 10 characters');
    }
    if (FORBIDDEN_DEFAULT_PASSWORDS.has(dto.password.toLowerCase())) {
      throw new BadRequestException('Default or weak passwords are forbidden');
    }

    const passwordHash = await this.crypto.hashPassword(dto.password);
    const id = uuid();
    this.state.users.set(id, {
      id,
      username: dto.username.trim(),
      email: dto.email,
      fullName: dto.fullName || 'مدیر ارشد سیستم',
      passwordHash,
      principalType: PrincipalType.LOCAL_AUTHENTICATED,
      isActive: true,
      failedAttempts: 0,
      roles: [SystemRole.SUPER_ADMIN],
      allowedApplications: ['*'],
    });

    this.state.identityConfig.setupCompleted = true;
    this.state.recordAudit({
      actorId: id,
      actorType: PrincipalType.LOCAL_AUTHENTICATED,
      action: 'BOOTSTRAP_SUPER_ADMIN',
      resourceType: 'USER',
      resourceId: id,
      status: 'SUCCESS',
    });

    return {
      setupCompleted: true,
      superAdminId: id,
      username: dto.username.trim(),
    };
  }
}
