import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';
import { KgEdgeType, KgNodeType, KnowledgeGraphService } from './knowledge-graph.service';

@ApiTags('Enterprise Knowledge Graph')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/knowledge-graph')
export class KnowledgeGraphController {
  constructor(private readonly kg: KnowledgeGraphService) {}

  @Get()
  listGraph(@Req() req: { principal: ResolvedPrincipal }) {
    return this.kg.listGraph(req.principal);
  }

  @RequirePermissions('admin:documents')
  @Post('nodes')
  createNode(
    @Body() body: { type: KgNodeType; label: string; entityRefId?: string; metadata?: Record<string, unknown> },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.kg.createNode(body, req.principal);
  }

  @RequirePermissions('admin:documents')
  @Post('edges')
  createEdge(
    @Body()
    body: {
      sourceNodeId: string;
      targetNodeId: string;
      relation: KgEdgeType;
      confidence?: number;
      provenance?: string;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.kg.createEdge(body, req.principal);
  }

  @RequirePermissions('admin:documents')
  @Post('edges/:id/review')
  reviewEdge(
    @Param('id') id: string,
    @Body() body: { state: 'APPROVED' | 'REJECTED' },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.kg.reviewEdge(id, body.state, req.principal);
  }
}
