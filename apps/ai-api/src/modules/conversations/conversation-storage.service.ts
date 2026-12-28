import {
  BadRequestException,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Collection, Db, MongoClient } from 'mongodb';
import {
  ConversationDocumentRecord,
  ConversationMessageRecord,
  ConversationStatus,
  ConversationStorageFailurePolicy,
  PrincipalType,
  ResolvedPrincipal,
  RetentionPolicyConfig,
} from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';

export interface ConversationSearchQuery {
  userId?: string;
  username?: string;
  applicationCode?: string;
  applicationName?: string;
  conversationId?: string;
  principalType?: PrincipalType;
  dateFrom?: string;
  dateTo?: string;
  language?: string;
  status?: ConversationStatus;
  q?: string;
  page?: number;
  limit?: number;
  sortBy?: 'createdAt' | 'updatedAt';
  sortOrder?: 'asc' | 'desc';
}

@Injectable()
export class ConversationStorageService implements OnModuleInit, OnModuleDestroy {
  private client: MongoClient | null = null;
  private db: Db | null = null;
  private collection: Collection<ConversationDocumentRecord> | null = null;

  // In-memory store used when MONGODB_URI is absent in local unit tests
  private readonly memoryStore = new Map<string, ConversationDocumentRecord>();
  private simulatedOutage = false;

  public failurePolicy: ConversationStorageFailurePolicy =
    (process.env.CONVERSATION_STORAGE_FAILURE_POLICY as ConversationStorageFailurePolicy) ??
    ConversationStorageFailurePolicy.FAIL_OPEN_WITH_AUDIT;

  public readonly maxMessageChars = Number(process.env.CONVERSATION_MAX_MESSAGE_CHARS ?? 8000);
  public readonly maxMessagesPerConversation = Number(process.env.CONVERSATION_MAX_MESSAGES ?? 200);

  public retentionPolicy: RetentionPolicyConfig = {
    globalRetentionDays: 90,
    publicRetentionDays: 30,
    perApplicationDays: {},
    autoCleanupEnabled: true,
    cleanupIntervalMinutes: 60,
    backupRetentionDays: Number(process.env.BACKUP_RETENTION_DAYS ?? 30),
  };

  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(private readonly state: PlatformStateService) {}

  async onModuleInit() {
    const uri = process.env.MONGODB_URI;
    if (uri) {
      try {
        this.client = new MongoClient(uri, {
          maxPoolSize: 20,
          serverSelectionTimeoutMS: 3000,
        });
        await this.client.connect();
        const dbName = process.env.MONGODB_DB ?? 'ai_conversations';
        this.db = this.client.db(dbName);
        this.collection = this.db.collection<ConversationDocumentRecord>('conversations');
        await this.ensureIndexes();
      } catch (err) {
        this.state.recordAudit({
          actorId: 'SYSTEM',
          actorType: PrincipalType.SYSTEM_SERVICE,
          action: 'MONGODB_INIT_FAILED',
          resourceType: 'MONGODB',
          status: 'ERROR',
          metadata: { error: err instanceof Error ? err.message : 'MongoDB connection failed' },
        });
        this.client = null;
        this.collection = null;
      }
    }

    this.cleanupTimer = setInterval(() => {
      if (this.retentionPolicy.autoCleanupEnabled) {
        void this.runRetentionCleanup('SYSTEM_SCHEDULER').catch(() => undefined);
      }
    }, Math.max(1, this.retentionPolicy.cleanupIntervalMinutes) * 60 * 1000);
    this.cleanupTimer.unref();
  }

