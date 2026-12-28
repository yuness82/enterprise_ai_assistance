import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';

export type GovernanceLifecycle = 'DRAFT' | 'TESTING' | 'APPROVED' | 'PRODUCTION' | 'DEPRECATED' | 'RETIRED';

export interface GovernanceRegistryItem {
  id: string;
  organizationId: string;
  assetType: 'MODEL' | 'PROMPT' | 'RAG_PROFILE' | 'AGENT' | 'TOOL' | 'POLICY';
  name: string;
  version: string;
  state: GovernanceLifecycle;
  ownerId: string;
  lastEvalPassRate?: number;
  history: Array<{ state: GovernanceLifecycle; actorId: string; timestamp: string }>;
}

export interface EvaluationRunRecord {
  id: string;
  organizationId: string;
  datasetName: string;
  targetAssetId?: string;
  totalCases: number;
  passedCases: number;
  passRate: number;
  avgLatencyMs: number;
  executedAt: string;
}

export type FeedbackType =
  | 'HELPFUL'
  | 'NOT_HELPFUL'
  | 'INCORRECT_INFO'
  | 'WRONG_NAVIGATION'
  | 'INCOMPLETE'
  | 'MISSING_DOC';

export interface FeedbackRecord {
  id: string;
  organizationId: string;
  userId: string;
  conversationId: string;
  messageId?: string;
  type: FeedbackType;
  comment?: string;
  createdAt: string;
}

export interface TraceRecord {
  traceId: string;
  organizationId: string;
  userId: string;
  applicationCode: string;
  intent: string;
  modelId: string;
  latencyMs: number;
  outcome: 'SUCCESS' | 'BLOCKED' | 'ERROR';
  timestamp: string;
}

@Injectable()
export class GovernanceEvalObsService {
  private registry = new Map<string, GovernanceRegistryItem>();
  private evalRuns: EvaluationRunRecord[] = [];
  private feedbacks: FeedbackRecord[] = [];
  private traces: TraceRecord[] = [];

  constructor(private readonly state: PlatformStateService) {}

  listGovernanceItems(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return Array.from(this.registry.values()).filter(
      (i) => isSuper || i.organizationId === principal.organizationId,
    );
  }

  registerGovernanceItem(
    dto: { assetType: GovernanceRegistryItem['assetType']; name: string; version: string },
    principal: ResolvedPrincipal,
  ) {
    const item: GovernanceRegistryItem = {
      id: `gov-${uuid().slice(0, 8)}`,
      organizationId: principal.organizationId,
      assetType: dto.assetType,
      name: dto.name,
      version: dto.version,
      state: 'DRAFT',
      ownerId: principal.principalId,
      history: [{ state: 'DRAFT', actorId: principal.principalId, timestamp: new Date().toISOString() }],
    };
    this.registry.set(item.id, item);
    return item;
  }

  transitionGovernanceState(
    id: string,
    nextState: GovernanceLifecycle,
    principal: ResolvedPrincipal,
  ) {
    const item = this.registry.get(id);
    if (!item) throw new NotFoundException('آیتم حاکمیتی یافت نشد');
    if (nextState === 'PRODUCTION' && (item.lastEvalPassRate ?? 0) < 0.8) {
      throw new BadRequestException(
        'انتقال به وضعیت PRODUCTION نیازمند گذراندن ارزیابی خودکار (حداقل ۸۰٪ قبولی) است',
      );
    }
    item.state = nextState;
    item.history.push({ state: nextState, actorId: principal.principalId, timestamp: new Date().toISOString() });
    this.state.recordAudit({
      actorId: principal.principalId,
      actorType: principal.principalType,
      action: 'AI_GOVERNANCE_STATE_CHANGED',
      resourceType: 'AI_GOVERNANCE',
      resourceId: id,
      status: 'SUCCESS',
      metadata: { nextState },
    });
    return item;
  }

  runEvaluation(
    dto: { datasetName: string; targetAssetId?: string; cases: Array<{ query: string; expectedKeyword: string; actualAnswer: string; latencyMs?: number }> },
    principal: ResolvedPrincipal,
  ) {
    if (!dto.cases?.length) throw new BadRequestException('مجموعه داده ارزیابی خالی است');
    let passed = 0;
    let totalLatency = 0;
    for (const c of dto.cases) {
      if (c.actualAnswer.includes(c.expectedKeyword)) passed += 1;
      totalLatency += c.latencyMs ?? 120;
    }
    const passRate = Number((passed / dto.cases.length).toFixed(2));
    const run: EvaluationRunRecord = {
      id: `eval-${uuid().slice(0, 8)}`,
      organizationId: principal.organizationId,
      datasetName: dto.datasetName,
      targetAssetId: dto.targetAssetId,
      totalCases: dto.cases.length,
      passedCases: passed,
      passRate,
      avgLatencyMs: Math.round(totalLatency / dto.cases.length),
      executedAt: new Date().toISOString(),
    };
    this.evalRuns.unshift(run);
    if (dto.targetAssetId && this.registry.has(dto.targetAssetId)) {
      this.registry.get(dto.targetAssetId)!.lastEvalPassRate = passRate;
    }
    return run;
  }

  listEvaluations(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return this.evalRuns.filter((e) => isSuper || e.organizationId === principal.organizationId);
  }

  submitFeedback(
    dto: { conversationId: string; messageId?: string; type: FeedbackType; comment?: string },
    principal: ResolvedPrincipal,
  ) {
    const fb: FeedbackRecord = {
      id: `fb-${uuid().slice(0, 8)}`,
      organizationId: principal.organizationId,
      userId: principal.principalId,
      conversationId: dto.conversationId,
      messageId: dto.messageId,
      type: dto.type,
      comment: dto.comment,
      createdAt: new Date().toISOString(),
    };
    this.feedbacks.unshift(fb);
    return fb;
  }

  getFeedbackAnalytics(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    const items = this.feedbacks.filter((f) => isSuper || f.organizationId === principal.organizationId);
    const byType: Record<string, number> = {};
    for (const f of items) byType[f.type] = (byType[f.type] ?? 0) + 1;
    return { total: items.length, byType, recent: items.slice(0, 20) };
  }

  recordTrace(trace: Omit<TraceRecord, 'traceId' | 'timestamp'>) {
    this.traces.unshift({
      ...trace,
      traceId: `tr-${uuid().slice(0, 10)}`,
      timestamp: new Date().toISOString(),
    });
    if (this.traces.length > 2000) this.traces.length = 2000;
  }

  getObservabilityMetrics(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    const items = this.traces.filter((t) => isSuper || t.organizationId === principal.organizationId);
    const avgLatencyMs = items.length
      ? Math.round(items.reduce((s, t) => s + t.latencyMs, 0) / items.length)
      : 0;
    return {
      totalTraces: items.length,
      avgLatencyMs,
      blockedCount: items.filter((t) => t.outcome === 'BLOCKED').length,
      errorCount: items.filter((t) => t.outcome === 'ERROR').length,
      recentTraces: items.slice(0, 30),
    };
  }
}
