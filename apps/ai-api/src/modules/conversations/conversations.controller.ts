import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ConversationStatus,
  PrincipalType,
  ResolvedPrincipal,
  RetentionPolicyConfig,
} from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';
import { ConversationStorageService } from './conversation-storage.service';

@ApiTags('Centralized Conversations & MongoDB Management')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/conversations')
export class ConversationsController {
  constructor(
    private readonly storage: ConversationStorageService,
    private readonly state: PlatformStateService,
  ) {}

  @Get('my')
  listMyConversations(
    @Req() req: { principal: ResolvedPrincipal },
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (req.principal.isAnonymous) {
      return this.storage.search({
        principalType: PrincipalType.ANONYMOUS_PUBLIC,
        page: Number(page ?? 1),
        limit: Number(limit ?? 20),
      }).then((res) => ({
        ...res,
        items: res.items.filter((c) => c.sessionId === req.principal.sessionId),
      }));
    }
    return this.storage.search({
      userId: req.principal.principalId,
      page: Number(page ?? 1),
      limit: Number(limit ?? 20),
    });
  }

  @Get('my/:id')
  async getMyConversation(
    @Param('id') id: string,
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    const conv = await this.storage.getById(id);
    if (!conv) throw new NotFoundException('مکالمه یافت نشد');
    const isOwner = req.principal.isAnonymous
      ? conv.sessionId === req.principal.sessionId
      : conv.userId === req.principal.principalId;
    if (!isOwner) {
      throw new ForbiddenException('دسترسی به مکالمه کاربر دیگر مجاز نیست');
    }
    return conv;
  }

  @RequirePermissions('admin:conversations:read')
  @Get('admin/dashboard')
  getDashboard() {
    return this.storage.getDashboardStats();
  }

  @RequirePermissions('admin:conversations:read')
  @Get('admin/health')
  getMongoHealth() {
    return this.storage.getMongoHealth();
  }

  @RequirePermissions('admin:conversations:read')
  @Get('admin/search')
  searchConversations(
    @Query('userId') userId?: string,
    @Query('username') username?: string,
    @Query('applicationCode') applicationCode?: string,
    @Query('conversationId') conversationId?: string,
    @Query('principalType') principalType?: PrincipalType,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('language') language?: string,
    @Query('status') status?: ConversationStatus,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.storage.search({
      userId,
      username,
      applicationCode,
      conversationId,
      principalType,
      dateFrom,
      dateTo,
      language,
      status,
      q,
      page: Number(page ?? 1),
      limit: Number(limit ?? 20),
    });
  }

  @RequirePermissions('admin:conversations:read')
  @Get('admin/users/:userId')
  getUserConversations(
    @Param('userId') userId: string,
    @Query('applicationCode') applicationCode?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.storage.search({
      userId,
      applicationCode,
      page: Number(page ?? 1),
      limit: Number(limit ?? 20),
    });
  }

  @RequirePermissions('admin:conversations:read')
  @Get('admin/:id')
  async inspectConversation(
    @Param('id') id: string,
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    const conv = await this.storage.getById(id);
    if (!conv) throw new NotFoundException('مکالمه یافت نشد');
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'CONVERSATION_VIEWED',
      resourceType: 'CONVERSATION',
      resourceId: id,
      status: 'SUCCESS',
    });
    return conv;
  }

  @RequirePermissions('admin:conversations:delete')
  @Delete('admin/:id')
  deleteOneConversation(
    @Param('id') id: string,
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.storage.deleteOneConversation(id, req.principal);
  }

  @RequirePermissions('admin:conversations:delete')
  @Delete('admin/users/:userId')
  deleteUserConversations(
    @Param('userId') userId: string,
    @Body() body: { confirm?: boolean },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    if (!body?.confirm) {
      throw new BadRequestException('تایید صریح مدیر برای حذف تاریخچه کاربر الزامی است (confirm=true)');
    }
    return this.storage.deleteUserConversations(userId, req.principal);
  }

  @RequirePermissions('admin:conversations:purge_all')
  @Post('admin/purge-all')
  purgeAllConversations(
    @Body() body: { confirmPurge?: boolean; confirmationPhrase?: string },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    if (!body?.confirmPurge || body?.confirmationPhrase !== 'DELETE_ALL_CONVERSATIONS') {
      throw new BadRequestException(
        'برای پاک‌سازی کل مکالمات سیستم، تایید دوم و عبارت DELETE_ALL_CONVERSATIONS الزامی است',
      );
    }
    return this.storage.deleteAllConversations(req.principal);
  }

  @RequirePermissions('admin:conversations:retention')
  @Get('admin/retention-policy')
  getRetentionPolicy() {
    return this.storage.retentionPolicy;
  }

  @RequirePermissions('admin:conversations:retention')
  @Put('admin/retention-policy')
  updateRetentionPolicy(
    @Body() body: Partial<RetentionPolicyConfig>,
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    Object.assign(this.storage.retentionPolicy, body);
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'RETENTION_POLICY_UPDATED',
      resourceType: 'RETENTION_POLICY',
      status: 'SUCCESS',
      metadata: body as Record<string, unknown>,
    });
    return this.storage.retentionPolicy;
  }

  @RequirePermissions('admin:conversations:retention')
  @Post('admin/retention-cleanup')
  runRetentionCleanup(@Req() req: { principal: ResolvedPrincipal }) {
    return this.storage.runRetentionCleanup(req.principal.principalId);
  }
}
