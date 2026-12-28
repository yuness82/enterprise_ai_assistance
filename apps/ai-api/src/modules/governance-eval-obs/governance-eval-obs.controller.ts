import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';
import { AiGuardrailsService } from './guardrails.service';
import {
  FeedbackType,
  GovernanceEvalObsService,
  GovernanceLifecycle,
  GovernanceRegistryItem,
} from './governance-eval-obs.service';

@ApiTags('AI Governance, Guardrails, Evaluation & Observability')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1')
export class GovernanceEvalObsController {
  constructor(
    private readonly guardrails: AiGuardrailsService,
    private readonly service: GovernanceEvalObsService,
  ) {}

  @Post('guardrails/inspect')
  inspectInput(@Body() body: { text: string }, @Req() req: { principal: ResolvedPrincipal }) {
    return this.guardrails.inspectInput(body.text ?? '', req.principal.principalId);
  }

  @RequirePermissions('ai.governance.manage')
  @Get('governance/items')
  listGovernance(@Req() req: { principal: ResolvedPrincipal }) {
    return this.service.listGovernanceItems(req.principal);
  }

  @RequirePermissions('ai.governance.manage')
  @Post('governance/items')
  registerGovernance(
    @Body() body: { assetType: GovernanceRegistryItem['assetType']; name: string; version: string },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.service.registerGovernanceItem(body, req.principal);
  }

  @RequirePermissions('ai.governance.manage')
  @Post('governance/items/:id/transition')
  transitionGovernance(
    @Param('id') id: string,
    @Body() body: { nextState: GovernanceLifecycle },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.service.transitionGovernanceState(id, body.nextState, req.principal);
  }

  @RequirePermissions('ai.governance.manage')
  @Post('evaluations/run')
  runEvaluation(
    @Body()
    body: {
      datasetName: string;
      targetAssetId?: string;
      cases: Array<{ query: string; expectedKeyword: string; actualAnswer: string; latencyMs?: number }>;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.service.runEvaluation(body, req.principal);
  }

  @RequirePermissions('ai.governance.manage')
  @Get('evaluations')
  listEvaluations(@Req() req: { principal: ResolvedPrincipal }) {
    return this.service.listEvaluations(req.principal);
  }

  @Post('feedback')
  submitFeedback(
    @Body() body: { conversationId: string; messageId?: string; type: FeedbackType; comment?: string },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.service.submitFeedback(body, req.principal);
  }

  @RequirePermissions('ai.governance.manage')
  @Get('feedback/analytics')
  getFeedbackAnalytics(@Req() req: { principal: ResolvedPrincipal }) {
    return this.service.getFeedbackAnalytics(req.principal);
  }

  @RequirePermissions('audit.view')
  @Get('observability/metrics')
  getObservabilityMetrics(@Req() req: { principal: ResolvedPrincipal }) {
    return this.service.getObservabilityMetrics(req.principal);
  }
}
