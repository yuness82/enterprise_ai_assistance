import { Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RamResourcePolicy, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';
import { AiGatewayService, ModelTaskRole, RegisteredAiModel } from './ai-gateway.service';
import { ResourceManagementService } from './resource-management.service';

@ApiTags('AI Gateway, Model Registry & RAM Management')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/ai-platform')
export class AiPlatformController {
  constructor(
    private readonly resources: ResourceManagementService,
    private readonly gateway: AiGatewayService,
  ) {}

  @RequirePermissions('ai.resources.manage')
  @Get('resources/telemetry')
  getTelemetry() {
    return this.resources.getLiveTelemetry();
  }

  @RequirePermissions('ai.resources.manage')
  @Get('resources/policy')
  getPolicy() {
    return this.resources.getPolicy();
  }

  @RequirePermissions('ai.resources.manage')
  @Put('resources/policy')
  updatePolicy(@Body() body: Partial<RamResourcePolicy>, @Req() req: { principal: ResolvedPrincipal }) {
    return this.resources.updatePolicy(body, req.principal);
  }

  @RequirePermissions('ai.resources.manage')
  @Post('resources/profile/:name')
  applyProfile(
    @Param('name') name: 'LOW_RESOURCE' | 'BALANCED' | 'HIGH_THROUGHPUT',
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.resources.applyProfile(name, req.principal);
  }

  @RequirePermissions('ai.gateway.manage')
  @Get('models')
  listModels() {
    return this.gateway.listModels();
  }

  @RequirePermissions('ai.gateway.manage')
  @Post('models')
  registerModel(
    @Body() body: Omit<RegisteredAiModel, 'id' | 'healthState'>,
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.gateway.registerModel(body, req.principal);
  }

  @RequirePermissions('ai.gateway.manage')
  @Post('models/:id/hot-reload')
  hotReload(
    @Param('id') id: string,
    @Body() body: { overrideAvailableRamGb?: number },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.gateway.hotReloadModel(id, req.principal, body?.overrideAvailableRamGb);
  }

  @RequirePermissions('ai.gateway.manage')
  @Post('models/:id/verify')
  verifyModelReadiness(@Param('id') id: string) {
    return this.gateway.verifyModelReadiness(id);
  }

  @RequirePermissions('ai.gateway.manage')
  @Post('providers/discover')
  discoverProviderModels(
    @Body()
    body: {
      provider: 'OLLAMA' | 'LM_STUDIO' | 'OPENAI_COMPATIBLE';
      endpointUrl: string;
      apiKey?: string;
    },
  ) {
    return this.gateway.discoverProviderModels(body);
  }

  @RequirePermissions('ai.gateway.manage')
  @Post('providers/import-models')
  importProviderModels(
    @Body()
    body: {
      provider: 'OLLAMA' | 'LM_STUDIO' | 'OPENAI_COMPATIBLE';
      endpointUrl: string;
      apiKey?: string;
      modelNames: string[];
      role?: ModelTaskRole;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.gateway.registerDiscoveredModels(body, req.principal);
  }

  @RequirePermissions('ai.gateway.manage')
  @Get('gateway/stats')
  getGatewayStats() {
    return this.gateway.getGatewayStats();
  }

  @Post('gateway/route-preview')
  routePreview(@Body() body: { role?: ModelTaskRole }, @Req() req: { principal: ResolvedPrincipal }) {
    return this.gateway.routeRequest(body.role ?? 'CHAT', req.principal);
  }
}
