import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';

@ApiTags('Administration & Monitoring')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/admin')
export class AdminController {
  constructor(private readonly state: PlatformStateService) {}

  @RequirePermissions('admin:audit')
  @Get('dashboard')
  getDashboard() {
    return {
      setupCompleted: this.state.identityConfig.setupCompleted,
      identityMode: this.state.identityConfig.mode,
      databaseEngine: this.state.identityConfig.databaseEngine,
      usersCount: this.state.users.size,
      applicationsCount: this.state.applications.size,
      menusCount: this.state.menus.size,
      documentsCount: this.state.documents.size,
      conversationsCount: this.state.conversations.size,
      publicAccessEnabled: this.state.publicPolicy.globalEnabled,
    };
  }

  @RequirePermissions('admin:audit')
  @Get('audit-logs')
  getAuditLogs() {
    return this.state.auditLogs.slice(0, 200);
  }

  @RequirePermissions('admin:rag')
  @Get('rag-config')
  getRagConfig() {
    return this.state.ragConfig;
  }

  @RequirePermissions('admin:rag')
  @Put('rag-config')
  updateRagConfig(@Body() body: Partial<PlatformStateService['ragConfig']>) {
    Object.assign(this.state.ragConfig, body);
    return this.state.ragConfig;
  }

  @RequirePermissions('admin:rag')
  @Get('model-config')
  getModelConfig() {
    return this.state.modelConfig;
  }

  @RequirePermissions('admin:rag')
  @Put('model-config')
  updateModelConfig(@Body() body: Partial<PlatformStateService['modelConfig']>) {
    Object.assign(this.state.modelConfig, body);
    return this.state.modelConfig;
  }
}
