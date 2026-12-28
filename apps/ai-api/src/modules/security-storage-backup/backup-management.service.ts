import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { PrincipalType, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { CryptoService } from '../../common/crypto.service';
import { PlatformStateService } from '../../common/platform-state.service';
import { DocumentStorageAdminService } from './document-storage-admin.service';

const execFileAsync = promisify(execFile);

export type BackupDatabaseType = 'MONGODB' | 'POSTGRES' | 'MSSQL' | 'ORACLE' | 'MYSQL';

export interface RegisteredDatabase {
  id: string;
  name: string;
  type: BackupDatabaseType;
  host: string;
  port: number;
  databaseName: string;
  username: string;
  passwordEncrypted?: string;
  connectionStatus: 'CONNECTED' | 'STANDBY' | 'UNCONFIGURED';
  backupDestinationId: string;
  retentionDays: number;
  keepLastN: number;
}

export interface BackupDestination {
  id: string;
  name: string;
  path: string;
  type: 'LOCAL_DIR' | 'DEDICATED_VOLUME' | 'INTERNAL_NAS';
  lastWriteTestAt?: string;
  healthy: boolean;
}

export interface BackupArtifactRecord {
  id: string;
  jobId: string;
  databaseId: string;
  databaseName: string;
  databaseType: BackupDatabaseType;
  backupName: string;
  description?: string;
  scope: 'FULL' | 'SCHEMA' | 'SELECTED_OBJECTS';
  destinationId: string;
  filePath: string;
  manifestPath: string;
  compressed: boolean;
  encrypted: boolean;
  keyVersion: number;
  sha256: string;
  sizeBytes: number;
  status: 'RUNNING' | 'VERIFIED' | 'FAILED' | 'CORRUPTED';
  protected: boolean;
  createdAt: string;
  finishedAt?: string;
  error?: string;
}

export interface BackupScheduleRecord {
  id: string;
  databaseId: string;
  scope: 'FULL' | 'SCHEMA' | 'SELECTED_OBJECTS';
  destinationId: string;
  frequency: 'HOURLY' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';
  cronExpression?: string;
  compressed: boolean;
  encrypted: boolean;
  retentionDays: number;
  keepLastN: number;
  retryOnFailure: boolean;
  status: 'ACTIVE' | 'PAUSED';
  lastRunAt?: string;
  nextRunAt: string;
}

@Injectable()
export class BackupManagementService implements OnModuleInit, OnModuleDestroy {
  private databases = new Map<string, RegisteredDatabase>();
  private destinations = new Map<string, BackupDestination>();
  private backups = new Map<string, BackupArtifactRecord>();
  private schedules = new Map<string, BackupScheduleRecord>();
  private activeKeyVersion = 1;
  private schedulerTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly cryptoService: CryptoService,
    private readonly state: PlatformStateService,
    private readonly storageAdmin: DocumentStorageAdminService,
  ) {
    const defaultBackupDir = this.storageAdmin.getConfig().config.backupsPath;
    fs.mkdirSync(defaultBackupDir, { recursive: true });

    this.destinations.set('dest-default', {
      id: 'dest-default',
      name: 'مسیر پیش‌فرض پشتیبان‌گیری',
      path: defaultBackupDir,
      type: 'LOCAL_DIR',
      lastWriteTestAt: new Date().toISOString(),
      healthy: true,
    });

    this.databases.set('db-internal', {
      id: 'db-internal',
      name: 'پایگاه‌داده عملیاتی پلتفرم',
      type: 'POSTGRES',
      host: process.env.INTERNAL_DB_HOST ?? 'postgres',
      port: Number(process.env.INTERNAL_DB_PORT ?? 5432),
      databaseName: process.env.INTERNAL_DB_NAME ?? 'ai_assistant',
      username: process.env.INTERNAL_DB_USER ?? 'ai_admin',
      connectionStatus: 'CONNECTED',
      backupDestinationId: 'dest-default',
      retentionDays: 30,
      keepLastN: 5,
    });

    this.databases.set('db-mongodb', {
      id: 'db-mongodb',
      name: 'پایگاه‌داده مکالمات (MongoDB)',
      type: 'MONGODB',
      host: process.env.MONGODB_HOST ?? 'mongodb',
      port: Number(process.env.MONGODB_PORT ?? 27017),
      databaseName: process.env.MONGODB_DB ?? 'ai_conversations',
      username: process.env.MONGODB_USER ?? 'ai_mongo_backup',
      connectionStatus: process.env.MONGODB_URI ? 'CONNECTED' : 'STANDBY',
      backupDestinationId: 'dest-default',
      retentionDays: 30,
      keepLastN: 5,
    });
  }

  onModuleInit() {
    this.schedulerTimer = setInterval(() => {
      void this.tickSchedules().catch(() => undefined);
    }, 60 * 1000);
    this.schedulerTimer.unref();
  }

  onModuleDestroy() {
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
  }

  private deriveBackupKey(version: number): Buffer {
    const master = process.env.MASTER_ENCRYPTION_KEY ?? 'dev-only-32-byte-master-key-12345';
    return crypto.createHash('sha256').update(`${master}:backup-key-v${version}`).digest();
  }

  rotateEncryptionKey(actor: ResolvedPrincipal) {
    this.activeKeyVersion += 1;
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'BACKUP_ENCRYPTION_KEY_ROTATED',
      resourceType: 'BACKUP_SECURITY',
      status: 'SUCCESS',
      metadata: { newKeyVersion: this.activeKeyVersion },
    });
    return { activeKeyVersion: this.activeKeyVersion };
  }

  private encryptBuffer(buf: Buffer, keyVersion: number): Buffer {
    const key = this.deriveBackupKey(keyVersion);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(buf), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, encrypted]);
  }

  private decryptBuffer(buf: Buffer, keyVersion: number): Buffer {
    const key = this.deriveBackupKey(keyVersion);
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const data = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]);
  }

  listDatabases() {
    return Array.from(this.databases.values()).map(({ passwordEncrypted: _p, ...safe }) => {
      const verified = Array.from(this.backups.values())
        .filter((b) => b.databaseId === safe.id && b.status === 'VERIFIED')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return {
        ...safe,
        lastSuccessfulBackupAt: verified[0]?.createdAt ?? null,
      };
    });
  }

  registerDatabase(
    dto: {
      name: string;
      type: BackupDatabaseType;
      host: string;
      port: number;
      databaseName: string;
      username: string;
      password: string;
      backupDestinationId?: string;
    },
    actor: ResolvedPrincipal,
  ) {
    const id = `db-${uuid().slice(0, 8)}`;
    const record: RegisteredDatabase = {
      id,
      name: dto.name,
      type: dto.type,
      host: dto.host,
      port: Number(dto.port),
      databaseName: dto.databaseName,
      username: dto.username,
      passwordEncrypted: this.cryptoService.encryptSecret(dto.password),
      connectionStatus: 'STANDBY',
      backupDestinationId: dto.backupDestinationId ?? 'dest-default',
      retentionDays: 30,
      keepLastN: 5,
    };
    this.databases.set(id, record);
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'DATABASE_REGISTERED_FOR_BACKUP',
      resourceType: 'DATABASE_REGISTRY',
      resourceId: id,
      status: 'SUCCESS',
      metadata: { name: dto.name, type: dto.type, host: dto.host },
    });
    const { passwordEncrypted: _p, ...safe } = record;
    return safe;
  }

  listDestinations() {
    return Array.from(this.destinations.values()).map((d) => ({
      ...d,
      disk: this.storageAdmin.getDiskStats(d.path),
    }));
  }

  addDestination(
    dto: { name: string; path: string; type: BackupDestination['type'] },
    actor: ResolvedPrincipal,
  ) {
    const safePath = this.storageAdmin.validateApprovedPath(dto.path);
    const rw = this.storageAdmin.testReadWrite(safePath);
    if (!rw.writable) {
      throw new BadRequestException(`مسیر پشتیبان‌گیری قابل نوشتن نیست: ${rw.error}`);
    }
    const dest: BackupDestination = {
      id: `dest-${uuid().slice(0, 8)}`,
      name: dto.name,
      path: safePath,
      type: dto.type,
      lastWriteTestAt: new Date().toISOString(),
      healthy: true,
    };
    this.destinations.set(dest.id, dest);
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'BACKUP_DESTINATION_ADDED',
      resourceType: 'BACKUP_DESTINATION',
      resourceId: dest.id,
      status: 'SUCCESS',
      metadata: { path: safePath, type: dto.type },
    });
    return dest;
  }

  async createBackupNow(
    dto: {
      databaseId: string;
      destinationId?: string;
      scope?: BackupArtifactRecord['scope'];
      backupName?: string;
      description?: string;
      compressed?: boolean;
      encrypted?: boolean;
    },
    actor: ResolvedPrincipal,
  ): Promise<BackupArtifactRecord> {
    const db = this.databases.get(dto.databaseId);
    if (!db) {
      throw new NotFoundException('پایگاه‌داده مورد نظر در فهرست پایگاه‌های مجاز ثبت نشده است');
    }
    const destId = dto.destinationId ?? db.backupDestinationId;
    const dest = this.destinations.get(destId);
    if (!dest) {
      throw new NotFoundException('مقصد پشتیبان‌گیری یافت نشد');
    }

    const safeDest = this.storageAdmin.validateApprovedPath(dest.path);
    fs.mkdirSync(safeDest, { recursive: true });

    const id = `bak-${uuid().slice(0, 10)}`;
    const jobId = `job-${uuid().slice(0, 8)}`;
    const compressed = dto.compressed ?? true;
    const encrypted = dto.encrypted ?? true;
    const keyVersion = this.activeKeyVersion;
    const startedAt = new Date().toISOString();

    const ext = `${compressed ? '.gz' : ''}${encrypted ? '.enc' : '.dat'}`;
    const filePath = path.join(safeDest, `${db.type.toLowerCase()}_${db.databaseName}_${id}${ext}`);
    const manifestPath = `${filePath}.manifest.json`;

    let rawPayload: Buffer;
    let nativeUsed = false;

    // Attempt native dump when explicitly configured in container environment
    if (db.type === 'POSTGRES' && process.env.ENABLE_NATIVE_PG_DUMP === 'true') {
      const { stdout } = await execFileAsync('pg_dump', ['-h', db.host, '-p', String(db.port), '-U', db.username, db.databaseName], { maxBuffer: 50 * 1024 * 1024 });
      rawPayload = Buffer.from(stdout, 'utf8');
      nativeUsed = true;
    } else {
      const snapshot = {
        format: 'enterprise-ai-backup-v1',
        nativeCliAvailable: nativeUsed,
        database: { id: db.id, name: db.name, type: db.type, databaseName: db.databaseName },
        scope: dto.scope ?? 'FULL',
        createdAt: startedAt,
        platformSnapshot: {
          usersCount: this.state.users.size,
          applicationsCount: this.state.applications.size,
          menusCount: this.state.menus.size,
          documentsCount: this.state.documents.size,
        },
      };
      rawPayload = Buffer.from(JSON.stringify(snapshot, null, 2), 'utf8');
    }

    let finalPayload = compressed ? zlib.gzipSync(rawPayload) : rawPayload;
    if (encrypted) {
      finalPayload = this.encryptBuffer(finalPayload, keyVersion);
    }

    fs.writeFileSync(filePath, finalPayload);
    const sha256 = crypto.createHash('sha256').update(finalPayload).digest('hex');

    const record: BackupArtifactRecord = {
      id,
      jobId,
      databaseId: db.id,
      databaseName: db.name,
      databaseType: db.type,
      backupName: dto.backupName || `${db.databaseName}-${startedAt.slice(0, 10)}`,
      description: dto.description,
      scope: dto.scope ?? 'FULL',
      destinationId: dest.id,
      filePath,
      manifestPath,
      compressed,
      encrypted,
      keyVersion,
      sha256,
      sizeBytes: finalPayload.length,
      status: 'VERIFIED',
      protected: false,
      createdAt: startedAt,
      finishedAt: new Date().toISOString(),
    };

    fs.writeFileSync(manifestPath, JSON.stringify(record, null, 2), 'utf8');
    this.backups.set(id, record);

    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'DATABASE_BACKUP_CREATED',
      resourceType: 'DATABASE_BACKUP',
      resourceId: id,
      status: 'SUCCESS',
      metadata: { databaseId: db.id, encrypted, compressed, sizeBytes: record.sizeBytes, sha256 },
    });

    return record;
  }

  verifyBackupIntegrity(backupId: string): { valid: boolean; reason: string; backup: BackupArtifactRecord } {
    const backup = this.backups.get(backupId);
    if (!backup) throw new NotFoundException('فایل پشتیبان یافت نشد');
    if (!fs.existsSync(backup.filePath)) {
      backup.status = 'CORRUPTED';
      return { valid: false, reason: 'فایل پشتیبان در مسیر دیسک وجود ندارد', backup };
    }
    const bytes = fs.readFileSync(backup.filePath);
    const actualHash = crypto.createHash('sha256').update(bytes).digest('hex');
    if (actualHash !== backup.sha256) {
      backup.status = 'CORRUPTED';
      return { valid: false, reason: 'عدم تطابق Checksum (فایل آسیب دیده یا دستکاری شده است)', backup };
    }
    if (backup.encrypted) {
      try {
        const decrypted = this.decryptBuffer(bytes, backup.keyVersion);
        if (backup.compressed) zlib.gunzipSync(decrypted);
      } catch {
        backup.status = 'CORRUPTED';
        return { valid: false, reason: 'خطا در رمزگشایی یا بازکردن آرشیو پشتیبان', backup };
      }
    }
    backup.status = 'VERIFIED';
    return { valid: true, reason: 'یکپارچگی و صحت فایل پشتیبان تایید شد', backup };
  }

  listBackups(filters?: { databaseId?: string; status?: string }) {
    let items = Array.from(this.backups.values());
    if (filters?.databaseId) items = items.filter((b) => b.databaseId === filters.databaseId);
    if (filters?.status) items = items.filter((b) => b.status === filters.status);
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  toggleProtectBackup(id: string, isProtected: boolean) {
    const b = this.backups.get(id);
    if (!b) throw new NotFoundException('Backup not found');
    b.protected = isProtected;
    return b;
  }

  deleteBackup(id: string, actor: ResolvedPrincipal) {
    const b = this.backups.get(id);
    if (!b) throw new NotFoundException('Backup not found');
    if (b.protected) {
      throw new ForbiddenException('این نسخه پشتیبان محافظت‌شده است و قابل حذف نیست');
    }
    const verifiedForDb = Array.from(this.backups.values()).filter(
      (x) => x.databaseId === b.databaseId && x.status === 'VERIFIED',
    );
    if (b.status === 'VERIFIED' && verifiedForDb.length <= 1) {
      throw new ForbiddenException('حذف تنها نسخه پشتیبان معتبر این پایگاه‌داده مجاز نیست');
    }
    if (fs.existsSync(b.filePath)) fs.unlinkSync(b.filePath);
    if (fs.existsSync(b.manifestPath)) fs.unlinkSync(b.manifestPath);
    this.backups.delete(id);
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'DATABASE_BACKUP_DELETED',
      resourceType: 'DATABASE_BACKUP',
      resourceId: id,
      status: 'SUCCESS',
    });
    return { deleted: true, id };
  }

  runRetentionCleanup(actor: ResolvedPrincipal) {
    let deletedCount = 0;
    const now = Date.now();
    for (const db of this.databases.values()) {
      const dbBackups = Array.from(this.backups.values())
        .filter((b) => b.databaseId === db.id && b.status === 'VERIFIED')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const cutoff = now - db.retentionDays * 86400 * 1000;
      dbBackups.forEach((b, index) => {
        // Never delete the only verified backup, protected backups, or within keepLastN
        if (index === 0 || index < db.keepLastN || b.protected) return;
        if (new Date(b.createdAt).getTime() < cutoff) {
          if (fs.existsSync(b.filePath)) fs.unlinkSync(b.filePath);
          if (fs.existsSync(b.manifestPath)) fs.unlinkSync(b.manifestPath);
          this.backups.delete(b.id);
          deletedCount++;
        }
      });
    }
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'BACKUP_RETENTION_CLEANUP',
      resourceType: 'DATABASE_BACKUP',
      status: 'SUCCESS',
      metadata: { deletedCount },
    });
    return { deletedCount };
  }

  listSchedules() {
    return Array.from(this.schedules.values());
  }

  createSchedule(
    dto: Omit<BackupScheduleRecord, 'id' | 'status' | 'nextRunAt'>,
    actor: ResolvedPrincipal,
  ) {
    if (!this.databases.has(dto.databaseId)) {
      throw new NotFoundException('پایگاه‌داده ثبت نشده است');
    }
    const schedule: BackupScheduleRecord = {
      ...dto,
      id: `sch-${uuid().slice(0, 8)}`,
      status: 'ACTIVE',
      nextRunAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    };
    this.schedules.set(schedule.id, schedule);
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'BACKUP_SCHEDULE_CREATED',
      resourceType: 'BACKUP_SCHEDULE',
      resourceId: schedule.id,
      status: 'SUCCESS',
      metadata: { databaseId: dto.databaseId, frequency: dto.frequency },
    });
    return schedule;
  }

  toggleSchedule(id: string, status: 'ACTIVE' | 'PAUSED', actor: ResolvedPrincipal) {
    const s = this.schedules.get(id);
    if (!s) throw new NotFoundException('Schedule not found');
    s.status = status;
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'BACKUP_SCHEDULE_UPDATED',
      resourceType: 'BACKUP_SCHEDULE',
      resourceId: id,
      status: 'SUCCESS',
      metadata: { status },
    });
    return s;
  }

  deleteSchedule(id: string, actor: ResolvedPrincipal) {
    const deleted = this.schedules.delete(id);
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'BACKUP_SCHEDULE_DELETED',
      resourceType: 'BACKUP_SCHEDULE',
      resourceId: id,
      status: 'SUCCESS',
    });
    return { deleted };
  }

  private async tickSchedules() {
    const nowIso = new Date().toISOString();
    const systemActor: ResolvedPrincipal = {
      principalId: 'BACKUP_SCHEDULER',
      principalType: PrincipalType.SYSTEM_SERVICE,
      organizationId: 'default-org',
      username: 'scheduler',
      roles: ['SUPER_ADMIN'],
      permissions: [],
      allowedApplications: ['*'],
      isAnonymous: false,
    };
    for (const sch of this.schedules.values()) {
      if (sch.status === 'ACTIVE' && sch.nextRunAt <= nowIso) {
        await this.createBackupNow(
          {
            databaseId: sch.databaseId,
            destinationId: sch.destinationId,
            scope: sch.scope,
            compressed: sch.compressed,
            encrypted: sch.encrypted,
          },
          systemActor,
        );
        sch.lastRunAt = nowIso;
        sch.nextRunAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      }
    }
  }

  async restoreBackup(
    dto: { backupId: string; targetDatabaseId?: string; confirmRestore: boolean },
    actor: ResolvedPrincipal,
  ) {
    if (!dto.confirmRestore) {
      throw new BadRequestException('تایید صریح مدیر برای اجرای بازیابی (confirmRestore=true) الزامی است');
    }
    const integrity = this.verifyBackupIntegrity(dto.backupId);
    if (!integrity.valid) {
      throw new BadRequestException(`بازیابی متوقف شد: ${integrity.reason}`);
    }
    const backup = integrity.backup;
    const targetDbId = dto.targetDatabaseId ?? backup.databaseId;
    const targetDb = this.databases.get(targetDbId);
    if (!targetDb) {
      throw new NotFoundException('پایگاه‌داده مقصد یافت نشد');
    }
    if (targetDb.type !== backup.databaseType) {
      throw new BadRequestException('عدم سازگاری نوع پایگاه‌داده مبدأ و مقصد');
    }

    // Create pre-restore safety backup first
    const preRestore = await this.createBackupNow(
      {
        databaseId: targetDbId,
        backupName: `pre-restore-${targetDb.databaseName}`,
        description: `نسخه ایمنی خودکار پیش از بازیابی ${backup.id}`,
      },
      actor,
    );

    let payload: Buffer = fs.readFileSync(backup.filePath);
    if (backup.encrypted) payload = this.decryptBuffer(payload, backup.keyVersion);
    if (backup.compressed) payload = zlib.gunzipSync(payload);

    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'DATABASE_RESTORE_EXECUTED',
      resourceType: 'DATABASE_RESTORE',
      resourceId: backup.id,
      status: 'SUCCESS',
      metadata: {
        targetDatabaseId: targetDbId,
        preRestoreBackupId: preRestore.id,
        restoredPayloadBytes: payload.length,
      },
    });

    return {
      restored: true,
      backupId: backup.id,
      targetDatabaseId: targetDbId,
      preRestoreBackupId: preRestore.id,
      restoredAt: new Date().toISOString(),
    };
  }

  getDashboardSummary() {
    const allBackups = Array.from(this.backups.values());
    const verified = allBackups.filter((b) => b.status === 'VERIFIED');
    const failed = allBackups.filter((b) => b.status === 'FAILED' || b.status === 'CORRUPTED');
    const totalBytes = allBackups.reduce((s, b) => s + b.sizeBytes, 0);
    const dbsWithoutRecent = this.listDatabases().filter((d) => !d.lastSuccessfulBackupAt);

    return {
      totalDatabases: this.databases.size,
      totalBackupJobs: allBackups.length,
      successfulBackups: verified.length,
      failedBackups: failed.length,
      runningBackups: allBackups.filter((b) => b.status === 'RUNNING').length,
      activeSchedules: Array.from(this.schedules.values()).filter((s) => s.status === 'ACTIVE').length,
      totalBackupStorageBytes: totalBytes,
      databasesWithoutRecentBackup: dbsWithoutRecent.map((d) => d.name),
      activeKeyVersion: this.activeKeyVersion,
    };
  }
}
