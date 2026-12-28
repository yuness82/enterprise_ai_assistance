import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { PrincipalType, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../src/common/platform-state.service';
import { DocumentsController } from '../src/modules/documents/documents.controller';
import { AuthorizationService } from '../src/modules/iam/authorization.service';

function makePrincipal(orgId: string, id: string, roles: string[] = ['ADMIN']): ResolvedPrincipal {
  return {
    principalId: id,
    principalType: PrincipalType.LOCAL_AUTHENTICATED,
    organizationId: orgId,
    username: id,
    displayName: id,
    roles,
    permissions: ['admin:documents', 'admin:workflows', 'admin:agents'],
    allowedApplications: ['*'],
    isAnonymous: false,
  };
}

describe('Phase A — Multi-Tenant Isolation', () => {
  it('prevents Org B admin from viewing, publishing, or archiving Org A documents', () => {
    const state = new PlatformStateService();
    const docsCtrl = new DocumentsController(state);
    const orgAAdmin = makePrincipal('org-alpha', 'user-a');
    const orgBAdmin = makePrincipal('org-beta', 'user-b');

    const docA = docsCtrl.uploadDocument(
      undefined,
      { title: 'سند محرمانه آلفا', applicationCode: 'GLOBAL' },
      { principal: orgAAdmin },
    );

    const listB = docsCtrl.listDocuments({ principal: orgBAdmin });
    assert.equal(listB.some((d) => d.id === docA.id), false);

    assert.throws(
      () => docsCtrl.publishDocument(docA.id, { isPublic: false }, { principal: orgBAdmin }),
      ForbiddenException,
    );

    assert.throws(
      () => docsCtrl.archiveDocument(docA.id, { principal: orgBAdmin }),
      ForbiddenException,
    );
  });

  it('enforces organizationId in computeRetrievalScope and isolates tenant FAQs', () => {
    const state = new PlatformStateService();
    const authz = new AuthorizationService(state);
    const orgAAdmin = makePrincipal('org-alpha', 'user-a');
    const orgBAdmin = makePrincipal('org-beta', 'user-b');

    const scopeA = authz.computeRetrievalScope(orgAAdmin, 'GLOBAL');
    assert.equal(scopeA.organizationId, 'org-alpha');

    state.faqItems.set('faq-alpha-1', {
      id: 'faq-alpha-1',
      organizationId: 'org-alpha',
      applicationCode: 'GLOBAL',
      topicId: '',
      question: 'رمز خزانه آلفا چیست؟',
      answer: 'محرمانه آلفا',
      keywords: ['خزانه', 'آلفا'],
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const hitsA = state.findMatchingFaqs('خزانه آلفا', 'GLOBAL', orgAAdmin.organizationId);
    const hitsB = state.findMatchingFaqs('خزانه آلفا', 'GLOBAL', orgBAdmin.organizationId);
    assert.equal(hitsA.length, 1);
    assert.equal(hitsB.length, 0);
  });
});
