import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PrincipalType, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { FaqItemRecord, FaqTopicRecord, PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard } from '../auth/identity.guard';

@ApiTags('FAQ & Topics Management')
@Controller('api/v1/faq')
export class FaqController {
  constructor(private readonly state: PlatformStateService) {}

  /**
   * Public/Chat-accessible endpoint returning active topics and FAQs for an application
   */
  @Get('public')
  getPublicFaqs(@Query('applicationCode') applicationCode?: string) {
    const app = (applicationCode || 'GLOBAL').toUpperCase();
    const topics = Array.from(this.state.faqTopics.values()).filter(
      (t) => t.isActive && (t.applicationCode === app || t.applicationCode === 'GLOBAL' || app === 'GLOBAL'),
    );
    const activeTopicIds = new Set(topics.map((t) => t.id));
    const items = Array.from(this.state.faqItems.values()).filter(
      (i) =>
        i.isActive &&
        (i.applicationCode === app || i.applicationCode === 'GLOBAL' || app === 'GLOBAL') &&
        (!i.topicId || activeTopicIds.has(i.topicId)),
    );
    return { topics, items };
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Get('topics')
  listTopics(@Query('applicationCode') applicationCode?: string) {
    const app = applicationCode?.toUpperCase();
    return Array.from(this.state.faqTopics.values())
      .filter((t) => !app || t.applicationCode === app)
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Post('topics')
  createTopic(
    @Body() body: { applicationCode: string; title: string; description?: string; isActive?: boolean },
    @Req() req: { principal: ResolvedPrincipal },
  ): FaqTopicRecord {
    if (!body.title?.trim()) throw new BadRequestException('عنوان موضوع الزامی است');
    const now = new Date().toISOString();
    const topic: FaqTopicRecord = {
      id: `topic-${uuid().slice(0, 8)}`,
      organizationId: req.principal.organizationId || 'default-org',
      applicationCode: (body.applicationCode || 'GLOBAL').toUpperCase(),
      title: body.title.trim(),
      description: body.description?.trim() || '',
      isActive: body.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.state.faqTopics.set(topic.id, topic);
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'FAQ_TOPIC_CREATED',
      resourceType: 'FAQ',
      resourceId: topic.id,
      status: 'SUCCESS',
      metadata: { title: topic.title, applicationCode: topic.applicationCode },
    });
    return topic;
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Put('topics/:id')
  updateTopic(
    @Param('id') id: string,
    @Body() body: { applicationCode?: string; title?: string; description?: string; isActive?: boolean },
    @Req() req: { principal: ResolvedPrincipal },
  ): FaqTopicRecord {
    const existing = this.state.faqTopics.get(id);
    if (!existing) throw new NotFoundException('موضوع یافت نشد');
    const updated: FaqTopicRecord = {
      ...existing,
      applicationCode: body.applicationCode ? body.applicationCode.toUpperCase() : existing.applicationCode,
      title: body.title !== undefined ? body.title.trim() : existing.title,
      description: body.description !== undefined ? body.description.trim() : existing.description,
      isActive: body.isActive !== undefined ? body.isActive : existing.isActive,
      updatedAt: new Date().toISOString(),
    };
    this.state.faqTopics.set(id, updated);
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'FAQ_TOPIC_UPDATED',
      resourceType: 'FAQ',
      resourceId: id,
      status: 'SUCCESS',
    });
    return updated;
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Patch('topics/:id/toggle')
  toggleTopic(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    const existing = this.state.faqTopics.get(id);
    if (!existing) throw new NotFoundException('موضوع یافت نشد');
    existing.isActive = !existing.isActive;
    existing.updatedAt = new Date().toISOString();
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'FAQ_TOPIC_TOGGLED',
      resourceType: 'FAQ',
      resourceId: id,
      status: 'SUCCESS',
      metadata: { isActive: existing.isActive },
    });
    return existing;
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Delete('topics/:id')
  deleteTopic(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    const existed = this.state.faqTopics.delete(id);
    if (!existed) throw new NotFoundException('موضوع یافت نشد');
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'FAQ_TOPIC_DELETED',
      resourceType: 'FAQ',
      resourceId: id,
      status: 'SUCCESS',
    });
    return { deleted: true, id };
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Get('items')
  listItems(
    @Query('applicationCode') applicationCode?: string,
    @Query('topicId') topicId?: string,
  ) {
    const app = applicationCode?.toUpperCase();
    return Array.from(this.state.faqItems.values())
      .filter((i) => (!app || i.applicationCode === app) && (!topicId || i.topicId === topicId))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Post('items')
  createItem(
    @Body()
    body: {
      applicationCode: string;
      topicId: string;
      question: string;
      answer: string;
      keywords?: string[];
      isActive?: boolean;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ): FaqItemRecord {
    if (!body.question?.trim() || !body.answer?.trim()) {
      throw new BadRequestException('متن سوال و پاسخ الزامی است');
    }
    const now = new Date().toISOString();
    const item: FaqItemRecord = {
      id: `faq-${uuid().slice(0, 8)}`,
      organizationId: req.principal.organizationId || 'default-org',
      applicationCode: (body.applicationCode || 'GLOBAL').toUpperCase(),
      topicId: body.topicId || '',
      question: body.question.trim(),
      answer: body.answer.trim(),
      keywords: Array.isArray(body.keywords) ? body.keywords.filter(Boolean) : [],
      isActive: body.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.state.faqItems.set(item.id, item);
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'FAQ_ITEM_CREATED',
      resourceType: 'FAQ',
      resourceId: item.id,
      status: 'SUCCESS',
      metadata: { applicationCode: item.applicationCode, topicId: item.topicId },
    });
    return item;
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Put('items/:id')
  updateItem(
    @Param('id') id: string,
    @Body()
    body: {
      applicationCode?: string;
      topicId?: string;
      question?: string;
      answer?: string;
      keywords?: string[];
      isActive?: boolean;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ): FaqItemRecord {
    const existing = this.state.faqItems.get(id);
    if (!existing) throw new NotFoundException('سوال متداول یافت نشد');
    const updated: FaqItemRecord = {
      ...existing,
      applicationCode: body.applicationCode ? body.applicationCode.toUpperCase() : existing.applicationCode,
      topicId: body.topicId !== undefined ? body.topicId : existing.topicId,
      question: body.question !== undefined ? body.question.trim() : existing.question,
      answer: body.answer !== undefined ? body.answer.trim() : existing.answer,
      keywords: body.keywords !== undefined ? body.keywords.filter(Boolean) : existing.keywords,
      isActive: body.isActive !== undefined ? body.isActive : existing.isActive,
      updatedAt: new Date().toISOString(),
    };
    this.state.faqItems.set(id, updated);
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'FAQ_ITEM_UPDATED',
      resourceType: 'FAQ',
      resourceId: id,
      status: 'SUCCESS',
    });
    return updated;
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Patch('items/:id/toggle')
  toggleItem(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    const existing = this.state.faqItems.get(id);
    if (!existing) throw new NotFoundException('سوال متداول یافت نشد');
    existing.isActive = !existing.isActive;
    existing.updatedAt = new Date().toISOString();
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'FAQ_ITEM_TOGGLED',
      resourceType: 'FAQ',
      resourceId: id,
      status: 'SUCCESS',
      metadata: { isActive: existing.isActive },
    });
    return existing;
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Delete('items/:id')
  deleteItem(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    const existed = this.state.faqItems.delete(id);
    if (!existed) throw new NotFoundException('سوال متداول یافت نشد');
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'FAQ_ITEM_DELETED',
      resourceType: 'FAQ',
      resourceId: id,
      status: 'SUCCESS',
    });
    return { deleted: true, id };
  }
}
