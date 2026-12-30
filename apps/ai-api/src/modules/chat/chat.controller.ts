import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import * as fs from 'fs';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ChatResponsePayload,
  DocumentStatus,
  PrincipalType,
  ResolvedPrincipal,
  WidgetContextHint,
} from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard } from '../auth/identity.guard';
import { AuthorizationService } from '../iam/authorization.service';
import { RegistryController } from '../registry/registry.controller';
import { ConversationStorageService } from '../conversations/conversation-storage.service';
import { AiGatewayService } from '../ai-platform/ai-gateway.service';
import { AiGuardrailsService } from '../governance-eval-obs/guardrails.service';
import { GovernanceEvalObsService } from '../governance-eval-obs/governance-eval-obs.service';

@ApiTags('Chat & Enterprise RAG')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/chat')
export class ChatController {
  private readonly ragUrl = process.env.RAG_ENGINE_URL ?? 'http://rag-engine:8001';

  constructor(
    private readonly state: PlatformStateService,
    private readonly authz: AuthorizationService,
    private readonly registry: RegistryController,
    private readonly conversationStorage: ConversationStorageService,
    private readonly gateway: AiGatewayService,
    private readonly guardrails: AiGuardrailsService,
    private readonly obs: GovernanceEvalObsService,
  ) {}

