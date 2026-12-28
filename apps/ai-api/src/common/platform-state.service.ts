import { Injectable } from '@nestjs/common';
import {
  DatabaseEngine,
  DocumentClassification,
  DocumentStatus,
  IdentityMode,
  OrganizationProfile,
  PrincipalType,
  SsoStrategy,
  SystemRole,
} from '@enterprise-ai/shared-types';
import {
  DatabaseConnectionConfig,
  DatabaseProviderFactory,
  IDatabaseProvider,
} from '@enterprise-ai/database-abstractions';

export interface UserRecord {
  id: string;
  organizationId: string;
  username: string;
  email?: string;
  fullName: string;
  passwordHash?: string;
  principalType: PrincipalType;
  isActive: boolean;
  failedAttempts: number;
  lockedUntil?: string;
  roles: string[];
  allowedApplications: string[];
}

export interface RoleRecord {
  id: string;
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: string[];
}

export interface ApplicationRecord {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  description: string;
  baseUrl: string;
  sourceType: 'LOCAL' | 'SSO_API' | 'SSO_DB';
  isActive: boolean;
  publicAccessEnabled: boolean;
  lastSyncedAt?: string;
}

export interface MenuRecord {
  id: string;
  organizationId: string;
  applicationCode: string;
  code: string;
  title: string;
  description: string;
  parentMenuId?: string;
  route: string;
  keywordsFa: string[];
  sortOrder: number;
  isActive: boolean;
  isPublic: boolean;
  requiredPermission?: string;
}

export interface DocumentRecord {
  id: string;
  organizationId: string;
  collectionCode: string;
  title: string;
  docNumber?: string;
  applicationCode: string;
  classification: DocumentClassification;
  status: DocumentStatus;
  isPublic: boolean;
  currentVersion: number;
  filePath: string;
  mimeType: string;
  ocrStatus: 'PENDING' | 'COMPLETED' | 'NOT_NEEDED' | 'FAILED';
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorType: PrincipalType | 'ANONYMOUS';
  action: string;
  resourceType: string;
  resourceId?: string;
  status: 'SUCCESS' | 'DENIED' | 'ERROR';
  metadata?: Record<string, unknown>;
  timestamp: string;
}

export interface ConversationRecord {
  id: string;
  principalId: string;
  principalType: PrincipalType;
  applicationCode: string;
  isAnonymous: boolean;
  expiresAt?: string;
  messages: Array<{
    id: string;
    role: 'USER' | 'ASSISTANT';
    content: string;
    citations?: unknown[];
    navigationSuggestions?: unknown[];
    createdAt: string;
  }>;
}

/**
 * Centralized operational state repository backed by IDatabaseProvider when connected,
 * with clean in-memory state mirroring for fast unit/integration testing and bootstrap.
 */
@Injectable()
export class PlatformStateService {
  private provider: IDatabaseProvider | null = null;

  public identityConfig = {
    mode: IdentityMode.STANDALONE,
    ssoStrategy: SsoStrategy.API_ONLY,
    setupCompleted: false,
    databaseEngine: DatabaseEngine.POSTGRES,
  };

  public publicPolicy = {
    globalEnabled: false,
    maxRequestsPerMin: 20,
    maxConversationMinutes: 30,
    sessionTtlSeconds: 1800,
    allowedOrigins: ['*'],
    allowedCapabilities: ['USE_CHATBOT', 'ASK_GENERAL', 'PUBLIC_DOCS', 'PUBLIC_MENUS'],
  };

  public ragConfig = {
    topK: 6,
    denseWeight: 0.65,
    bm25Weight: 0.35,
    rerankerEnabled: true,
    persianNormalization: true,
    minScoreThreshold: 0.35,
  };

  public modelConfig = {
    activeLlmModel: 'qwen2.5-14b-instruct-q4_k_m.gguf',
    embeddingModel: 'bge-m3',
    rerankerModel: 'bge-reranker-v2-m3',
    contextSize: 8192,
    maxConcurrentRequests: 4,
    threads: 16,
  };

  public ssoApiConfig: Record<string, unknown> | null = null;
  public ssoDbConfig: (DatabaseConnectionConfig & { passwordEncrypted?: string }) | null = null;
  public syncHistory: Array<{ id: string; source: string; status: string; records: number; syncedAt: string }> = [];

