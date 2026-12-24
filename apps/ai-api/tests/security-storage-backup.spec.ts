import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { IdentityMode, SystemRole } from '@enterprise-ai/shared-types';

describe('Enterprise Security, Storage & Backup Management', async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  const server = app.getHttpServer();

  let superAdminToken = '';
  let ordinaryAdminToken = '';
  let createdBackupId = '';

  it('bootstraps Super Admin and ordinary Admin (without backup.restore)', async () => {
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

    const sa = await request(server)
      .post('/api/v1/auth/local/login')
      .send({ username: 'superadmin', password: 'SuperStrongPassword!2026' })
      .expect(201);
    superAdminToken = sa.body.accessToken;

    await request(server)
      .post('/api/v1/iam/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        username: 'sec.operator',
        password: 'OperatorPassword!2026',
        fullName: 'اپراتور پشتیبان',
        roles: [SystemRole.ADMIN],
      })
      .expect(201);

    const oa = await request(server)
      .post('/api/v1/auth/local/login')
      .send({ username: 'sec.operator', password: 'OperatorPassword!2026' })
      .expect(201);
    ordinaryAdminToken = oa.body.accessToken;
  });

  it('AC 1-3: enforces MongoDB IP/CIDR allowlist, rejects unauthorized sources, and masks credentials', async () => {
    const cfg = await request(server)
      .get('/api/v1/security/mongodb/config')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    assert.equal(cfg.body.password, undefined);
    assert.equal(cfg.body.passwordEncrypted, undefined);

    // Add specific CIDR allow rule and test evaluation
    await request(server)
      .post('/api/v1/security/mongodb/network-rules')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ cidr: '10.50.0.0/16', action: 'ALLOW', description: 'Internal App Subnet' })
      .expect(201);

    const allowedEval = await request(server)
      .post('/api/v1/security/mongodb/network-rules/evaluate')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ sourceIp: '10.50.12.4', service: 'ai-api' })
      .expect(201);
    assert.equal(allowedEval.body.allowed, true);

    const blockedEval = await request(server)
      .post('/api/v1/security/mongodb/network-rules/evaluate')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ sourceIp: '203.0.113.99', service: 'unknown-external' })
      .expect(201);
    assert.equal(blockedEval.body.allowed, false);
  });

  it('AC 4-5: supports visual directory browsing, blocks path traversal, and migrates with checksum verification', async () => {
    // Reject path traversal outside approved roots
    await request(server)
      .get('/api/v1/storage/browse?path=/etc/passwd')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(403);

    const browse = await request(server)
      .get('/api/v1/storage/browse')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    const rootPath = browse.body.currentPath;

    // Seed a sample file in current basePath
    const cfg = await request(server)
      .get('/api/v1/storage/config')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    const sourceBase = cfg.body.config.basePath;
    fs.mkdirSync(sourceBase, { recursive: true });
    fs.writeFileSync(path.join(sourceBase, 'circular-1405.txt'), 'بخشنامه آزمایشی');

    // Create new target directory and execute controlled migration
    const mkdirRes = await request(server)
      .post('/api/v1/storage/mkdir')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ parentPath: rootPath, folderName: 'migrated-docs' })
      .expect(201);

    const plan = await request(server)
      .post('/api/v1/storage/migrate/plan')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ newBasePath: mkdirRes.body.path })
      .expect(201);
    assert.ok(plan.body.fileCount >= 1);

    const mig = await request(server)
      .post('/api/v1/storage/migrate/execute')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ newBasePath: mkdirRes.body.path, confirm: true })
      .expect(201);
    assert.ok(mig.body.verifiedFiles >= 1);
    assert.equal(mig.body.sourcePreserved, true);
    assert.ok(fs.existsSync(path.join(mkdirRes.body.path, 'circular-1405.txt')));
  });

  it('AC 6-12: creates encrypted verified backup, manages schedules, blocks ordinary restore, and executes Super Admin restore with audit', async () => {
    // Immediate backup
    const bak = await request(server)
      .post('/api/v1/backups/create-now')
      .set('Authorization', `Bearer ${ordinaryAdminToken}`)
      .send({ databaseId: 'db-mongodb', compressed: true, encrypted: true })
      .expect(201);
    createdBackupId = bak.body.id;
    assert.equal(bak.body.status, 'VERIFIED');
    assert.equal(bak.body.encrypted, true);
    assert.ok(fs.existsSync(bak.body.filePath));

    // Verify integrity
    const ver = await request(server)
      .post(`/api/v1/backups/${createdBackupId}/verify`)
      .set('Authorization', `Bearer ${ordinaryAdminToken}`)
      .expect(201);
    assert.equal(ver.body.valid, true);

    // Schedule creation + pause/resume
    const sch = await request(server)
      .post('/api/v1/backups/schedules')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        databaseId: 'db-mongodb',
        scope: 'FULL',
        destinationId: 'dest-default',
        frequency: 'DAILY',
        compressed: true,
        encrypted: true,
        retentionDays: 30,
        keepLastN: 3,
        retryOnFailure: true,
      })
      .expect(201);
    assert.equal(sch.body.status, 'ACTIVE');

    await request(server)
      .patch(`/api/v1/backups/schedules/${sch.body.id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'PAUSED' })
      .expect(200);

    // Ordinary admin cannot restore
    await request(server)
      .post('/api/v1/backups/restore')
      .set('Authorization', `Bearer ${ordinaryAdminToken}`)
      .send({ backupId: createdBackupId, confirmRestore: true })
      .expect(403);

    // Deleting the only verified backup must be blocked
    await request(server)
      .delete(`/api/v1/backups/${createdBackupId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(403);

    // Super Admin restore creates pre-restore safety backup and succeeds
    const rst = await request(server)
      .post('/api/v1/backups/restore')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ backupId: createdBackupId, confirmRestore: true })
      .expect(201);
    assert.equal(rst.body.restored, true);
    assert.ok(rst.body.preRestoreBackupId);

    // Independent audit log recorded all sensitive actions
    const audit = await request(server)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    const actions = audit.body.map((a: { action: string }) => a.action);
    assert.ok(actions.includes('MONGODB_IP_ALLOWLIST_CHANGED'));
    assert.ok(actions.includes('STORAGE_MIGRATION_COMPLETED'));
    assert.ok(actions.includes('DATABASE_BACKUP_CREATED'));
    assert.ok(actions.includes('DATABASE_RESTORE_EXECUTED'));
  });
});
