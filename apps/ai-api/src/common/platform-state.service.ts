import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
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

export interface FaqTopicRecord {
  id: string;
  organizationId: string;
  applicationCode: string;
  title: string;
  description?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FaqItemRecord {
  id: string;
  organizationId: string;
  applicationCode: string;
  topicId: string;
  question: string;
  answer: string;
  keywords: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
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

  public ramPolicy: Record<string, unknown> | null = null;

  public ssoApiConfig: Record<string, unknown> | null = null;
  public ssoDbConfig: (DatabaseConnectionConfig & { passwordEncrypted?: string }) | null = null;
  public syncHistory: Array<{ id: string; source: string; status: string; records: number; syncedAt: string }> = [];

  public organizations = new Map<string, OrganizationProfile>();
  public faqTopics = new Map<string, FaqTopicRecord>();
  public faqItems = new Map<string, FaqItemRecord>();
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
  public workflowInstances = new Map<string, any>();
  public agentExecutions: any[] = [];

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
    this.loadState();
  }

  private getStateFilePath(): string | null {
    if (process.env.STATE_FILE_PATH) return process.env.STATE_FILE_PATH;
    if (process.env.NODE_ENV === 'production') return '/data/platform-state.json';
    return null;
  }

  persistState(): void {
    const filePath = this.getStateFilePath();
    if (!filePath) return;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const snapshot = {
        identityConfig: this.identityConfig,
        publicPolicy: this.publicPolicy,
        ragConfig: this.ragConfig,
        modelConfig: this.modelConfig,
        ramPolicy: this.ramPolicy,
        ssoApiConfig: this.ssoApiConfig,
        ssoDbConfig: this.ssoDbConfig,
        syncHistory: this.syncHistory,
        organizations: Array.from(this.organizations.entries()),
        faqTopics: Array.from(this.faqTopics.entries()),
        faqItems: Array.from(this.faqItems.entries()),
        users: Array.from(this.users.entries()),
        roles: Array.from(this.roles.entries()),
        applications: Array.from(this.applications.entries()),
        menus: Array.from(this.menus.entries()),
        documents: Array.from(this.documents.entries()),
        workflowInstances: Array.from(this.workflowInstances.entries()),
        agentExecutions: this.agentExecutions.slice(0, 500),
        auditLogs: this.auditLogs.slice(0, 1000),
      };
      const tmpPath = `${filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot), 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch {
      // Avoid crashing request flow if disk is temporarily read-only
    }
  }

  private loadState(): void {
    const filePath = this.getStateFilePath();
    if (!filePath || !fs.existsSync(filePath)) return;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const data = JSON.parse(raw) as Record<string, unknown>;
      if (data.identityConfig) Object.assign(this.identityConfig, data.identityConfig);
      if (data.publicPolicy) Object.assign(this.publicPolicy, data.publicPolicy);
      if (data.ragConfig) Object.assign(this.ragConfig, data.ragConfig);
      if (data.modelConfig) Object.assign(this.modelConfig, data.modelConfig);
      if (data.ramPolicy) this.ramPolicy = data.ramPolicy as Record<string, unknown>;
      if ('ssoApiConfig' in data) this.ssoApiConfig = (data.ssoApiConfig as Record<string, unknown> | null) ?? null;
      if ('ssoDbConfig' in data) {
        this.ssoDbConfig = (data.ssoDbConfig as (DatabaseConnectionConfig & { passwordEncrypted?: string }) | null) ?? null;
      }
      if (Array.isArray(data.syncHistory)) this.syncHistory = data.syncHistory as typeof this.syncHistory;
      if (Array.isArray(data.organizations)) this.organizations = new Map(data.organizations as Array<[string, OrganizationProfile]>);
      if (Array.isArray(data.faqTopics)) this.faqTopics = new Map(data.faqTopics as Array<[string, FaqTopicRecord]>);
      if (Array.isArray(data.faqItems)) this.faqItems = new Map(data.faqItems as Array<[string, FaqItemRecord]>);
      if (Array.isArray(data.users)) this.users = new Map(data.users as Array<[string, UserRecord]>);
      if (Array.isArray(data.roles)) this.roles = new Map(data.roles as Array<[string, RoleRecord]>);
      if (Array.isArray(data.applications)) this.applications = new Map(data.applications as Array<[string, ApplicationRecord]>);
      if (Array.isArray(data.menus)) this.menus = new Map(data.menus as Array<[string, MenuRecord]>);
      if (Array.isArray(data.documents)) this.documents = new Map(data.documents as Array<[string, DocumentRecord]>);
      if (Array.isArray(data.workflowInstances)) this.workflowInstances = new Map(data.workflowInstances as Array<[string, any]>);
      if (Array.isArray(data.agentExecutions)) this.agentExecutions = data.agentExecutions as any[];
      if (Array.isArray(data.auditLogs)) this.auditLogs = data.auditLogs as AuditLogRecord[];
    } catch {
      // Ignore corrupt snapshot and fall back to clean seeded state
    }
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

    const now = new Date().toISOString();
    this.faqTopics.set('topic-hozoorino-general', {
      id: 'topic-hozoorino-general',
      organizationId: 'default-org',
      applicationCode: 'HOZOORINO',
      title: 'تردد و حضور و غیاب',
      description: 'پرسش‌های متداول درباره ثبت تردد، شیفت و کارکرد',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    this.faqTopics.set('topic-hozoorino-rules', {
      id: 'topic-hozoorino-rules',
      organizationId: 'default-org',
      applicationCode: 'HOZOORINO',
      title: 'قوانین، اضافه‌کار و مرخصی',
      description: 'سوالات مرتبط با موتور قوانین، سقف اضافه‌کار و مرخصی',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    this.faqItems.set('faq-seed-1', {
      id: 'faq-seed-1',
      organizationId: 'default-org',
      applicationCode: 'HOZOORINO',
      topicId: 'topic-hozoorino-general',
      question: 'چگونه ترددهای خود را مشاهده یا ثبت کنم؟',
      answer: 'از منوی «تردد و حضور و غیاب» وارد بخش «ترددهای من» یا «ثبت گروهی تردد» شوید. همچنین می‌توانید درخواست اصلاح تردد را از بخش «درخواست‌ها» ثبت نمایید.',
      keywords: ['تردد', 'ورود', 'خروج', 'حضور', 'غیاب'],
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    this.faqItems.set('faq-seed-2', {
      id: 'faq-seed-2',
      organizationId: 'default-org',
      applicationCode: 'HOZOORINO',
      topicId: 'topic-hozoorino-rules',
      question: 'قوانین اضافه‌کار و مرخصی در کجا تعریف می‌شوند؟',
      answer: 'در بخش «موتور قوانین» می‌توانید قوانین پویا برای ماژول‌های اضافه‌کار، مرخصی و تردد تعریف، اعتبارسنجی، شبیه‌سازی و منتشر کنید.',
      keywords: ['قانون', 'قوانین', 'موتور قوانین', 'اضافه کار', 'مرخصی'],
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
  }

  findMatchingFaqs(
    query: string,
    applicationCode: string,
    organizationId?: string,
  ): Array<FaqItemRecord & { topicTitle?: string }> {
    const q = (query || '').trim().toLowerCase();
    if (!q) return [];
    const app = (applicationCode || 'GLOBAL').toUpperCase();
    const activeTopics = new Map(
      Array.from(this.faqTopics.values())
        .filter((t) => t.isActive)
        .map((t) => [t.id, t]),
    );

    const scored: Array<{ item: FaqItemRecord & { topicTitle?: string }; score: number }> = [];
    for (const item of this.faqItems.values()) {
      if (!item.isActive) continue;
      if (organizationId && item.organizationId && item.organizationId !== organizationId && item.organizationId !== 'default-org') {
        continue;
      }
      if (item.applicationCode !== app && item.applicationCode !== 'GLOBAL' && app !== 'GLOBAL') continue;
      if (item.topicId && !activeTopics.has(item.topicId)) continue;

      let score = 0;
      const qWords = q.split(/[\s،,؟?]+/).filter((w) => w.length >= 2);
      const targetText = `${item.question} ${item.keywords.join(' ')}`.toLowerCase();
      if (targetText.includes(q)) score += 10;
      for (const kw of item.keywords) {
        if (kw && q.includes(kw.toLowerCase())) score += 4;
      }
      for (const w of qWords) {
        if (targetText.includes(w)) score += 2;
      }
      if (score >= 4) {
        scored.push({
          item: { ...item, topicTitle: activeTopics.get(item.topicId)?.title },
          score,
        });
      }
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 3).map((s) => s.item);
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
    this.persistState();
  }
}
