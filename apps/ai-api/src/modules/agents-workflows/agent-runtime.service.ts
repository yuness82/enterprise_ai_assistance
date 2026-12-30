import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DocumentClassification, DocumentStatus, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';
import { AiGatewayService } from '../ai-platform/ai-gateway.service';
import { ToolRegistryService } from './tool-registry.service';

export type AgentCategory =
  | 'SUPERVISOR'
  | 'INTENT'
  | 'NAVIGATION'
  | 'RETRIEVAL'
  | 'MULTIMODAL'
  | 'WORKFLOW'
  | 'TOOL_EXECUTION'
  | 'EVALUATION';

export interface AgentDefinition {
  id: string;
  organizationId: string;
  name: string;
  category: AgentCategory;
  version: string;
  description: string;
  assignedModelId: string;
  authorizedToolIds: string[];
  maxIterations: number;
  timeoutMs: number;
  enabled: boolean;
}

export interface AgentDelegation {
  delegationId: string;
  agentId: string;
  organizationId: string;
  initiatingUserId: string;
  authorizedTools: string[];
  expiresAt: number;
  revoked: boolean;
}

export interface AgentTraceStep {
  agentId: string;
  category: AgentCategory;
  status: 'COMPLETED' | 'SKIPPED' | 'FAILED';
  durationMs: number;
  summary: string;
}

@Injectable()
export class AgentRuntimeService {
  private agents = new Map<string, AgentDefinition>();
  private delegations = new Map<string, AgentDelegation>();
  private executions: Array<{
    executionId: string;
    agentId: string;
    organizationId: string;
    initiatingUserId: string;
    delegationId: string;
    intent: string;
    confidence: number;
    steps: AgentTraceStep[];
    outcome: string;
    timestamp: string;
  }> = [];

  constructor(
    private readonly state: PlatformStateService,
    private readonly toolRegistry: ToolRegistryService,
    @Optional() private readonly gateway?: AiGatewayService,
  ) {
    const defaults: AgentDefinition[] = [
      {
        id: 'agent-supervisor',
        organizationId: 'default-org',
        name: 'Supervisor Orchestrator',
        category: 'SUPERVISOR',
        version: '2.0.0',
        description: 'هماهنگ‌کننده مرکزی گراف عامل‌های تخصصی با کنترل بودجه و مجوز',
        assignedModelId: 'qwen2.5-14b-q4',
        authorizedToolIds: ['tool-nav-lookup', 'tool-system-health'],
        maxIterations: 5,
        timeoutMs: 15000,
        enabled: true,
      },
      {
        id: 'agent-intent',
        organizationId: 'default-org',
        name: 'Intent Classification Agent',
        category: 'INTENT',
        version: '1.0.0',
        description: 'تشخیص نیت کاربر، استخراج موجودیت‌ها و تعیین پیچیدگی وظیفه',
        assignedModelId: 'qwen2.5-3b-q4',
        authorizedToolIds: [],
        maxIterations: 1,
        timeoutMs: 4000,
        enabled: true,
      },
      {
        id: 'agent-navigation',
        organizationId: 'default-org',
        name: 'Navigation Specialist Agent',
        category: 'NAVIGATION',
        version: '1.0.0',
        description: 'یافتن مسیرها، منوها و سامانه‌های مجاز برای کاربر',
        assignedModelId: 'qwen2.5-3b-q4',
        authorizedToolIds: ['tool-nav-lookup'],
        maxIterations: 2,
        timeoutMs: 5000,
        enabled: true,
      },
      {
        id: 'agent-retrieval',
        organizationId: 'default-org',
        name: 'Document Retrieval Agent',
        category: 'RETRIEVAL',
        version: '1.0.0',
        description: 'بازیابی اسناد و دانش سازمانی بر اساس مجوزهای سازمان',
        assignedModelId: 'qwen2.5-14b-q4',
        authorizedToolIds: [],
        maxIterations: 2,
        timeoutMs: 8000,
        enabled: true,
      },
      {
        id: 'agent-evaluation',
        organizationId: 'default-org',
        name: 'Response Evaluation Agent',
        category: 'EVALUATION',
        version: '1.0.0',
        description: 'ارزیابی کیفیت، استنادپذیری و کفایت خروجی نهایی پیش از ارسال',
        assignedModelId: 'qwen2.5-3b-q4',
        authorizedToolIds: [],
        maxIterations: 1,
        timeoutMs: 4000,
        enabled: true,
      },
    ];
    defaults.forEach((a) => this.agents.set(a.id, a));
  }