  async onModuleDestroy() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    if (this.client) await this.client.close();
  }

  private async ensureIndexes(): Promise<void> {
    if (!this.collection) return;
    await Promise.all([
      this.collection.createIndex({ conversationId: 1 }, { unique: true }),
      this.collection.createIndex({ userId: 1 }),
      this.collection.createIndex({ applicationCode: 1 }),
      this.collection.createIndex({ principalType: 1 }),
      this.collection.createIndex({ createdAt: -1 }),
      this.collection.createIndex({ updatedAt: -1 }),
      this.collection.createIndex({ title: 'text', 'messages.content': 'text' }),
    ]);
  }

  /**
   * Test hook to verify MongoDB outage handling behavior.
   */
  setSimulatedOutage(down: boolean): void {
    this.simulatedOutage = down;
  }

  setFailurePolicy(policy: ConversationStorageFailurePolicy): void {
    this.failurePolicy = policy;
  }

  redactSensitiveContent(text: string): string {
    if (!text) return '';
    return text
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
      .replace(/(password|client_secret|api_key|token)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
      .slice(0, this.maxMessageChars);
  }

  private handleStorageOutage(action: string, actorId: string, err: unknown): { degraded: boolean; warning?: string } {
    const msg = err instanceof Error ? err.message : 'MongoDB unavailable';
    this.state.recordAudit({
      actorId,
      actorType: PrincipalType.SYSTEM_SERVICE,
      action: 'CONVERSATION_STORAGE_DEGRADATION',
      resourceType: 'MONGODB',
      status: 'ERROR',
      metadata: { failedAction: action, policy: this.failurePolicy, error: msg },
    });
    if (this.failurePolicy === ConversationStorageFailurePolicy.FAIL_CLOSED) {
      throw new ServiceUnavailableException('سرویس ذخیره‌سازی مکالمات موقتاً در دسترس نیست (Fail-Closed Policy)');
    }
    return { degraded: true, warning: 'مکالمه به دلیل اختلال موقت MongoDB ذخیره نشد و رویداد ثبت گردید.' };
  }

  async persistExchange(params: {
    conversationId?: string;
    principal: ResolvedPrincipal;
    applicationCode: string;
    applicationName?: string;
    userMessage: string;
    assistantMessage: string;
    responseDurationMs: number;
    modelId: string;
    citations?: ConversationMessageRecord['citations'];
    navigationSuggestions?: ConversationMessageRecord['navigationSuggestions'];
    contextMetadata?: Record<string, unknown>;
    language?: string;
  }): Promise<{ conversationId: string; assistantMessageId: string; storageWarning?: string }> {
    const convId = params.conversationId || uuid();
    const now = new Date().toISOString();
    const userMsg: ConversationMessageRecord = {
      messageId: uuid(),
      role: 'USER',
      content: this.redactSensitiveContent(params.userMessage),
      timestamp: now,
    };
    const assistantMsgId = uuid();
    const assistantMsg: ConversationMessageRecord = {
      messageId: assistantMsgId,
      role: 'ASSISTANT',
      content: this.redactSensitiveContent(params.assistantMessage),
      timestamp: now,
      responseDurationMs: params.responseDurationMs,
      modelId: params.modelId,
      retrievedDocumentIds: Array.from(new Set((params.citations ?? []).map((c) => c.documentId).filter(Boolean))),
      citations: params.citations,
      navigationSuggestions: params.navigationSuggestions,
    };

    try {
      if (this.simulatedOutage) {
        throw new Error('Simulated MongoDB connection outage');
      }

      if (this.collection) {
        const existing = await this.collection.findOne({ conversationId: convId });
        if (existing) {
          if (existing.messages.length >= this.maxMessagesPerConversation) {
            throw new BadRequestException('حداکثر تعداد پیام در این مکالمه تکمیل شده است');
          }
          await this.collection.updateOne(
            { conversationId: convId },
            {
              $push: { messages: { $each: [userMsg, assistantMsg] } },
              $set: { updatedAt: now },
            },
          );
        } else {
          const doc: ConversationDocumentRecord = {
            conversationId: convId,
            organizationId: params.principal.organizationId,
            principalType: params.principal.principalType,
            userId: params.principal.isAnonymous ? undefined : params.principal.principalId,
            username: params.principal.isAnonymous
              ? `guest:${params.principal.sessionId?.slice(0, 12)}`
              : params.principal.username,
            applicationCode: params.applicationCode,
            applicationName: params.applicationName,
            sessionId: params.principal.sessionId,
            title: this.redactSensitiveContent(params.userMessage).slice(0, 80) || 'گفتگوی جدید',
            messages: [userMsg, assistantMsg],
            createdAt: now,
            updatedAt: now,
            status: ConversationStatus.ACTIVE,
            language: params.language ?? 'fa',
            isAnonymous: params.principal.isAnonymous,
            contextMetadata: params.contextMetadata,
          };
          await this.collection.insertOne(doc);
        }
      } else {
        const existing = this.memoryStore.get(convId);
        if (existing) {
          if (existing.messages.length >= this.maxMessagesPerConversation) {
            throw new BadRequestException('حداکثر تعداد پیام در این مکالمه تکمیل شده است');
          }
          existing.messages.push(userMsg, assistantMsg);
          existing.updatedAt = now;
        } else {
          this.memoryStore.set(convId, {
            conversationId: convId,
            organizationId: params.principal.organizationId,
            principalType: params.principal.principalType,
            userId: params.principal.isAnonymous ? undefined : params.principal.principalId,
            username: params.principal.isAnonymous
              ? `guest:${params.principal.sessionId?.slice(0, 12)}`
              : params.principal.username,
            applicationCode: params.applicationCode,
            applicationName: params.applicationName,
            sessionId: params.principal.sessionId,
            title: this.redactSensitiveContent(params.userMessage).slice(0, 80) || 'گفتگوی جدید',
            messages: [userMsg, assistantMsg],
            createdAt: now,
            updatedAt: now,
            status: ConversationStatus.ACTIVE,
            language: params.language ?? 'fa',
            isAnonymous: params.principal.isAnonymous,
            contextMetadata: params.contextMetadata,
          });
        }
      }
      return { conversationId: convId, assistantMessageId: assistantMsgId };
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      const handled = this.handleStorageOutage('PERSIST_EXCHANGE', params.principal.principalId, err);
      return { conversationId: convId, assistantMessageId: assistantMsgId, storageWarning: handled.warning };
    }
  }

  async getById(conversationId: string): Promise<ConversationDocumentRecord | null> {
    if (this.simulatedOutage) throw new ServiceUnavailableException('MongoDB unavailable');
    if (this.collection) {
      return this.collection.findOne({ conversationId }, { projection: { _id: 0 } });
    }
    return this.memoryStore.get(conversationId) ?? null;
  }

  async search(query: ConversationSearchQuery): Promise<{
    items: ConversationDocumentRecord[];
    total: number;
    page: number;
    limit: number;
  }> {
    if (this.simulatedOutage) throw new ServiceUnavailableException('MongoDB unavailable');
    const page = Math.max(1, Number(query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit ?? 20)));
    const skip = (page - 1) * limit;
    const sortField = query.sortBy === 'createdAt' ? 'createdAt' : 'updatedAt';
    const sortDir = query.sortOrder === 'asc' ? 1 : -1;

    if (this.collection) {
      const filter: Record<string, unknown> = {};
      if (query.userId) filter.userId = query.userId;
      if (query.username) filter.username = { $regex: query.username, $options: 'i' };
      if (query.applicationCode) filter.applicationCode = query.applicationCode.toUpperCase();
      if (query.applicationName) filter.applicationName = { $regex: query.applicationName, $options: 'i' };
      if (query.conversationId) filter.conversationId = query.conversationId;
      if (query.principalType) filter.principalType = query.principalType;
      if (query.language) filter.language = query.language;
      if (query.status) filter.status = query.status;
      if (query.dateFrom || query.dateTo) {
        const range: Record<string, string> = {};
        if (query.dateFrom) range.$gte = query.dateFrom;
        if (query.dateTo) range.$lte = query.dateTo;
        filter.createdAt = range;
      }
      if (query.q) {
        filter.$or = [
          { title: { $regex: query.q, $options: 'i' } },
          { 'messages.content': { $regex: query.q, $options: 'i' } },
        ];
      }

      const [items, total] = await Promise.all([
        this.collection
          .find(filter, { projection: { _id: 0 } })
          .sort({ [sortField]: sortDir })
          .skip(skip)
          .limit(limit)
          .toArray(),
        this.collection.countDocuments(filter),
      ]);
      return { items, total, page, limit };
    }

    let items = Array.from(this.memoryStore.values());
    if (query.userId) items = items.filter((c) => c.userId === query.userId);
    if (query.username) items = items.filter((c) => c.username?.toLowerCase().includes(query.username!.toLowerCase()));
    if (query.applicationCode) items = items.filter((c) => c.applicationCode === query.applicationCode!.toUpperCase());
    if (query.conversationId) items = items.filter((c) => c.conversationId === query.conversationId);
    if (query.principalType) items = items.filter((c) => c.principalType === query.principalType);
    if (query.language) items = items.filter((c) => c.language === query.language);
    if (query.status) items = items.filter((c) => c.status === query.status);
    if (query.dateFrom) items = items.filter((c) => c.createdAt >= query.dateFrom!);
    if (query.dateTo) items = items.filter((c) => c.createdAt <= query.dateTo!);
    if (query.q) {
      const needle = query.q.toLowerCase();
      items = items.filter(
        (c) =>
          c.title.toLowerCase().includes(needle) ||
          c.messages.some((m) => m.content.toLowerCase().includes(needle)),
      );
    }

    items.sort((a, b) =>
      sortDir === 1 ? a[sortField].localeCompare(b[sortField]) : b[sortField].localeCompare(a[sortField]),
    );
    const total = items.length;
    return { items: items.slice(skip, skip + limit), total, page, limit };
  }

  async deleteOneConversation(conversationId: string, actor: ResolvedPrincipal) {
    const existing = await this.getById(conversationId);
    if (!existing) {
      return { deleted: false, conversationId, affectedMessages: 0 };
    }
    const affectedMessages = existing.messages.length;
    if (this.collection) {
      await this.collection.deleteOne({ conversationId });
    } else {
      this.memoryStore.delete(conversationId);
    }
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'CONVERSATION_DELETED',
      resourceType: 'CONVERSATION',
      resourceId: conversationId,
      status: 'SUCCESS',
      metadata: { affectedMessages, targetUserId: existing.userId ?? existing.sessionId },
    });
    return { deleted: true, conversationId, affectedMessages };
  }

  async deleteUserConversations(targetUserId: string, actor: ResolvedPrincipal) {
    let deletedConversations = 0;
    if (this.collection) {
      const res = await this.collection.deleteMany({
        $or: [{ userId: targetUserId }, { sessionId: targetUserId }],
      });
      deletedConversations = res.deletedCount ?? 0;
    } else {
      for (const [id, conv] of this.memoryStore.entries()) {
        if (conv.userId === targetUserId || conv.sessionId === targetUserId) {
          this.memoryStore.delete(id);
          deletedConversations++;
        }
      }
    }
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'USER_CONVERSATIONS_DELETED',
      resourceType: 'USER_CONVERSATIONS',
      resourceId: targetUserId,
      status: 'SUCCESS',
      metadata: { deletedConversations },
    });
    return { deletedConversations, targetUserId };
  }

  async deleteAllConversations(actor: ResolvedPrincipal) {
    let deletedConversations = 0;
    if (this.collection) {
      const res = await this.collection.deleteMany({});
      deletedConversations = res.deletedCount ?? 0;
    } else {
      deletedConversations = this.memoryStore.size;
      this.memoryStore.clear();
    }
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'GLOBAL_CONVERSATIONS_PURGED',
      resourceType: 'CONVERSATION_STORE',
      status: 'SUCCESS',
      metadata: {
        deletedConversations,
        note: 'Active MongoDB conversations deleted; historical backups follow backupRetentionDays policy.',
      },
    });
    return {
      deletedConversations,
      backupNote: `نسخه‌های پشتیبان قبلی بر اساس سیاست نگهداری (${this.retentionPolicy.backupRetentionDays} روز) مدیریت می‌شوند.`,
    };
  }

  async runRetentionCleanup(actorId = 'SYSTEM_SCHEDULER'): Promise<{ deletedCount: number; executedAt: string }> {
    const now = Date.now();
    const publicCutoff = new Date(now - this.retentionPolicy.publicRetentionDays * 86400 * 1000).toISOString();
    const globalDays = this.retentionPolicy.globalRetentionDays;
    const globalCutoff = globalDays !== null ? new Date(now - globalDays * 86400 * 1000).toISOString() : null;

    let deletedCount = 0;
    if (this.collection) {
      const pubRes = await this.collection.deleteMany({
        isAnonymous: true,
        updatedAt: { $lt: publicCutoff },
      });
      deletedCount += pubRes.deletedCount ?? 0;
      if (globalCutoff) {
        const authRes = await this.collection.deleteMany({
          isAnonymous: false,
          updatedAt: { $lt: globalCutoff },
        });
        deletedCount += authRes.deletedCount ?? 0;
      }
    } else {
      for (const [id, conv] of this.memoryStore.entries()) {
        if (conv.isAnonymous && conv.updatedAt < publicCutoff) {
          this.memoryStore.delete(id);
          deletedCount++;
        } else if (!conv.isAnonymous && globalCutoff && conv.updatedAt < globalCutoff) {
          this.memoryStore.delete(id);
          deletedCount++;
        }
      }
    }

    this.state.recordAudit({
      actorId,
      actorType: PrincipalType.SYSTEM_SERVICE,
      action: 'RETENTION_CLEANUP_EXECUTED',
      resourceType: 'CONVERSATION_STORE',
      status: 'SUCCESS',
      metadata: { deletedCount },
    });
    return { deletedCount, executedAt: new Date().toISOString() };
  }

  async getDashboardStats() {
    const all = (await this.search({ page: 1, limit: 100 })).items;
    const totalMessages = all.reduce((acc, c) => acc + c.messages.length, 0);
    const activeCount = all.filter((c) => c.status === ConversationStatus.ACTIVE).length;
    const authUsers = new Set(all.filter((c) => !c.isAnonymous && c.userId).map((c) => c.userId)).size;
    const anonSessions = new Set(all.filter((c) => c.isAnonymous && c.sessionId).map((c) => c.sessionId)).size;
    const perApp: Record<string, number> = {};
    for (const c of all) {
      perApp[c.applicationCode] = (perApp[c.applicationCode] ?? 0) + 1;
    }

    return {
      totalConversations: all.length,
      totalMessages,
      activeConversations: activeCount,
      authenticatedUsersCount: authUsers,
      anonymousSessionsCount: anonSessions,
      conversationsPerApplication: perApp,
      retentionPolicy: this.retentionPolicy,
      storageEngine: this.collection ? 'MONGODB' : 'IN_MEMORY_FALLBACK',
      estimatedStorageBytes: JSON.stringify(all).length,
    };
  }

  async getMongoHealth() {
    if (this.simulatedOutage) {
      return { connected: false, status: 'DOWN', error: 'Simulated outage' };
    }
    if (!this.db) {
      return { connected: false, status: 'IN_MEMORY_FALLBACK', indexes: [] };
    }
    const start = Date.now();
    await this.db.command({ ping: 1 });
    const stats = await this.db.stats();
    const indexes = await this.collection!.indexes();
    return {
      connected: true,
      status: 'HEALTHY',
      latencyMs: Date.now() - start,
      dataSizeBytes: stats.dataSize,
      storageSizeBytes: stats.storageSize,
      indexes: indexes.map((i) => i.name),
    };
  }
}
