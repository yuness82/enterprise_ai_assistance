import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';

export type WorkflowInstanceStatus =
  | 'PREPARED'
  | 'AWAITING_APPROVAL'
  | 'EXECUTED'
  | 'REJECTED'
  | 'CANCELLED';

export interface WorkflowInstance {
  id: string;
  organizationId: string;
  workflowCode: string;
  title: string;
  initiatingUserId: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  requiresApproval: boolean;
  status: WorkflowInstanceStatus;
  approvedBy?: string;
  events: Array<{ status: WorkflowInstanceStatus; actorId: string; note?: string; timestamp: string }>;
  createdAt: string;
}

@Injectable()
export class WorkflowEngineService {
  private instances = new Map<string, WorkflowInstance>();

  constructor(private readonly state: PlatformStateService) {}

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
      payload: Record<string, unknown>;
      requiresApproval?: boolean;
      idempotencyKey?: string;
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

    const requiresApproval = dto.requiresApproval ?? true;
    const status: WorkflowInstanceStatus = requiresApproval ? 'AWAITING_APPROVAL' : 'PREPARED';
    const instance: WorkflowInstance = {
      id: `wf-${uuid().slice(0, 8)}`,
      organizationId: principal.organizationId,
      workflowCode: dto.workflowCode,
      title: dto.title,
      initiatingUserId: principal.principalId,
      payload: dto.payload ?? {},
      idempotencyKey: dto.idempotencyKey,
      requiresApproval,
      status,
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

  approveAndExecute(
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
    if (wf.status !== 'AWAITING_APPROVAL' && wf.status !== 'PREPARED') {
      throw new BadRequestException(`فرآیند در وضعیت ${wf.status} قابل تایید مجدد نیست`);
    }

    if (decision === 'REJECT') {
      wf.status = 'REJECTED';
      wf.events.push({ status: 'REJECTED', actorId: principal.principalId, note, timestamp: new Date().toISOString() });
    } else {
      wf.approvedBy = principal.principalId;
      wf.status = 'EXECUTED';
      wf.events.push({ status: 'EXECUTED', actorId: principal.principalId, note: note ?? 'تایید و اجرا شد', timestamp: new Date().toISOString() });
    }

    this.state.recordAudit({
      actorId: principal.principalId,
      actorType: principal.principalType,
      action: `WORKFLOW_${wf.status}`,
      resourceType: 'WORKFLOW',
      resourceId: wf.id,
      status: 'SUCCESS',
      metadata: { workflowCode: wf.workflowCode },
    });
    return wf;
  }
}
