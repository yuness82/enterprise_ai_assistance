import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { createHash } from 'crypto';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';
import { ToolRegistryService } from './tool-registry.service';

export type WorkflowInstanceStatus =
  | 'VALIDATING'
  | 'PREPARED'
  | 'AWAITING_APPROVAL'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'EXECUTING'
  | 'EXECUTED'
  | 'FAILED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'REQUIRES_RECOVERY'
  | 'CANCELLED';

export interface WorkflowInstance {
  id: string;
  organizationId: string;
  workflowCode: string;
  title: string;
  initiatingUserId: string;
  toolId?: string;
  payload: Record<string, unknown>;
  approvalPayloadHash: string;
  idempotencyKey?: string;
  requiresApproval: boolean;
  status: WorkflowInstanceStatus;
  approvedBy?: string;
  executionResult?: unknown;
  executionError?: string;
  expiresAt?: string;
  events: Array<{ status: WorkflowInstanceStatus; actorId: string; note?: string; timestamp: string }>;
  createdAt: string;
}

@Injectable()
export class WorkflowEngineService {
  private instances = new Map<string, WorkflowInstance>();

  constructor(
    private readonly state: PlatformStateService,
    private readonly tools: ToolRegistryService,
  ) {}

  listInstances(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return Array.from(this.instances.values()).filter(
      (w) => isSuper || w.organizationId === principal.organizationId,
    );
  }

  prepareWorkflow(
    dto: {
      workflowCode: string;
      title: string;
      toolId?: string;
      payload: Record<string, unknown>;
      requiresApproval?: boolean;
      idempotencyKey?: string;
      ttlSeconds?: number;
    },
    principal: ResolvedPrincipal,
  ) {
    if (dto.idempotencyKey) {
      const existing = Array.from(this.instances.values()).find(
        (w) =>
          w.organizationId === principal.organizationId &&
          w.idempotencyKey === dto.idempotencyKey,
      );
      if (existing) return existing;
    }

    const payload = dto.payload ?? {};
    const approvalPayloadHash = createHash('sha256')
      .update(JSON.stringify({ workflowCode: dto.workflowCode, toolId: dto.toolId ?? null, payload }))
      .digest('hex');

    const requiresApproval = dto.requiresApproval ?? true;
    const status: WorkflowInstanceStatus = requiresApproval ? 'AWAITING_APPROVAL' : 'PREPARED';
    const instance: WorkflowInstance = {
      id: `wf-${uuid().slice(0, 8)}`,
      organizationId: principal.organizationId,
      workflowCode: dto.workflowCode,
      title: dto.title,
      initiatingUserId: principal.principalId,
      toolId: dto.toolId,
      payload,
      approvalPayloadHash,
      idempotencyKey: dto.idempotencyKey,
      requiresApproval,
      status,
      expiresAt: dto.ttlSeconds ? new Date(Date.now() + dto.ttlSeconds * 1000).toISOString() : undefined,
      events: [
        {
          status,
          actorId: principal.principalId,
          note: 'عملیات آماده شد و در انتظار تایید است',
          timestamp: new Date().toISOString(),
        },
      ],
      createdAt: new Date().toISOString(),
    };
    this.instances.set(instance.id, instance);
    return instance;
  }

  async approveAndExecute(
    instanceId: string,
    decision: 'APPROVE' | 'REJECT',
    note: string | undefined,
    principal: ResolvedPrincipal,
  ) {
    const wf = this.instances.get(instanceId);
    if (!wf) throw new NotFoundException('فرآیند یافت نشد');
    if (wf.organizationId !== principal.organizationId && !principal.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('دسترسی غیرمجاز');
    }
    if (wf.status !== 'AWAITING_APPROVAL' && wf.status !== 'PENDING_APPROVAL' && wf.status !== 'PREPARED') {
      throw new BadRequestException(`فرآیند در وضعیت ${wf.status} قابل تایید مجدد نیست`);
    }
    if (wf.expiresAt && new Date(wf.expiresAt).getTime() <= Date.now()) {
      wf.status = 'EXPIRED';
      wf.events.push({
        status: 'EXPIRED',
        actorId: principal.principalId,
        note: 'مهلت تایید فرآیند به پایان رسید',
        timestamp: new Date().toISOString(),
      });
      throw new BadRequestException('مهلت تایید این فرآیند منقضی شده است');
    }

    if (decision === 'REJECT') {
      wf.status = 'REJECTED';
      wf.events.push({
        status: 'REJECTED',
        actorId: principal.principalId,
        note: note ?? 'درخواست رد شد',
        timestamp: new Date().toISOString(),
      });
      this.recordWorkflowAudit(wf, principal, 'SUCCESS');
      return wf;
    }

    const currentHash = createHash('sha256')
      .update(JSON.stringify({ workflowCode: wf.workflowCode, toolId: wf.toolId ?? null, payload: wf.payload }))
      .digest('hex');
    if (currentHash !== wf.approvalPayloadHash) {
      throw new ForbiddenException('پارامترهای عملیات پس از آماده‌سازی تغییر کرده‌اند و تایید نامعتبر است');
    }

    wf.approvedBy = principal.principalId;
    wf.status = 'APPROVED';
    wf.events.push({
      status: 'APPROVED',
      actorId: principal.principalId,
      note: note ?? 'تایید انسانی ثبت شد',
      timestamp: new Date().toISOString(),
    });

    await this.executeWorkflowInstance(wf, principal);
    return wf;
  }

