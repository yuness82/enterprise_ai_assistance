import { Body, Controller, Get, NotFoundException, Param, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PrincipalType, SystemRole } from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';

@ApiTags('Public / Guest Access Management')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/public-access')
export class PublicAccessController {
  constructor(private readonly state: PlatformStateService) {}

  @RequirePermissions('admin:public_access')
  @Get('policy')
  getPolicy() {
    return {
      policy: this.state.publicPolicy,
      publicRole: this.state.roles.get(SystemRole.PUBLIC),
      applications: Array.from(this.state.applications.values()).map((a) => ({
        code: a.code,
        name: a.name,
        publicAccessEnabled: a.publicAccessEnabled,
      })),
    };
  }

  @RequirePermissions('admin:public_access')
  @Put('policy')
  updatePolicy(
    @Body()
    body: {
      globalEnabled?: boolean;
      maxRequestsPerMin?: number;
      maxConversationMinutes?: number;
      sessionTtlSeconds?: number;
      allowedOrigins?: string[];
    },
  ) {
    Object.assign(this.state.publicPolicy, body);
    this.state.recordAudit({
      actorId: 'ADMIN',
      actorType: PrincipalType.LOCAL_AUTHENTICATED,
      action: 'PUBLIC_POLICY_UPDATED',
      resourceType: 'PUBLIC_ACCESS',
      status: 'SUCCESS',
      metadata: body,
    });
    return this.state.publicPolicy;
  }

  @RequirePermissions('admin:public_access')
  @Put('applications/:appCode')
  toggleAppPublicAccess(
    @Param('appCode') appCode: string,
    @Body() body: { publicAccessEnabled: boolean },
  ) {
    const app = this.state.applications.get(appCode);
    if (!app) throw new NotFoundException(`Application ${appCode} not found`);
    app.publicAccessEnabled = body.publicAccessEnabled;
    this.state.recordAudit({
      actorId: 'ADMIN',
      actorType: PrincipalType.LOCAL_AUTHENTICATED,
      action: 'APP_PUBLIC_ACCESS_CHANGED',
      resourceType: 'APPLICATION',
      resourceId: appCode,
      status: 'SUCCESS',
      metadata: { publicAccessEnabled: body.publicAccessEnabled },
    });
    return app;
  }

  @RequirePermissions('admin:public_access')
  @Get('stats')
  getStats() {
    const activeSessions = Array.from(this.state.anonymousSessions.values()).filter(
      (s) => s.expiresAt > Date.now(),
    ).length;
    return {
      globalEnabled: this.state.publicPolicy.globalEnabled,
      activeAnonymousSessions: activeSessions,
      publicApplicationsCount: Array.from(this.state.applications.values()).filter(
        (a) => a.publicAccessEnabled,
      ).length,
      publicDocumentsCount: Array.from(this.state.documents.values()).filter(
        (d) => d.isPublic,
      ).length,
    };
  }
}