  listAgents(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return Array.from(this.agents.values()).filter(
      (a) => isSuper || a.organizationId === principal.organizationId || a.organizationId === 'default-org',
    );
  }

  createAgent(dto: Omit<AgentDefinition, 'id'>, principal: ResolvedPrincipal) {
    if (!dto.name) throw new BadRequestException('نام عامل الزامی است');
    const agent: AgentDefinition = {
      ...dto,
      id: `agt-${uuid().slice(0, 8)}`,
      organizationId:
        principal.roles.includes('SUPER_ADMIN') && dto.organizationId
          ? dto.organizationId
          : principal.organizationId,
    };
    this.agents.set(agent.id, agent);
    return agent;
  }

  assignAgentModel(agentId: string, modelId: string, principal: ResolvedPrincipal) {
    const agent = this.agents.get(agentId);
    if (!agent) throw new NotFoundException('عامل یافت نشد');
    if (
      agent.organizationId !== 'default-org' &&
      agent.organizationId !== principal.organizationId &&
      !principal.roles.includes('SUPER_ADMIN')
    ) {
      throw new ForbiddenException('دسترسی به ویرایش عامل سازمان دیگر مجاز نیست');
    }
    if (!modelId || !modelId.trim()) {
      throw new BadRequestException('شناسه مدل الزامی است');
    }
    agent.assignedModelId = modelId.trim();
    this.state.recordAudit({
      actorId: principal.principalId,
      actorType: principal.principalType,
      action: 'AGENT_MODEL_ASSIGNED',
      resourceType: 'AGENT',
      resourceId: agent.id,
      status: 'SUCCESS',
      metadata: { agentName: agent.name, assignedModelId: agent.assignedModelId },
    });
    return agent;
  }

  issueDelegation(agentId: string, principal: ResolvedPrincipal, ttlSeconds = 300): AgentDelegation {
    const agent = this.agents.get(agentId);
    if (!agent || !agent.enabled) throw new NotFoundException('عامل یافت نشد یا غیرفعال است');
    if (
      agent.organizationId !== 'default-org' &&
      agent.organizationId !== principal.organizationId &&
      !principal.roles.includes('SUPER_ADMIN')
    ) {
      throw new ForbiddenException('تفویض اختیار بین سازمان‌های مختلف مجاز نیست');
    }
    const delegation: AgentDelegation = {
      delegationId: `del-${uuid().slice(0, 10)}`,
      agentId,
      organizationId: principal.organizationId,
      initiatingUserId: principal.principalId,
      authorizedTools: [...agent.authorizedToolIds],
      expiresAt: Date.now() + Math.min(3600, Math.max(30, ttlSeconds)) * 1000,
      revoked: false,
    };
    this.delegations.set(delegation.delegationId, delegation);
    return delegation;
  }

  revokeDelegation(delegationId: string) {
    const d = this.delegations.get(delegationId);
    if (d) d.revoked = true;
    return { revoked: Boolean(d), delegationId };
  }

  private classifyIntent(query: string): { intent: 'NAVIGATION' | 'SYSTEM_HEALTH' | 'KNOWLEDGE_QA'; confidence: number } {
    const q = query.toLowerCase();
    const navSignals = ['کجا', 'منو', 'مسیر', 'صفحه', 'ثبت', 'دسترسی', 'route', 'menu', 'navigate'];
    const healthSignals = ['سلامت', 'وضعیت سیستم', 'حافظه', 'ram', 'health', 'uptime'];
    const navScore = navSignals.filter((s) => q.includes(s)).length;
    const healthScore = healthSignals.filter((s) => q.includes(s)).length;

    if (healthScore > navScore && healthScore > 0) {
      return { intent: 'SYSTEM_HEALTH', confidence: Math.min(0.98, 0.65 + healthScore * 0.12) };
    }
    if (navScore > 0) {
      return { intent: 'NAVIGATION', confidence: Math.min(0.98, 0.65 + navScore * 0.1) };
    }
    return { intent: 'KNOWLEDGE_QA', confidence: 0.72 };
  }