  public organizations = new Map<string, OrganizationProfile>();
  public users = new Map<string, UserRecord>();
  public roles = new Map<string, RoleRecord>();
  public permissions = new Set<string>([
    'chatbot:use',
    'rag:query',
    'public:docs:read',
    'public:menus:read',
    'internal:docs:read',
    'internal:menus:read',
    'admin:setup',
    'admin:iam',
    'admin:sso',
    'admin:public_access',
    'admin:documents',
    'admin:rag',
    'admin:audit',
    'admin:conversations:read',
    'admin:conversations:delete',
    'admin:conversations:retention',
    'admin:conversations:purge_all',
    'mongodb.security.manage',
    'mongodb.connection.view',
    'storage.manage',
    'storage.migrate',
    'backup.view',
    'backup.create',
    'backup.schedule.manage',
    'backup.delete',
    'backup.restore',
    'audit.view',
    'org.view',
    'org.manage',
    'ai.gateway.manage',
    'ai.resources.manage',
    'ai.agents.manage',
    'ai.tools.manage',
    'ai.workflows.manage',
    'ai.workflows.approve',
    'ai.governance.manage',
  ]);
  public applications = new Map<string, ApplicationRecord>();
  public menus = new Map<string, MenuRecord>();
  public documents = new Map<string, DocumentRecord>();
  public conversations = new Map<string, ConversationRecord>();
  public anonymousSessions = new Map<string, { sessionId: string; expiresAt: number; requestCount: number }>();
  public revokedTokens = new Set<string>();
  public refreshTokens = new Map<string, { userId: string; expiresAt: number }>();
  public auditLogs: AuditLogRecord[] = [];

  constructor() {
    this.organizations.set('default-org', {
      id: 'default-org',
      code: 'DEFAULT',
      name: 'سازمان پیش‌فرض',
      language: 'fa-IR',
      timezone: 'Asia/Tehran',
      authMode: IdentityMode.STANDALONE,
      isActive: true,
      aiProfile: {
        defaultLlmModelId: 'qwen2.5-14b-instruct-q4_k_m.gguf',
        embeddingModelId: 'bge-m3',
        rerankerModelId: 'bge-reranker-v2-m3',
        maxTokensPerDay: 500000,
        maxRequestsPerMin: 60,
      },
      createdAt: new Date().toISOString(),
    });
    this.seedSystemRoles();
  }

  private seedSystemRoles(): void {
    this.roles.set(SystemRole.SUPER_ADMIN, {
      id: 'role-super-admin',
      code: SystemRole.SUPER_ADMIN,
      name: 'مدیر ارشد سیستم',
      description: 'دسترسی کامل به تمام بخش‌های پلتفرم',
      isSystem: true,
      permissions: Array.from(this.permissions),
    });
    this.roles.set(SystemRole.ADMIN, {
      id: 'role-admin',
      code: SystemRole.ADMIN,
      name: 'مدیر سیستم',
      description: 'مدیریت کاربران، اسناد و تنظیمات',
      isSystem: true,
      permissions: [
        'chatbot:use',
        'rag:query',
        'public:docs:read',
        'public:menus:read',
        'internal:docs:read',
        'internal:menus:read',
        'admin:iam',
        'admin:documents',
        'admin:audit',
        'admin:conversations:read',
        'admin:conversations:delete',
        'admin:conversations:retention',
        'mongodb.connection.view',
        'storage.manage',
        'backup.view',
        'backup.create',
        'audit.view',
      ],
    });
    this.roles.set(SystemRole.USER, {
      id: 'role-user',
      code: SystemRole.USER,
      name: 'کاربر سازمانی',
      description: 'کاربر احراز هویت شده سازمان',
      isSystem: true,
      permissions: [
        'chatbot:use',
        'rag:query',
        'public:docs:read',
        'public:menus:read',
        'internal:docs:read',
        'internal:menus:read',
      ],
    });
    this.roles.set(SystemRole.PUBLIC, {
      id: 'role-public',
      code: SystemRole.PUBLIC,
      name: 'بازدیدکننده عمومی (مهمان)',
      description: 'نقش محدود برای کاربران بدون ورود به سیستم',
      isSystem: true,
      permissions: ['chatbot:use', 'public:docs:read', 'public:menus:read'],
    });
  }

  async attachProvider(config: DatabaseConnectionConfig): Promise<IDatabaseProvider> {
    const provider = DatabaseProviderFactory.create(config.engine);
    await provider.connect(config);
    this.provider = provider;
    this.identityConfig.databaseEngine = config.engine;
    return provider;
  }

  getProvider(): IDatabaseProvider | null {
    return this.provider;
  }

  recordAudit(entry: Omit<AuditLogRecord, 'id' | 'timestamp'>): void {
    this.auditLogs.unshift({
      ...entry,
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
    });
    if (this.auditLogs.length > 5000) {
      this.auditLogs.length = 5000;
    }
  }
}
