import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';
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
    outcome: string;
    timestamp: string;
  }> = [];

  constructor(
    private readonly state: PlatformStateService,
    private readonly toolRegistry: ToolRegistryService,
  ) {
    this.agents.set('agent-supervisor', {
      id: 'agent-supervisor',
      organizationId: 'default-org',
      name: 'Supervisor Orchestrator',
      category: 'SUPERVISOR',
      version: '1.0.0',
      description: 'مسئول تشخیص نیت کاربر و مسیریابی به عامل تخصصی یا منطق قطعی',
      assignedModelId: 'qwen2.5-14b-q4',
      authorizedToolIds: ['tool-nav-lookup'],
      maxIterations: 5,
      timeoutMs: 15000,
      enabled: true,
    });
  }

  listAgents(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return Array.from(this.agents.values()).filter(
      (a) => isSuper || a.organizationId === principal.organizationId,
    );
  }

  createAgent(dto: Omit<AgentDefinition, 'id'>, principal: ResolvedPrincipal) {
    if (!dto.name) throw new BadRequestException('نام عامل الزامی است');
    const agent: AgentDefinition = {
      ...dto,
      id: `agt-${uuid().slice(0, 8)}`,
      organizationId: principal.roles.includes('SUPER_ADMIN') && dto.organizationId
        ? dto.organizationId
        : principal.organizationId,
    };
    this.agents.set(agent.id, agent);
    return agent;
  }

  issueDelegation(agentId: string, principal: ResolvedPrincipal, ttlSeconds = 300): AgentDelegation {
    const agent = this.agents.get(agentId);
    if (!agent || !agent.enabled) throw new NotFoundException('عامل یافت نشد یا غیرفعال است');
    if (agent.organizationId !== principal.organizationId && !principal.roles.includes('SUPER_ADMIN')) {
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

  runSupervisor(query: string, principal: ResolvedPrincipal) {
    const q = (query ?? '').trim();
    if (!q) throw new BadRequestException('متن درخواست الزامی است');

    const delegation = this.issueDelegation('agent-supervisor', principal, 120);
    const isNavigationIntent = /کجا|منو|مسیر|صفحه|ثبت|دسترسی/.test(q);
    const intent = isNavigationIntent ? 'NAVIGATION' : 'KNOWLEDGE_QA';

    let toolResult: unknown = null;
    if (isNavigationIntent) {
      toolResult = this.toolRegistry.executeTool(
        'tool-nav-lookup',
        { query: q },
        principal,
        delegation,
      );
    }

    const executionId = `exec-${uuid().slice(0, 8)}`;
    const record = {
      executionId,
      agentId: 'agent-supervisor',
      organizationId: principal.organizationId,
      initiatingUserId: principal.principalId,
      delegationId: delegation.delegationId,
      intent,
      outcome: 'COMPLETED',
      timestamp: new Date().toISOString(),
    };
    this.executions.unshift(record);
    return { ...record, toolResult };
  }

  listExecutions(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return this.executions.filter((e) => isSuper || e.organizationId === principal.organizationId);
  }
}
