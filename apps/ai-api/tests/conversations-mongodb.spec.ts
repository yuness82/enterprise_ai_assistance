import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ConversationStorageService } from '../src/modules/conversations/conversation-storage.service';
import {
  ConversationStorageFailurePolicy,
  IdentityMode,
  SystemRole,
} from '@enterprise-ai/shared-types';

describe('Centralized Chat History, Conversation Logs & MongoDB Management', async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  const server = app.getHttpServer();
  const storage = moduleRef.get(ConversationStorageService);

  let superAdminToken = '';
  let ordinaryAdminToken = '';
  let user1Token = '';
  let user1Id = '';
  let publicToken = '';
  let user1ConvId = '';
  let publicConvId = '';

  it('bootstraps Super Admin, ordinary Admin, regular User, LOAN app, and Public session', async () => {
    await request(server)
      .post('/api/v1/setup/identity-mode')
      .send({ mode: IdentityMode.STANDALONE })
      .expect(201);

    await request(server)
      .post('/api/v1/setup/bootstrap-admin')
      .send({
        username: 'superadmin',
        password: 'SuperStrongPassword!2026',
        fullName: 'مدیر ارشد',
      })
      .expect(201);

    const saLogin = await request(server)
      .post('/api/v1/auth/local/login')
      .send({ username: 'superadmin', password: 'SuperStrongPassword!2026' })
      .expect(201);
    superAdminToken = saLogin.body.accessToken;

    // Create ordinary ADMIN (without purge_all permission)
    await request(server)
      .post('/api/v1/iam/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        username: 'conv.admin',
        password: 'AdminPassword!2026',
        fullName: 'مدیر مکالمات',
        roles: [SystemRole.ADMIN],
      })
      .expect(201);

    const oaLogin = await request(server)
      .post('/api/v1/auth/local/login')
      .send({ username: 'conv.admin', password: 'AdminPassword!2026' })
      .expect(201);
    ordinaryAdminToken = oaLogin.body.accessToken;

    // Create regular user
    const u1 = await request(server)
      .post('/api/v1/iam/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        username: 'sara.mohammadi',
        password: 'UserPassword!2026',
        fullName: 'سارا محمدی',
        allowedApplications: ['LOAN'],
      })
      .expect(201);
    user1Id = u1.body.id;

    const u1Login = await request(server)
      .post('/api/v1/auth/local/login')
      .send({ username: 'sara.mohammadi', password: 'UserPassword!2026' })
      .expect(201);
    user1Token = u1Login.body.accessToken;

    // Register LOAN app & enable public access
    await request(server)
      .post('/api/v1/registry/applications')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        code: 'LOAN',
        name: 'سیستم تسهیلات',
        baseUrl: 'https://loan.internal',
        publicAccessEnabled: true,
      })
      .expect(201);

    await request(server)
      .put('/api/v1/public-access/policy')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ globalEnabled: true })
      .expect(200);

    const pubSess = await request(server)
      .post('/api/v1/auth/public/session')
      .send({ applicationCode: 'LOAN' })
      .expect(201);
    publicToken = pubSess.body.token;
  });

  it('persists conversations, redacts secrets, and isolates user vs public sessions', async () => {
    const c1 = await request(server)
      .post('/api/v1/chat/message')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        message: 'شرایط وام چیست؟ Bearer secret_jwt_token_123 password=mysecret',
        context: { applicationCode: 'LOAN' },
      })
      .expect(201);
    user1ConvId = c1.body.conversationId;

    const cPub = await request(server)
      .post('/api/v1/chat/message')
      .set('Authorization', `Bearer ${publicToken}`)
      .send({
        message: 'راهنمای عمومی وام',
        context: { applicationCode: 'LOAN' },
      })
      .expect(201);
    publicConvId = cPub.body.conversationId;

    // Verify redaction
    const myConv = await request(server)
      .get(`/api/v1/conversations/my/${user1ConvId}`)
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);
    assert.ok(myConv.body.messages[0].content.includes('[REDACTED]'));
    assert.ok(!myConv.body.messages[0].content.includes('secret_jwt_token_123'));

    // Anonymous visitor cannot read authenticated user's conversation
    await request(server)
      .get(`/api/v1/conversations/my/${user1ConvId}`)
      .set('Authorization', `Bearer ${publicToken}`)
      .expect(403);

    // Regular user cannot access admin search
    await request(server)
      .get('/api/v1/conversations/admin/search')
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(403);

    // Admin can search & filter by applicationCode
    const searchRes = await request(server)
      .get('/api/v1/conversations/admin/search?applicationCode=LOAN')
      .set('Authorization', `Bearer ${ordinaryAdminToken}`)
      .expect(200);
    assert.equal(searchRes.body.total, 2);
  });

  it('enforces single, user-level, high-privilege global deletion, and preserves audit logs', async () => {
    // Ordinary ADMIN cannot run global purge-all
    await request(server)
      .post('/api/v1/conversations/admin/purge-all')
      .set('Authorization', `Bearer ${ordinaryAdminToken}`)
      .send({ confirmPurge: true, confirmationPhrase: 'DELETE_ALL_CONVERSATIONS' })
      .expect(403);

    // Single conversation delete (publicConvId)
    const delOne = await request(server)
      .delete(`/api/v1/conversations/admin/${publicConvId}`)
      .set('Authorization', `Bearer ${ordinaryAdminToken}`)
      .expect(200);
    assert.equal(delOne.body.deleted, true);

    // User-level delete requires confirm=true
    await request(server)
      .delete(`/api/v1/conversations/admin/users/${user1Id}`)
      .set('Authorization', `Bearer ${ordinaryAdminToken}`)
      .send({ confirm: false })
      .expect(400);

    const delUser = await request(server)
      .delete(`/api/v1/conversations/admin/users/${user1Id}`)
      .set('Authorization', `Bearer ${ordinaryAdminToken}`)
      .send({ confirm: true })
      .expect(200);
    assert.equal(delUser.body.deletedConversations, 1);

    // Super Admin global purge requires confirmationPhrase
    await request(server)
      .post('/api/v1/conversations/admin/purge-all')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ confirmPurge: true, confirmationPhrase: 'WRONG' })
      .expect(400);

    await request(server)
      .post('/api/v1/conversations/admin/purge-all')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ confirmPurge: true, confirmationPhrase: 'DELETE_ALL_CONVERSATIONS' })
      .expect(201);

    // Audit logs & registered apps remain intact after purge
    const auditRes = await request(server)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    assert.ok(auditRes.body.some((a: { action: string }) => a.action === 'GLOBAL_CONVERSATIONS_PURGED'));

    const appsRes = await request(server)
      .get('/api/v1/registry/applications')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    assert.equal(appsRes.body.length, 1);
  });

  it('handles MongoDB outage according to FAIL_OPEN_WITH_AUDIT and FAIL_CLOSED policies', async () => {
    storage.setSimulatedOutage(true);
    storage.setFailurePolicy(ConversationStorageFailurePolicy.FAIL_OPEN_WITH_AUDIT);

    const openRes = await request(server)
      .post('/api/v1/chat/message')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ message: 'تست اختلال', context: { applicationCode: 'LOAN' } })
      .expect(201);
    assert.ok(openRes.body.storageWarning);

    storage.setFailurePolicy(ConversationStorageFailurePolicy.FAIL_CLOSED);
    await request(server)
      .post('/api/v1/chat/message')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ message: 'تست اختلال بسته', context: { applicationCode: 'LOAN' } })
      .expect(503);

    storage.setSimulatedOutage(false);
    storage.setFailurePolicy(ConversationStorageFailurePolicy.FAIL_OPEN_WITH_AUDIT);
  });
});
