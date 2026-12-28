import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';

export type KgNodeType =
  | 'ORGANIZATION'
  | 'APPLICATION'
  | 'MENU'
  | 'PROCESS'
  | 'DOCUMENT'
  | 'CONCEPT'
  | 'ROLE'
  | 'TOOL'
  | 'AGENT';

export type KgEdgeType =
  | 'BELONGS_TO'
  | 'IMPLEMENTS'
  | 'REFERENCES'
  | 'RELATED_TO'
  | 'DEPENDS_ON'
  | 'HAS_MENU'
  | 'GOVERNED_BY'
  | 'READS_FROM'
  | 'CONNECTED_TO';

export interface KnowledgeNode {
  id: string;
  organizationId: string;
  type: KgNodeType;
  label: string;
  entityRefId?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface KnowledgeEdge {
  id: string;
  organizationId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relation: KgEdgeType;
  confidence: number;
  provenance: string;
  approvalState: 'DRAFT' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}

@Injectable()
export class KnowledgeGraphService {
  private nodes = new Map<string, KnowledgeNode>();
  private edges = new Map<string, KnowledgeEdge>();

  constructor(private readonly state: PlatformStateService) {}

  listGraph(principal: ResolvedPrincipal) {
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    return {
      nodes: Array.from(this.nodes.values()).filter(
        (n) => isSuper || n.organizationId === principal.organizationId,
      ),
      edges: Array.from(this.edges.values()).filter(
        (e) => isSuper || e.organizationId === principal.organizationId,
      ),
    };
  }

  createNode(
    dto: { type: KgNodeType; label: string; entityRefId?: string; metadata?: Record<string, unknown> },
    principal: ResolvedPrincipal,
  ) {
    if (!dto.label) throw new BadRequestException('عنوان گره دانش الزامی است');
    const node: KnowledgeNode = {
      id: `kgn-${uuid().slice(0, 8)}`,
      organizationId: principal.organizationId,
      type: dto.type,
      label: dto.label,
      entityRefId: dto.entityRefId,
      metadata: dto.metadata,
      createdAt: new Date().toISOString(),
    };
    this.nodes.set(node.id, node);
    return node;
  }

  createEdge(
    dto: {
      sourceNodeId: string;
      targetNodeId: string;
      relation: KgEdgeType;
      confidence?: number;
      provenance?: string;
    },
    principal: ResolvedPrincipal,
  ) {
    const src = this.nodes.get(dto.sourceNodeId);
    const dst = this.nodes.get(dto.targetNodeId);
    if (!src || !dst) throw new NotFoundException('گره مبدأ یا مقصد یافت نشد');
    if (src.organizationId !== principal.organizationId || dst.organizationId !== principal.organizationId) {
      throw new ForbiddenException('ایجاد ارتباط بین سازمان‌های مختلف مجاز نیست');
    }
    const edge: KnowledgeEdge = {
      id: `kge-${uuid().slice(0, 8)}`,
      organizationId: principal.organizationId,
      sourceNodeId: dto.sourceNodeId,
      targetNodeId: dto.targetNodeId,
      relation: dto.relation,
      confidence: dto.confidence ?? 1.0,
      provenance: dto.provenance ?? 'MANUAL',
      approvalState: dto.provenance === 'INFERRED' ? 'DRAFT' : 'APPROVED',
      createdAt: new Date().toISOString(),
    };
    this.edges.set(edge.id, edge);
    return edge;
  }

  reviewEdge(edgeId: string, state: 'APPROVED' | 'REJECTED', principal: ResolvedPrincipal) {
    const edge = this.edges.get(edgeId);
    if (!edge) throw new NotFoundException('رابطه یافت نشد');
    if (edge.organizationId !== principal.organizationId && !principal.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('دسترسی غیرمجاز');
    }
    edge.approvalState = state;
    this.state.recordAudit({
      actorId: principal.principalId,
      actorType: principal.principalType,
      action: 'KNOWLEDGE_EDGE_REVIEWED',
      resourceType: 'KNOWLEDGE_GRAPH',
      resourceId: edgeId,
      status: 'SUCCESS',
      metadata: { state },
    });
    return edge;
  }
}
