import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IdentityMode, OrganizationProfile, ResolvedPrincipal, SystemRole } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';

@ApiTags('Multi-Organization & Tenant Management')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/organizations')
export class OrganizationsController {
  constructor(private readonly state: PlatformStateService) {}

  @Get()
  listOrganizations(@Req() req: { principal: ResolvedPrincipal }) {
    const all = Array.from(this.state.organizations.values());
    if (req.principal.roles.includes(SystemRole.SUPER_ADMIN)) {
      return all;
    }
    return all.filter((o) => o.id === req.principal.organizationId);
  }

  @Get(':id')
  getOrganization(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    if (!req.principal.roles.includes(SystemRole.SUPER_ADMIN) && id !== req.principal.organizationId) {
      throw new ForbiddenException('دسترسی به اطلاعات سازمان دیگر مجاز نیست (Tenant Isolation)');
    }
    const org = this.state.organizations.get(id);
    if (!org) throw new NotFoundException('سازمان یافت نشد');
    return org;
  }

  @RequirePermissions('org.manage')
  @Post()
  createOrganization(
    @Body()
    body: {
      code: string;
      name: string;
      language?: string;
      timezone?: string;
      authMode?: IdentityMode;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    if (!body.code || !body.name) {
      throw new BadRequestException('کد و نام سازمان الزامی است');
    }
    const exists = Array.from(this.state.organizations.values()).find(
      (o) => o.code === body.code.toUpperCase(),
    );
    if (exists) {
      throw new BadRequestException('سازمان با این کد قبلاً ثبت شده است');
    }
    const org: OrganizationProfile = {
      id: `org-${uuid().slice(0, 8)}`,
      code: body.code.toUpperCase(),
      name: body.name,
      language: body.language ?? 'fa-IR',
      timezone: body.timezone ?? 'Asia/Tehran',
      authMode: body.authMode ?? IdentityMode.STANDALONE,
      isActive: true,
      aiProfile: {
        defaultLlmModelId: 'qwen2.5-14b-instruct-q4_k_m.gguf',
        embeddingModelId: 'bge-m3',
        rerankerModelId: 'bge-reranker-v2-m3',
        maxTokensPerDay: 500000,
        maxRequestsPerMin: 60,
      },
      createdAt: new Date().toISOString(),
    };
    this.state.organizations.set(org.id, org);
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'ORGANIZATION_CREATED',
      resourceType: 'ORGANIZATION',
      resourceId: org.id,
      status: 'SUCCESS',
      metadata: { code: org.code, name: org.name },
    });
    return org;
  }

  @RequirePermissions('org.manage')
  @Patch(':id')
  updateOrganization(
    @Param('id') id: string,
    @Body() body: Partial<OrganizationProfile>,
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    if (!req.principal.roles.includes(SystemRole.SUPER_ADMIN) && id !== req.principal.organizationId) {
      throw new ForbiddenException('دسترسی به ویرایش سازمان دیگر مجاز نیست');
    }
    const org = this.state.organizations.get(id);
    if (!org) throw new NotFoundException('سازمان یافت نشد');
    Object.assign(org, body);
    return org;
  }
}
