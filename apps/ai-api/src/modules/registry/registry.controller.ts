import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { NavigationSuggestion, PrincipalType, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';

@ApiTags('Application & Menu Registry')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/registry')
export class RegistryController {
  constructor(private readonly state: PlatformStateService) {}

  @Get('applications')
  listApplications(@Req() req: { principal: ResolvedPrincipal }) {
    const isSuper = req.principal.roles.includes('SUPER_ADMIN');
    const apps = Array.from(this.state.applications.values()).filter(
      (a) => isSuper || a.organizationId === req.principal.organizationId,
    );
    if (req.principal.principalType === PrincipalType.ANONYMOUS_PUBLIC) {
      return apps.filter((a) => a.isActive && a.publicAccessEnabled);
    }
    return apps;
  }

  @RequirePermissions('admin:iam')
  @Post('applications')
  createApplication(
    @Body()
    body: {
      code: string;
      name: string;
      description?: string;
      baseUrl: string;
      organizationId?: string;
      publicAccessEnabled?: boolean;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    const isSuper = req.principal.roles.includes('SUPER_ADMIN');
    const app = {
      id: uuid(),
      organizationId: isSuper && body.organizationId ? body.organizationId : req.principal.organizationId,
      code: body.code.toUpperCase(),
      name: body.name,
      description: body.description ?? '',
      baseUrl: body.baseUrl,
      sourceType: 'LOCAL' as const,
      isActive: true,
      publicAccessEnabled: Boolean(body.publicAccessEnabled),
    };
    this.state.applications.set(app.code, app);
    return app;
  }

  @RequirePermissions('admin:iam')
  @Patch('applications/:code')
  updateApplication(
    @Param('code') code: string,
    @Body() body: { name?: string; baseUrl?: string; isActive?: boolean; publicAccessEnabled?: boolean },
  ) {
    const app = this.state.applications.get(code.toUpperCase());
    if (!app) throw new NotFoundException('Application not found');
    Object.assign(app, body);
    return app;
  }

  @Get('menus')
  listMenus(
    @Req() req: { principal: ResolvedPrincipal },
    @Query('applicationCode') applicationCode?: string,
  ) {
    let items = Array.from(this.state.menus.values());
    if (applicationCode) {
      items = items.filter((m) => m.applicationCode === applicationCode.toUpperCase());
    }
    if (req.principal.principalType === PrincipalType.ANONYMOUS_PUBLIC) {
      items = items.filter((m) => m.isActive && m.isPublic);
    }
    return items.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  @RequirePermissions('admin:iam')
  @Post('menus')
  createMenu(
    @Body()
    body: {
      applicationCode: string;
      code: string;
      title: string;
      description?: string;
      parentMenuId?: string;
      route: string;
      keywordsFa?: string[];
      sortOrder?: number;
      isPublic?: boolean;
      requiredPermission?: string;
      organizationId?: string;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    const isSuper = req.principal.roles.includes('SUPER_ADMIN');
    const menu = {
      id: uuid(),
      organizationId: isSuper && body.organizationId ? body.organizationId : req.principal.organizationId,
      applicationCode: body.applicationCode.toUpperCase(),
      code: body.code,
      title: body.title,
      description: body.description ?? '',
      parentMenuId: body.parentMenuId,
      route: body.route,
      keywordsFa: body.keywordsFa ?? [],
      sortOrder: body.sortOrder ?? 0,
      isActive: true,
      isPublic: Boolean(body.isPublic),
      requiredPermission: body.requiredPermission,
    };
    this.state.menus.set(menu.id, menu);
    return menu;
  }

  @Post('navigation/resolve')
  resolveNavigation(
    @Req() req: { principal: ResolvedPrincipal },
    @Body() body: { query: string; applicationCode?: string },
  ): NavigationSuggestion[] {
    const q = (body.query ?? '').trim().toLowerCase();
    if (!q) return [];

    const isPublic = req.principal.principalType === PrincipalType.ANONYMOUS_PUBLIC;
    const candidates = Array.from(this.state.menus.values()).filter((m) => {
      if (!m.isActive) return false;
      const app = this.state.applications.get(m.applicationCode);
      if (!app || !app.isActive) return false;
      if (isPublic && (!app.publicAccessEnabled || !m.isPublic)) return false;
      if (body.applicationCode && m.applicationCode !== body.applicationCode.toUpperCase()) {
        return false;
      }
      if (
        !isPublic &&
        m.requiredPermission &&
        !req.principal.permissions.includes(m.requiredPermission)
      ) {
        return false;
      }
      return true;
    });

    const scored = candidates
      .map((m) => {
        let score = 0;
        if (m.title.toLowerCase().includes(q)) score += 0.6;
        if (m.description.toLowerCase().includes(q)) score += 0.3;
        if (m.keywordsFa.some((kw) => q.includes(kw.toLowerCase()) || kw.toLowerCase().includes(q))) {
          score += 0.5;
        }
        const app = this.state.applications.get(m.applicationCode);
        return {
          menuId: m.id,
          applicationCode: m.applicationCode,
          menuCode: m.code,
          title: m.title,
          route: m.route,
          fullUrl: app ? `${app.baseUrl.replace(/\/$/, '')}${m.route}` : m.route,
          confidence: Math.min(1, score),
          isPublic: m.isPublic,
        };
      })
      .filter((s) => s.confidence > 0)
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 5);

    return scored;
  }
}