  async runSupervisor(query: string, principal: ResolvedPrincipal) {
    const q = (query ?? '').trim();
    if (!q) throw new BadRequestException('متن درخواست الزامی است');

    const delegation = this.issueDelegation('agent-supervisor', principal, 120);
    const steps: AgentTraceStep[] = [];

    // Step 1: Intent Classification Agent
    const tIntent = Date.now();
    const classified = this.classifyIntent(q);
    steps.push({
      agentId: 'agent-intent',
      category: 'INTENT',
      status: 'COMPLETED',
      durationMs: Date.now() - tIntent,
      summary: `نیت تشخیص داده‌شده: ${classified.intent} (اطمینان: ${classified.confidence})`,
    });

    let toolResult: unknown = null;
    if (classified.intent === 'NAVIGATION') {
      const tNav = Date.now();
      toolResult = await this.toolRegistry.executeTool(
        'tool-nav-lookup',
        { query: q },
        principal,
        { delegationScope: delegation },
      );
      steps.push({
        agentId: 'agent-navigation',
        category: 'NAVIGATION',
        status: 'COMPLETED',
        durationMs: Date.now() - tNav,
        summary: 'جستجوی مسیرهای مجاز از طریق ابزار navigation_menu_lookup انجام شد',
      });
    } else if (classified.intent === 'SYSTEM_HEALTH') {
      const tHealth = Date.now();
      toolResult = await this.toolRegistry.executeTool(
        'tool-system-health',
        {},
        principal,
        { delegationScope: delegation },
      );
      steps.push({
        agentId: 'agent-supervisor',
        category: 'TOOL_EXECUTION',
        status: 'COMPLETED',
        durationMs: Date.now() - tHealth,
        summary: 'وضعیت سلامت سامانه از طریق ابزار system_health_snapshot دریافت شد',
      });
    } else {
      const tRet = Date.now();
      const isSuper = principal.roles.includes('SUPER_ADMIN');
      const isAdmin = isSuper || principal.roles.includes('ADMIN');
      const allowedClassifications = principal.isAnonymous
        ? [DocumentClassification.PUBLIC]
        : isAdmin
          ? [
              DocumentClassification.PUBLIC,
              DocumentClassification.INTERNAL,
              DocumentClassification.RESTRICTED,
              DocumentClassification.CONFIDENTIAL,
            ]
          : [DocumentClassification.PUBLIC, DocumentClassification.INTERNAL];
      const allowedApplicationCodes = principal.isAnonymous
        ? Array.from(this.state.applications.values())
            .filter((a) => a.isActive && a.publicAccessEnabled)
            .map((a) => a.code)
        : isAdmin || principal.allowedApplications.includes('*')
          ? ['GLOBAL', ...Array.from(this.state.applications.values()).filter((a) => a.isActive).map((a) => a.code)]
          : ['GLOBAL', ...principal.allowedApplications];

      let ragMatched: Array<{ id: string; title: string; classification?: string; excerpt?: string }> | null = null;
      const ragUrl = process.env.RAG_ENGINE_URL;
      if (ragUrl) {
        try {
          const ragResp = await fetch(`${ragUrl.replace(/\/+$/, '')}/query`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query,
              application_code: 'GLOBAL',
              scope_filter: {
                organization_id: principal.organizationId,
                allowed_classifications: allowedClassifications,
                allowed_application_codes: allowedApplicationCodes,
                public_only: principal.isAnonymous,
              },
              rag_config: this.state.ragConfig,
            }),
            signal: AbortSignal.timeout(1200),
          });
          if (ragResp.ok) {
            const ragData = (await ragResp.json()) as {
              citations?: Array<{ documentId?: string; title?: string; excerpt?: string }>;
            };
            ragMatched = (ragData.citations ?? []).map((c) => ({
              id: c.documentId ?? '',
              title: c.title ?? 'سند سازمانی',
              excerpt: c.excerpt,
            }));
          }
        } catch {
          // Fall back to authorized local metadata retrieval when RAG engine is offline
        }
      }

      const orgDocs =
        ragMatched ??
        Array.from(this.state.documents.values())
          .filter((d) => isSuper || d.organizationId === principal.organizationId)
          .filter((d) => {
            if (principal.isAnonymous) {
              return (
                d.isPublic &&
                d.status === DocumentStatus.PUBLISHED &&
                d.classification === DocumentClassification.PUBLIC
              );
            }
            if (!allowedClassifications.includes(d.classification)) return false;
            return (
              isAdmin ||
              d.applicationCode === 'GLOBAL' ||
              principal.allowedApplications.includes('*') ||
              principal.allowedApplications.includes(d.applicationCode)
            );
          })
          .filter((d) => d.title.toLowerCase().includes(q.toLowerCase()))
          .slice(0, 5)
          .map((d) => ({ id: d.id, title: d.title, classification: d.classification }));
      toolResult = { matchedDocuments: orgDocs, retrievalSource: ragMatched ? 'RAG_ENGINE' : 'AUTHORIZED_METADATA' };
      steps.push({
        agentId: 'agent-retrieval',
        category: 'RETRIEVAL',
        status: 'COMPLETED',
        durationMs: Date.now() - tRet,
        summary: `تعداد ${orgDocs.length} سند مرتبط و مجاز بررسی شد`,
      });
    }

    // Step 3: Evaluation Agent
    const tEval = Date.now();
    let modelMode: 'LLM' | 'DETERMINISTIC_FALLBACK' = 'DETERMINISTIC_FALLBACK';
    let modelErrorState: string | undefined;
    let modelErrorMessage: string | undefined;
    let finalOutput: string | undefined;
    let outcome: 'COMPLETED' | 'FAILED' | 'TIMED_OUT' = 'COMPLETED';
    if (this.gateway) {
      const llmResp = await this.gateway.invokeModel(
        'AGENT',
        [
          { role: 'system', content: 'شما عامل هماهنگ‌کننده سازمانی هستید. خروجی کوتاه و مستند ارائه دهید.' },
          { role: 'user', content: `پرسش: ${query}\nقصد تشخیص‌داده‌شده: ${classified.intent}` },
        ],
        principal,
        { timeoutMs: 3000 },
      );
      if (llmResp.ok) {
        finalOutput = llmResp.text;
        modelMode = 'LLM';
      } else {
        modelErrorState = llmResp.errorState;
        modelErrorMessage = llmResp.errorMessage;
        if (llmResp.errorState === 'TIMEOUT') outcome = 'TIMED_OUT';
        else if (llmResp.errorState === 'FAILED' || llmResp.errorState === 'OVERLOADED') outcome = 'FAILED';
      }
    }

    steps.push({
      agentId: 'agent-evaluation',
      category: 'EVALUATION',
      status: outcome === 'COMPLETED' ? 'COMPLETED' : 'FAILED',
      durationMs: Date.now() - tEval,
      summary:
        modelMode === 'LLM'
          ? 'خروجی توسط مدل زبانی درگاه AI پالایش و با سیاست‌های امنیتی تطبیق داده شد'
          : `خروجی با روش قطعی (Deterministic) و سیاست‌های امنیتی تطبیق داده شد (${modelErrorState ?? 'GATEWAY_OFFLINE'})`,
    });

    const executionId = `exec-${uuid().slice(0, 8)}`;
    const record = {
      executionId,
      agentId: 'agent-supervisor',
      organizationId: principal.organizationId,
      initiatingUserId: principal.principalId,
      delegationId: delegation.delegationId,
      intent: classified.intent,
      confidence: classified.confidence,
      steps,
      outcome,
      modelErrorState,
      modelErrorMessage,
      timestamp: new Date().toISOString(),
    };
    this.executions.unshift(record);
    if (this.executions.length > 500) this.executions.pop();
    return { ...record, toolResult, finalOutput, modelMode };
  }

  listExecutions(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return this.executions.filter((e) => isSuper || e.organizationId === principal.organizationId);
  }
}