  async retryWorkflow(instanceId: string, principal: ResolvedPrincipal) {
    const wf = this.instances.get(instanceId);
    if (!wf) throw new NotFoundException('فرآیند یافت نشد');
    if (wf.organizationId !== principal.organizationId && !principal.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('دسترسی غیرمجاز');
    }
    if (wf.status !== 'FAILED') {
      throw new BadRequestException('فقط فرآیندهای ناموفق قابل تلاش مجدد هستند');
    }
    await this.executeWorkflowInstance(wf, principal);
    return wf;
  }

  cancelWorkflow(instanceId: string, principal: ResolvedPrincipal) {
    const wf = this.instances.get(instanceId);
    if (!wf) throw new NotFoundException('فرآیند یافت نشد');
    if (wf.organizationId !== principal.organizationId && !principal.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('دسترسی غیرمجاز');
    }
    if (wf.status === 'EXECUTED' || wf.status === 'CANCELLED') {
      throw new BadRequestException(`فرآیند در وضعیت ${wf.status} قابل لغو نیست`);
    }
    wf.status = 'CANCELLED';
    wf.events.push({
      status: 'CANCELLED',
      actorId: principal.principalId,
      note: 'لغو توسط کاربر مجاز',
      timestamp: new Date().toISOString(),
    });
    this.recordWorkflowAudit(wf, principal, 'SUCCESS');
    return wf;
  }

  private async executeWorkflowInstance(wf: WorkflowInstance, principal: ResolvedPrincipal) {
    wf.status = 'EXECUTING';
    wf.events.push({
      status: 'EXECUTING',
      actorId: principal.principalId,
      note: 'شروع اجرای عملیات تاییدشده',
      timestamp: new Date().toISOString(),
    });

    try {
      if (wf.toolId) {
        wf.executionResult = await this.tools.executeTool(wf.toolId, wf.payload, principal, {
          skipApprovalCheck: true,
        });
      } else {
        wf.executionResult = {
          workflowCode: wf.workflowCode,
          validatedPayloadKeys: Object.keys(wf.payload),
          completedAt: new Date().toISOString(),
        };
      }
      wf.executionError = undefined;
      wf.status = 'EXECUTED';
      wf.events.push({
        status: 'EXECUTED',
        actorId: principal.principalId,
        note: 'عملیات با موفقیت اجرا شد',
        timestamp: new Date().toISOString(),
      });
      this.recordWorkflowAudit(wf, principal, 'SUCCESS');
    } catch (err) {
      wf.executionError = err instanceof Error ? err.message : 'خطا در اجرای فرآیند';
      wf.status = 'FAILED';
      wf.events.push({
        status: 'FAILED',
        actorId: principal.principalId,
        note: wf.executionError,
        timestamp: new Date().toISOString(),
      });
      this.recordWorkflowAudit(wf, principal, 'ERROR');
    }
  }

  private recordWorkflowAudit(
    wf: WorkflowInstance,
    principal: ResolvedPrincipal,
    status: 'SUCCESS' | 'ERROR',
  ) {
    this.state.recordAudit({
      actorId: principal.principalId,
      actorType: principal.principalType,
      action: `WORKFLOW_${wf.status}`,
      resourceType: 'WORKFLOW',
      resourceId: wf.id,
      status,
      metadata: { workflowCode: wf.workflowCode, toolId: wf.toolId },
    });
  }
}
