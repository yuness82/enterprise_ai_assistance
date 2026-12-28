import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';

export type ToolTransportType = 'INTERNAL_REST' | 'DATABASE_ADAPTER' | 'MCP_SERVER' | 'LOCAL_ADAPTER';

export interface ToolDefinition {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  owningSystem: string;
  version: string;
  transport: ToolTransportType;
  endpointOrTarget: string;
  accessType: 'READ_ONLY' | 'WRITE';
  requiredPermissions: string[];
  requiresApproval: boolean;
  requiredParams: string[];
  enabled: boolean;
}

const UNSAFE_COMMAND_PATTERN = /(\bDROP\s+TABLE\b|\bDELETE\s+FROM\b|\bTRUNCATE\b|;\s*--|\brm\s+-rf\b)/i;

@Injectable()
export class ToolRegistryService {
  private tools = new Map<string, ToolDefinition>();

  constructor(private readonly state: PlatformStateService) {
    this.tools.set('tool-nav-lookup', {
      id: 'tool-nav-lookup',
      organizationId: 'default-org',
      name: 'navigation_menu_lookup',
      description: 'جستجوی قطعی مسیرها و منوهای مجاز سامانه‌های سازمانی',
      owningSystem: 'REGISTRY',
      version: '1.0.0',
      transport: 'LOCAL_ADAPTER',
      endpointOrTarget: 'registry:menus',
      accessType: 'READ_ONLY',
      requiredPermissions: ['public:menus:read'],
      requiresApproval: false,
      requiredParams: ['query'],
      enabled: true,
    });
  }

  listTools(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return Array.from(this.tools.values()).filter(
      (t) => isSuper || t.organizationId === principal.organizationId,
    );
  }

  registerTool(dto: Omit<ToolDefinition, 'id'>, principal: ResolvedPrincipal) {
    if (!dto.name || !dto.endpointOrTarget) {
      throw new BadRequestException('نام ابزار و نشانی هدف الزامی است');
    }
    const tool: ToolDefinition = {
      ...dto,
      id: `tool-${uuid().slice(0, 8)}`,
      organizationId: principal.roles.includes('SUPER_ADMIN') && dto.organizationId
        ? dto.organizationId
        : principal.organizationId,
    };
    this.tools.set(tool.id, tool);
    this.state.recordAudit({
      actorId: principal.principalId,
      actorType: principal.principalType,
      action: 'TOOL_REGISTERED',
      resourceType: 'TOOL_REGISTRY',
      resourceId: tool.id,
      status: 'SUCCESS',
      metadata: { name: tool.name, transport: tool.transport, accessType: tool.accessType },
    });
    return tool;
  }

  executeTool(
    toolId: string,
    params: Record<string, unknown>,
    principal: ResolvedPrincipal,
    delegationScope?: { authorizedTools: string[]; expiresAt: number; revoked: boolean },
  ) {
    const tool = this.tools.get(toolId);
    if (!tool || !tool.enabled) {
      throw new NotFoundException('ابزار یافت نشد یا غیرفعال است');
    }
    if (tool.organizationId !== principal.organizationId && !principal.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('دسترسی به ابزار سازمان دیگر مجاز نیست');
    }
    if (delegationScope) {
      if (delegationScope.revoked || delegationScope.expiresAt < Date.now()) {
        throw new ForbiddenException('تفویض اختیار عامل منقضی یا لغو شده است');
      }
      if (!delegationScope.authorizedTools.includes(tool.id) && !delegationScope.authorizedTools.includes(tool.name)) {
        throw new ForbiddenException(`عامل مجوز اجرای ابزار ${tool.name} را ندارد`);
      }
    }
    const hasPerms = tool.requiredPermissions.every((p) => principal.permissions.includes(p));
    if (!hasPerms) {
      throw new ForbiddenException('کاربر مجوز اجرای این ابزار را ندارد');
    }
    for (const reqKey of tool.requiredParams) {
      if (params[reqKey] === undefined || params[reqKey] === null || params[reqKey] === '') {
        throw new BadRequestException(`پارامتر الزامی «${reqKey}» ارسال نشده است`);
      }
    }
    const serialized = JSON.stringify(params);
    if (UNSAFE_COMMAND_PATTERN.test(serialized)) {
      this.state.recordAudit({
        actorId: principal.principalId,
        actorType: principal.principalType,
        action: 'UNSAFE_TOOL_INPUT_BLOCKED',
        resourceType: 'TOOL_REGISTRY',
        resourceId: tool.id,
        status: 'DENIED',
      });
      throw new ForbiddenException('ورودی ابزار شامل دستور غیرمجاز SQL یا سیستمی است و مسدود شد');
    }
    if (tool.accessType === 'WRITE' && tool.requiresApproval) {
      throw new ForbiddenException('اجرای ابزارهای نوشتنی نیازمند تایید انسانی در موتور گردش‌کار (Workflow) است');
    }

    this.state.recordAudit({
      actorId: principal.principalId,
      actorType: principal.principalType,
      action: 'TOOL_EXECUTED',
      resourceType: 'TOOL_REGISTRY',
      resourceId: tool.id,
      status: 'SUCCESS',
      metadata: { toolName: tool.name, transport: tool.transport },
    });

    return {
      toolId: tool.id,
      toolName: tool.name,
      transport: tool.transport,
      executedAt: new Date().toISOString(),
      result: { status: 'OK', echoParams: params },
    };
  }
}
