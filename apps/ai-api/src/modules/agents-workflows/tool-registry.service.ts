import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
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
  timeoutMs?: number;
  allowlistedHosts?: string[];
  enabled: boolean;
}

const UNSAFE_COMMAND_PATTERN = /(\bDROP\s+TABLE\b|\bDELETE\s+FROM\b|\bTRUNCATE\b|\bALTER\s+TABLE\b|\bINSERT\s+INTO\b|\bUPDATE\s+\w+\s+SET\b|;\s*--|\brm\s+-rf\b)/i;
const SSRF_BLOCKED_HOSTS = new Set(['169.254.169.254', 'metadata.google.internal', '0.0.0.0']);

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
      version: '1.1.0',
      transport: 'LOCAL_ADAPTER',
      endpointOrTarget: 'registry:menus',
      accessType: 'READ_ONLY',
      requiredPermissions: ['public:menus:read'],
      requiresApproval: false,
      requiredParams: ['query'],
      enabled: true,
    });

    this.tools.set('tool-system-health', {
      id: 'tool-system-health',
      organizationId: 'default-org',
      name: 'system_health_snapshot',
      description: 'دریافت وضعیت واقعی سلامت سرویس و حافظه',
      owningSystem: 'PLATFORM',
      version: '1.0.0',
      transport: 'LOCAL_ADAPTER',
      endpointOrTarget: 'system:health',
      accessType: 'READ_ONLY',
      requiredPermissions: [],
      requiresApproval: false,
      requiredParams: [],
      enabled: true,
    });
  }

  listTools(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return Array.from(this.tools.values()).filter(
      (t) => isSuper || t.organizationId === principal.organizationId || t.organizationId === 'default-org',
    );
  }

  getToolById(toolId: string): ToolDefinition | undefined {
    return this.tools.get(toolId);
  }

  registerTool(dto: Omit<ToolDefinition, 'id'>, principal: ResolvedPrincipal) {
    if (!dto.name || !dto.endpointOrTarget) {
      throw new BadRequestException('نام ابزار و نشانی هدف الزامی است');
    }
    const tool: ToolDefinition = {
      ...dto,
      id: `tool-${uuid().slice(0, 8)}`,
      organizationId:
        principal.roles.includes('SUPER_ADMIN') && dto.organizationId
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

  async executeTool(
    toolId: string,
    params: Record<string, unknown>,
    principal: ResolvedPrincipal,
    options?: {
      delegationScope?: { authorizedTools: string[]; expiresAt: number; revoked: boolean };
      skipApprovalCheck?: boolean;
    },
  ) {
    const tool = this.tools.get(toolId);
    if (!tool || !tool.enabled) {
      throw new NotFoundException('ابزار یافت نشد یا غیرفعال است');
    }
    if (
      tool.organizationId !== 'default-org' &&
      tool.organizationId !== principal.organizationId &&
      !principal.roles.includes('SUPER_ADMIN')
    ) {
      throw new ForbiddenException('دسترسی به ابزار سازمان دیگر مجاز نیست');
    }
    const delegationScope = options?.delegationScope;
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
    if (tool.accessType === 'WRITE' && tool.requiresApproval && !options?.skipApprovalCheck) {
      throw new ForbiddenException('اجرای ابزارهای نوشتنی نیازمند تایید انسانی در موتور گردش‌کار (Workflow) است');
    }

    const start = Date.now();
    const result = await this.invokeAdapter(tool, params, principal);
    const durationMs = Date.now() - start;

    this.state.recordAudit({
      actorId: principal.principalId,
      actorType: principal.principalType,
      action: 'TOOL_EXECUTED',
      resourceType: 'TOOL_REGISTRY',
      resourceId: tool.id,
      status: 'SUCCESS',
      metadata: { toolName: tool.name, transport: tool.transport, durationMs },
    });

    return {
      toolId: tool.id,
      toolName: tool.name,
      transport: tool.transport,
      executedAt: new Date().toISOString(),
      durationMs,
      result,
    };
  }

  private async invokeAdapter(
    tool: ToolDefinition,
    params: Record<string, unknown>,
    principal: ResolvedPrincipal,
  ): Promise<Record<string, unknown>> {
    switch (tool.transport) {
      case 'LOCAL_ADAPTER':
        return this.executeLocalAdapter(tool, params, principal);
      case 'INTERNAL_REST':
        return this.executeRestAdapter(tool, params);
      case 'DATABASE_ADAPTER':
        return this.executeDatabaseAdapter(tool, params);
      case 'MCP_SERVER':
        return this.executeMcpAdapter(tool, params);
      default:
        throw new BadRequestException(`نوع آداپتور پشتیبانی نمی‌شود: ${String(tool.transport)}`);
    }
  }

  private executeLocalAdapter(
    tool: ToolDefinition,
    params: Record<string, unknown>,
    principal: ResolvedPrincipal,
  ): Record<string, unknown> {
    if (tool.endpointOrTarget === 'registry:menus') {
      const q = String(params.query ?? '').toLowerCase();
      const isSuper = principal.roles.includes('SUPER_ADMIN');
      const isAdmin = isSuper || principal.roles.includes('ADMIN');
      const matched = Array.from(this.state.menus.values())
        .filter((m) => m.isActive)
        .filter((m) => isSuper || m.organizationId === principal.organizationId)
        .filter((m) => {
          const app = this.state.applications.get(m.applicationCode);
          if (principal.isAnonymous) {
            return m.isPublic && (!app || (app.isActive && app.publicAccessEnabled));
          }
          if (app && !app.isActive) return false;
          const appAllowed =
            isAdmin ||
            m.applicationCode === 'GLOBAL' ||
            principal.allowedApplications.includes('*') ||
            principal.allowedApplications.includes(m.applicationCode);
          if (!appAllowed) return false;
          if (m.requiredPermission && !isAdmin && !principal.permissions.includes(m.requiredPermission)) {
            return false;
          }
          return true;
        })
        .filter(
          (m) =>
            !q ||
            m.title.toLowerCase().includes(q) ||
            m.description.toLowerCase().includes(q) ||
            m.keywordsFa.some((k) => q.includes(k.toLowerCase()) || k.toLowerCase().includes(q)),
        )
        .slice(0, 10)
        .map((m) => ({
          code: m.code,
          title: m.title,
          applicationCode: m.applicationCode,
          route: m.route,
        }));
      return { status: 'OK', count: matched.length, menus: matched };
    }

    if (tool.endpointOrTarget === 'system:health') {
      const mem = process.memoryUsage();
      return {
        status: 'OK',
        uptimeSeconds: Math.round(process.uptime()),
        rssMb: Math.round(mem.rss / 1024 / 1024),
        setupCompleted: this.state.identityConfig.setupCompleted,
        activeProviderAttached: Boolean(this.state.getProvider()),
      };
    }

    throw new BadRequestException(`هندلر محلی برای «${tool.endpointOrTarget}» ثبت نشده است`);
  }

  private async executeRestAdapter(
    tool: ToolDefinition,
    params: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(tool.endpointOrTarget);
    } catch {
      throw new BadRequestException('نشانی REST ابزار معتبر نیست');
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      throw new ForbiddenException('فقط پروتکل HTTP/HTTPS برای ابزارهای REST مجاز است');
    }
    if (SSRF_BLOCKED_HOSTS.has(parsedUrl.hostname)) {
      throw new ForbiddenException('نشانی هدف به دلیل محافظت SSRF مسدود شد');
    }
    if (tool.allowlistedHosts?.length && !tool.allowlistedHosts.includes(parsedUrl.hostname)) {
      throw new ForbiddenException(`میزبان ${parsedUrl.hostname} در فهرست مجاز ابزار نیست`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), tool.timeoutMs ?? 8000);
    try {
      const method = tool.accessType === 'READ_ONLY' && params.method !== 'POST' ? 'GET' : 'POST';
      const resp = await fetch(parsedUrl.toString(), {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify(params) : undefined,
        signal: controller.signal,
      });
      const text = await resp.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // plain text response
      }
      if (!resp.ok) {
        throw new BadGatewayException(`خطای سرویس بیرونی (${resp.status})`);
      }
      return { status: 'OK', httpStatus: resp.status, data: parsed };
    } finally {
      clearTimeout(timer);
    }
  }

  private async executeDatabaseAdapter(
    tool: ToolDefinition,
    params: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const provider = this.state.getProvider();
    if (!provider) {
      throw new BadRequestException('هیچ اتصال پایگاه‌داده‌ای برای اجرای ابزار دیتابیس فعال نیست');
    }
    const sql = String(params.sql ?? tool.endpointOrTarget).trim();
    if (!/^SELECT\s+/i.test(sql) || UNSAFE_COMMAND_PATTERN.test(sql)) {
      throw new ForbiddenException('فقط کوئری‌های خواندنی SELECT در آداپتور پایگاه‌داده مجاز هستند');
    }
    const values = Array.isArray(params.values) ? params.values : [];
    const res = await provider.query(sql, values);
    return { status: 'OK', rowCount: res.rowCount, rows: res.rows.slice(0, 100) };
  }

  private async executeMcpAdapter(
    tool: ToolDefinition,
    params: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), tool.timeoutMs ?? 10000);
    try {
      const resp = await fetch(tool.endpointOrTarget, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: uuid(),
          method: 'tools/call',
          params: { name: tool.name, arguments: params },
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new BadGatewayException(`سرور MCP پاسخ خطا برگرداند (${resp.status})`);
      }
      const data = (await resp.json()) as Record<string, unknown>;
      return { status: 'OK', mcpResult: data.result ?? data };
    } finally {
      clearTimeout(timer);
    }
  }
}
