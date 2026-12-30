import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';
import { AgentDefinition, AgentRuntimeService } from './agent-runtime.service';
import { ToolDefinition, ToolRegistryService } from './tool-registry.service';
import { WorkflowEngineService } from './workflow-engine.service';

@ApiTags('Agents, Tool Registry (MCP) & Workflows')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1')
export class AgentsWorkflowsController {
  constructor(
    private readonly tools: ToolRegistryService,
    private readonly agents: AgentRuntimeService,
    private readonly workflows: WorkflowEngineService,
  ) {}

  @Get('tools')
  listTools(@Req() req: { principal: ResolvedPrincipal }) {
    return this.tools.listTools(req.principal);
  }

  @RequirePermissions('ai.tools.manage')
  @Post('tools')
  registerTool(@Body() body: Omit<ToolDefinition, 'id'>, @Req() req: { principal: ResolvedPrincipal }) {
    return this.tools.registerTool(body, req.principal);
  }

  @Post('tools/:id/execute')
  executeTool(
    @Param('id') id: string,
    @Body() body: { params: Record<string, unknown> },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.tools.executeTool(id, body.params ?? {}, req.principal);
  }

  @Get('agents')
  listAgents(@Req() req: { principal: ResolvedPrincipal }) {
    return this.agents.listAgents(req.principal);
  }

  @RequirePermissions('ai.agents.manage')
  @Post('agents')
  createAgent(@Body() body: Omit<AgentDefinition, 'id'>, @Req() req: { principal: ResolvedPrincipal }) {
    return this.agents.createAgent(body, req.principal);
  }

  @RequirePermissions('ai.agents.manage')
  @Patch('agents/:id/model')
  assignAgentModel(
    @Param('id') id: string,
    @Body() body: { modelId: string },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.agents.assignAgentModel(id, body.modelId, req.principal);
  }

  @Post('agents/supervisor/run')
  runSupervisor(@Body() body: { query: string }, @Req() req: { principal: ResolvedPrincipal }) {
    return this.agents.runSupervisor(body.query, req.principal);
  }

  @Get('agents/executions')
  listExecutions(@Req() req: { principal: ResolvedPrincipal }) {
    return this.agents.listExecutions(req.principal);
  }

  @Post('agents/delegations/:id/revoke')
  revokeDelegation(@Param('id') id: string) {
    return this.agents.revokeDelegation(id);
  }

  @Get('workflows')
  listWorkflows(@Req() req: { principal: ResolvedPrincipal }) {
    return this.workflows.listInstances(req.principal);
  }

  @Post('workflows/prepare')
  prepareWorkflow(
    @Body()
    body: {
      workflowCode: string;
      title: string;
      toolId?: string;
      payload: Record<string, unknown>;
      requiresApproval?: boolean;
      idempotencyKey?: string;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.workflows.prepareWorkflow(body, req.principal);
  }

  @RequirePermissions('ai.workflows.approve')
  @Post('workflows/:id/decision')
  decideWorkflow(
    @Param('id') id: string,
    @Body() body: { decision: 'APPROVE' | 'REJECT'; note?: string },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.workflows.approveAndExecute(id, body.decision, body.note, req.principal);
  }

  @RequirePermissions('ai.workflows.approve')
  @Post('workflows/:id/retry')
  retryWorkflow(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    return this.workflows.retryWorkflow(id, req.principal);
  }

  @Post('workflows/:id/cancel')
  cancelWorkflow(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    return this.workflows.cancelWorkflow(id, req.principal);
  }
}
