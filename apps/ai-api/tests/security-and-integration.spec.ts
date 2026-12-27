import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  DocumentClassification,
  IdentityMode,
  PrincipalType,
} from '@enterprise-ai/shared-types';

describe('Enterprise AI API — Scenarios D, F, H Security & Integration', async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  const server = app.getHttpServer();

  let adminToken = '';
  let userToken = '';
  let publicToken = '';
  let privateDocId = '';
  let publicDocId = '';
  let userConversationId = '';

  it('Scenario D: Setup Wizard rejects weak default password and bootstraps Super Admin once', async () => {
    await request(server)
      .post('/api/v1/setup/identity-mode')
      .send({ mode: IdentityMode.STANDALONE })
      .expect(201);

    // Reject weak/default password
    await request(server)
      .post('/api/v1/setup/bootstrap-admin')
      .send({ username: 'superadmin', password: 'admin123', fullName: 'مدیر ارشد' })
      .expect(400);

    // Bootstrap valid Super Admin
    const res = await request(server)
      .post('/api/v1/setup/bootstrap-admin')
      .send({
        username: 'superadmin',
        password: 'StrongEnterprisePassword!2026',
        fullName: 'مدیر ارشد سیستم',
      })
      .expect(201);
    assert.equal(res.body.setupCompleted, true);

    // Bootstrap must be permanently disabled afterward
    await request(server)
      .post('/api/v1/setup/bootstrap-admin')
      .send({
        username: 'hacker',
        password: 'AnotherStrongPassword!2026',
        fullName: 'Hacker',
      })
      .expect(403);

    // Login as Super Admin
    const loginRes = await request(server)
      .post('/api/v1/auth/local/login')
      .send({ username: 'superadmin', password: 'StrongEnterprisePassword!2026' })
      .expect(201);
    adminToken = loginRes.body.accessToken;
    assert.ok(adminToken);
  });

  it('Scenario D/F: Registers LOAN app, menus, local user, and documents with public isolation', async () => {
    // Create LOAN app (public access disabled initially)
    await request(server)
      .post('/api/v1/registry/applications')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'LOAN',
        name: 'سیستم مدیریت تسهیلات',
        baseUrl: 'https://loan.internal.local',
        publicAccessEnabled: false,
      })
      .expect(201);

    // Public session must be rejected while disabled
    await request(server)
      .post('/api/v1/auth/public/session')
      .send({ applicationCode: 'LOAN' })
      .expect(403);

    // Create menus (one public, one internal)
    await request(server)
      .post('/api/v1/registry/menus')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        applicationCode: 'LOAN',
        code: 'LOAN_GUIDE',
        title: 'راهنمای دریافت تسهیلات',
        route: '/public/loan-guide',
        keywordsFa: ['تسهیلات', 'وام', 'راهنما'],
        isPublic: true,
      })
      .expect(201);

    await request(server)
      .post('/api/v1/registry/menus')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        applicationCode: 'LOAN',
        code: 'LOAN_BALANCE',
        title: 'مشاهده مانده وام پرسنلی',
        route: '/employee/loan-balance',
        keywordsFa: ['مانده وام', 'اقساط پرسنلی'],
        isPublic: false,
      })
      .expect(201);

    // Create internal user
    await request(server)
      .post('/api/v1/iam/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'ali.rezaei',
        password: 'EmployeePass!2026',
        fullName: 'علی رضایی',
        allowedApplications: ['LOAN'],
      })
      .expect(201);

    const userLogin = await request(server)
      .post('/api/v1/auth/local/login')
      .send({ username: 'ali.rezaei', password: 'EmployeePass!2026' })
      .expect(201);
    userToken = userLogin.body.accessToken;

    // Upload private internal document and public document
    const privDoc = await request(server)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'آیین‌نامه محرمانه تسهیلات پرسنلی',
        applicationCode: 'LOAN',
        classification: DocumentClassification.CONFIDENTIAL,
      })
      .expect(201);
    privateDocId = privDoc.body.id;

    const pubDoc = await request(server)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'راهنمای عمومی شرایط وام',
        applicationCode: 'LOAN',
        classification: DocumentClassification.PUBLIC,
      })
      .expect(201);
    publicDocId = pubDoc.body.id;

    // Publishing as public without explicit confirmation must fail
    await request(server)
      .post(`/api/v1/documents/${publicDocId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isPublic: true, confirmPublicExposure: false })
      .expect(400);

    // Publish with explicit confirmation
    await request(server)
      .post(`/api/v1/documents/${publicDocId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isPublic: true, confirmPublicExposure: true })
      .expect(201);
  });

  it('Scenario F & H: Enables Public Access and verifies strict isolation against unauthorized access', async () => {
    await request(server)
      .put('/api/v1/public-access/policy')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ globalEnabled: true })
      .expect(200);

    await request(server)
      .put('/api/v1/public-access/applications/LOAN')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ publicAccessEnabled: true })
      .expect(200);

    const pubSess = await request(server)
      .post('/api/v1/auth/public/session')
      .send({ applicationCode: 'LOAN' })
      .expect(201);
    publicToken = pubSess.body.token;
    assert.equal(pubSess.body.principalType, PrincipalType.ANONYMOUS_PUBLIC);

    // Public user sees ONLY public documents
    const docsRes = await request(server)
      .get('/api/v1/documents')
      .set('Authorization', `Bearer ${publicToken}`)
      .expect(200);
    assert.equal(docsRes.body.length, 1);
    assert.equal(docsRes.body[0].id, publicDocId);

    // Public user navigation sees ONLY public menus
    const navRes = await request(server)
      .post('/api/v1/registry/navigation/resolve')
      .set('Authorization', `Bearer ${publicToken}`)
      .send({ query: 'وام', applicationCode: 'LOAN' })
      .expect(201);
    assert.ok(navRes.body.every((m: { isPublic: boolean }) => m.isPublic === true));
    assert.ok(!navRes.body.some((m: { menuCode: string }) => m.menuCode === 'LOAN_BALANCE'));

    // Public user cannot access admin endpoints (Scenario H)
    await request(server)
      .get('/api/v1/iam/users')
      .set('Authorization', `Bearer ${publicToken}`)
      .expect(403);

    // Authenticated employee creates a conversation
    const chatRes = await request(server)
      .post('/api/v1/chat/message')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ message: 'مانده وام پرسنلی کجاست؟', context: { applicationCode: 'LOAN' } })
      .expect(201);
    userConversationId = chatRes.body.conversationId;

    // SSE Streaming endpoint emits delta tokens and done event
    const streamRes = await request(server)
      .post('/api/v1/chat/stream')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ message: 'مانده وام پرسنلی کجاست؟', context: { applicationCode: 'LOAN' } })
      .expect(201);
    assert.ok(streamRes.headers['content-type'].includes('text/event-stream'));
    assert.ok(streamRes.text.includes('event: delta'));
    assert.ok(streamRes.text.includes('event: done'));

    // Public user cannot read employee's conversation (Scenario H)
    await request(server)
      .get(`/api/v1/chat/conversations/${userConversationId}/messages`)
      .set('Authorization', `Bearer ${publicToken}`)
      .expect(403);

    // Logout revokes token
    await request(server)
      .post('/api/v1/auth/local/logout')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(201);

    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(401);
  });
});