  @Post('message')
  async sendMessage(
    @Req() req: { principal: ResolvedPrincipal },
    @Body()
    body: {
      conversationId?: string;
      message: string;
      context?: WidgetContextHint;
    },
  ): Promise<ChatResponsePayload> {
    const start = Date.now();
    const safeMessage = this.guardrails.assertSafeInput(body.message, req.principal.principalId);
    const appCode = (body.context?.applicationCode ?? 'GLOBAL').toUpperCase();
    if (appCode !== 'GLOBAL' && !this.authz.canAccessApplication(req.principal, appCode)) {
      throw new ForbiddenException(`دسترسی به دستیار سامانه ${appCode} مجاز نیست`);
    }
    const route = this.gateway.routeRequest('CHAT', req.principal);

    if (body.conversationId) {
      const existing = await this.conversationStorage.getById(body.conversationId);
      if (existing) {
        const isOwner = req.principal.isAnonymous
          ? existing.sessionId === req.principal.sessionId
          : existing.userId === req.principal.principalId;
        if (!isOwner) {
          throw new ForbiddenException('دسترسی به مکالمه کاربر دیگر مجاز نیست');
        }
      }
    }

    const scope = this.authz.computeRetrievalScope(req.principal, appCode);
    const navSuggestions = this.registry.resolveNavigation(req, {
      query: body.message,
      applicationCode: appCode === 'GLOBAL' ? undefined : appCode,
    });
    const matchedFaqs = this.state.findMatchingFaqs(safeMessage, appCode, req.principal.organizationId);

    let answer = 'پاسخ معتبری در منابع مجاز یافت نشد.';
    let citations: ChatResponsePayload['citations'] = [];
    let ragUnavailable = false;

    try {
      const ragResp = await fetch(`${this.ragUrl}/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: body.message,
          application_code: appCode,
          scope_filter: {
            organization_id: scope.organizationId,
            allowed_classifications: scope.allowedClassifications,
            allowed_application_codes: scope.allowedApplicationCodes,
            public_only: scope.publicOnly,
          },
          rag_config: this.state.ragConfig,
        }),
      });
      if (ragResp.ok) {
        const ragData = (await ragResp.json()) as {
          answer: string;
          citations: ChatResponsePayload['citations'];
        };
        answer = ragData.answer;
        citations = ragData.citations ?? [];
      } else {
        ragUnavailable = true;
      }
    } catch {
      ragUnavailable = true;
    }

    if (ragUnavailable) {
      const docHits = this.findMatchingAuthorizedDocs(safeMessage, scope, req.principal);
      if (matchedFaqs.length > 0) {
        answer = matchedFaqs[0].answer;
      } else if (docHits.length > 0) {
        answer = docHits.map((d) => `بر اساس سند «${d.title}»:\n${d.excerpt}`).join('\n\n');
        citations = [
          ...docHits.map((d) => ({
            documentId: d.documentId,
            title: d.title,
            version: d.version,
            section: 'متن سند سازمانی',
            excerpt: d.excerpt.slice(0, 180),
            score: d.score,
          })),
          ...citations,
        ];
      } else if (navSuggestions.length > 0) {
        answer = `برای این موضوع می‌توانید به مسیر «${navSuggestions[0].title}» (${navSuggestions[0].route}) مراجعه کنید.`;
      } else {
        answer = 'سرویس پاسخ‌گویی هوشمند در حال حاضر در دسترس نیست. لطفاً وضعیت سرویس RAG یا مدل زبانی را بررسی کنید.';
      }
    }

    if (matchedFaqs.length > 0) {
      if (!answer.includes(matchedFaqs[0].answer) && answer !== matchedFaqs[0].answer && answer !== 'پاسخ معتبری در منابع مجاز یافت نشد.') {
        answer = `${matchedFaqs[0].answer}\n\n${answer}`;
      } else if (answer === 'پاسخ معتبری در منابع مجاز یافت نشد.') {
        answer = matchedFaqs[0].answer;
      }
      citations = [
        {
          documentId: matchedFaqs[0].id,
          title: `سوالات متداول (${matchedFaqs[0].topicTitle || 'عمومی'})`,
          version: 1,
          section: matchedFaqs[0].question,
          excerpt: matchedFaqs[0].answer.slice(0, 120),
          score: 1,
        },
        ...citations,
      ];
    }

    const durationMs = Date.now() - start;
    this.obs.recordTrace({
      organizationId: req.principal.organizationId,
      userId: req.principal.principalId,
      applicationCode: appCode,
      intent: 'CHAT_QA',
      modelId: route.selectedModel.name,
      latencyMs: durationMs,
      outcome: ragUnavailable && matchedFaqs.length === 0 && navSuggestions.length === 0 && citations.length === 0 ? 'ERROR' : 'SUCCESS',
    });
    const appMeta = this.state.applications.get(appCode);
    const persisted = await this.conversationStorage.persistExchange({
      conversationId: body.conversationId,
      principal: req.principal,
      applicationCode: appCode,
      applicationName: appMeta?.name,
      userMessage: safeMessage,
      assistantMessage: answer,
      responseDurationMs: durationMs,
      modelId: route.selectedModel.name,
      citations,
      navigationSuggestions: navSuggestions,
      contextMetadata: body.context ? { ...body.context } : undefined,
      language: 'fa',
    });

    return {
      conversationId: persisted.conversationId,
      messageId: persisted.assistantMessageId,
      answer,
      citations,
      navigationSuggestions: navSuggestions,
      principalType: req.principal.principalType,
      latencyMs: durationMs,
      storageWarning: persisted.storageWarning,
    };
  }

  /**
   * Streams assistant responses token-by-token over Server-Sent Events (SSE)
   * for ChatGPT-style rapid typing in the widget.
   */
  @Post('stream')
  async streamMessage(
    @Req() req: { principal: ResolvedPrincipal },
    @Res() res: Response,
    @Body()
    body: {
      conversationId?: string;
      message: string;
      context?: WidgetContextHint;
    },
  ) {
    const start = Date.now();
    const safeMessage = this.guardrails.assertSafeInput(body.message, req.principal.principalId);
    const appCode = (body.context?.applicationCode ?? 'GLOBAL').toUpperCase();
    if (appCode !== 'GLOBAL' && !this.authz.canAccessApplication(req.principal, appCode)) {
      throw new ForbiddenException(`دسترسی به دستیار سامانه ${appCode} مجاز نیست`);
    }
    const route = this.gateway.routeRequest('CHAT', req.principal);

    if (body.conversationId) {
      const existing = await this.conversationStorage.getById(body.conversationId);
      if (existing) {
        const isOwner = req.principal.isAnonymous
          ? existing.sessionId === req.principal.sessionId
          : existing.userId === req.principal.principalId;
        if (!isOwner) {
          throw new ForbiddenException('دسترسی به مکالمه کاربر دیگر مجاز نیست');
        }
      }
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const scope = this.authz.computeRetrievalScope(req.principal, appCode);
    const navSuggestions = this.registry.resolveNavigation(req, {
      query: body.message,
      applicationCode: appCode === 'GLOBAL' ? undefined : appCode,
    });
    const matchedFaqs = this.state.findMatchingFaqs(safeMessage, appCode, req.principal.organizationId);

    let answer = 'پاسخ معتبری در منابع مجاز یافت نشد.';
    let citations: ChatResponsePayload['citations'] = [];
    let ragUnavailable = false;

    try {
      const ragResp = await fetch(`${this.ragUrl}/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: body.message,
          application_code: appCode,
          scope_filter: {
            organization_id: scope.organizationId,
            allowed_classifications: scope.allowedClassifications,
            allowed_application_codes: scope.allowedApplicationCodes,
            public_only: scope.publicOnly,
          },
          rag_config: this.state.ragConfig,
        }),
      });
      if (ragResp.ok) {
        const ragData = (await ragResp.json()) as {
          answer: string;
          citations: ChatResponsePayload['citations'];
        };
        answer = ragData.answer;
        citations = ragData.citations ?? [];
      } else {
        ragUnavailable = true;
      }
    } catch {
      ragUnavailable = true;
    }

    if (ragUnavailable) {
      const docHits = this.findMatchingAuthorizedDocs(safeMessage, scope, req.principal);
      if (matchedFaqs.length > 0) {
        answer = matchedFaqs[0].answer;
      } else if (docHits.length > 0) {
        answer = docHits.map((d) => `بر اساس سند «${d.title}»:\n${d.excerpt}`).join('\n\n');
        citations = [
          ...docHits.map((d) => ({
            documentId: d.documentId,
            title: d.title,
            version: d.version,
            section: 'متن سند سازمانی',
            excerpt: d.excerpt.slice(0, 180),
            score: d.score,
          })),
          ...citations,
        ];
      } else if (navSuggestions.length > 0) {
        answer = `برای این موضوع می‌توانید به مسیر «${navSuggestions[0].title}» (${navSuggestions[0].route}) مراجعه کنید.`;
      } else {
        answer = 'سرویس پاسخ‌گویی هوشمند در حال حاضر در دسترس نیست. لطفاً وضعیت سرویس RAG یا مدل زبانی را بررسی کنید.';
      }
    }

    if (matchedFaqs.length > 0) {
      if (!answer.includes(matchedFaqs[0].answer) && answer !== matchedFaqs[0].answer && answer !== 'پاسخ معتبری در منابع مجاز یافت نشد.') {
        answer = `${matchedFaqs[0].answer}\n\n${answer}`;
      } else if (answer === 'پاسخ معتبری در منابع مجاز یافت نشد.') {
        answer = matchedFaqs[0].answer;
      }
      citations = [
        {
          documentId: matchedFaqs[0].id,
          title: `سوالات متداول (${matchedFaqs[0].topicTitle || 'عمومی'})`,
          version: 1,
          section: matchedFaqs[0].question,
          excerpt: matchedFaqs[0].answer.slice(0, 120),
          score: 1,
        },
        ...citations,
      ];
    }

    // Stream word/token chunks rapidly for smooth ChatGPT-style typing
    const tokens = answer.match(/\S+\s*/g) ?? [answer];
    for (const token of tokens) {
      writeEvent('delta', { delta: token });
      await new Promise((resolve) => setTimeout(resolve, 18));
    }

    const durationMs = Date.now() - start;
    this.obs.recordTrace({
      organizationId: req.principal.organizationId,
      userId: req.principal.principalId,
      applicationCode: appCode,
      intent: 'CHAT_QA',
      modelId: route.selectedModel.name,
      latencyMs: durationMs,
      outcome: ragUnavailable && matchedFaqs.length === 0 && navSuggestions.length === 0 && citations.length === 0 ? 'ERROR' : 'SUCCESS',
    });
    const appMeta = this.state.applications.get(appCode);
    const persisted = await this.conversationStorage.persistExchange({
      conversationId: body.conversationId,
      principal: req.principal,
      applicationCode: appCode,
      applicationName: appMeta?.name,
      userMessage: safeMessage,
      assistantMessage: answer,
      responseDurationMs: durationMs,
      modelId: route.selectedModel.name,
      citations,
      navigationSuggestions: navSuggestions,
      contextMetadata: body.context ? { ...body.context } : undefined,
      language: 'fa',
    });

    writeEvent('done', {
      conversationId: persisted.conversationId,
      messageId: persisted.assistantMessageId,
      citations,
      navigationSuggestions: navSuggestions,
      principalType: req.principal.principalType,
      latencyMs: durationMs,
      storageWarning: persisted.storageWarning,
    });
    res.end();
  }

  @Get('conversations')
  async listConversations(@Req() req: { principal: ResolvedPrincipal }) {
    if (req.principal.isAnonymous) {
      const res = await this.conversationStorage.search({
        principalType: PrincipalType.ANONYMOUS_PUBLIC,
        page: 1,
        limit: 50,
      });
      return res.items.filter((c) => c.sessionId === req.principal.sessionId);
    }
    const res = await this.conversationStorage.search({
      userId: req.principal.principalId,
      page: 1,
      limit: 50,
    });
    return res.items;
  }

  @Get('conversations/:id/messages')
  async getConversationMessages(
    @Param('id') id: string,
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    const conv = await this.conversationStorage.getById(id);
    if (!conv) throw new NotFoundException('Conversation not found');
    const isOwner = req.principal.isAnonymous
      ? conv.sessionId === req.principal.sessionId
      : conv.userId === req.principal.principalId;
    if (!isOwner) {
      throw new ForbiddenException('دسترسی به مکالمه کاربر دیگر مجاز نیست');
    }
    return conv.messages;
  }

  private findMatchingAuthorizedDocs(
    query: string,
    scope: ReturnType<AuthorizationService['computeRetrievalScope']>,
    principal: ResolvedPrincipal,
  ): Array<{ documentId: string; title: string; version: number; excerpt: string; score: number }> {
    const q = (query || '').trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/[\s،,؟?.!]+/).filter((w) => w.length >= 2);
    const isSuper = principal.roles.includes('SUPER_ADMIN');
    const results: Array<{ documentId: string; title: string; version: number; excerpt: string; score: number }> = [];

    for (const doc of this.state.documents.values()) {
      if (doc.status !== DocumentStatus.PUBLISHED) continue;
      if (!isSuper && doc.organizationId !== scope.organizationId) continue;
      if (scope.publicOnly && !doc.isPublic) continue;
      if (!scope.allowedClassifications.includes(doc.classification)) continue;
      if (
        doc.applicationCode !== 'GLOBAL' &&
        !scope.allowedApplicationCodes.includes(doc.applicationCode) &&
        !principal.allowedApplications.includes('*')
      ) {
        continue;
      }

      let content = '';
      try {
        if (doc.filePath && fs.existsSync(doc.filePath) && /\.(txt|md|csv|json|html?)$/i.test(doc.filePath)) {
          content = fs.readFileSync(doc.filePath, 'utf8');
        }
      } catch {
        content = '';
      }

      const haystack = `${doc.title} ${content}`.toLowerCase();
      let score = 0;
      if (haystack.includes(q)) score += 10;
      for (const w of words) {
        if (haystack.includes(w)) score += 2;
      }
      if (score >= 2) {
        const excerptSource = content.trim() || doc.title;
        results.push({
          documentId: doc.id,
          title: doc.title,
          version: doc.currentVersion,
          excerpt: excerptSource.slice(0, 320),
          score: Math.min(1, Number((score / 12).toFixed(2))),
        });
      }
    }
    return results.sort((a, b) => b.score - a.score).slice(0, 2);
  }
}
