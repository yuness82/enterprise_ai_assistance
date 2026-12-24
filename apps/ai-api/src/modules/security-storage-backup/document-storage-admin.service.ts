import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../../common/platform-state.service';

export interface StorageLocationConfig {
  backendType: 'LOCAL_FS' | 'MOUNTED_VOLUME' | 'INTERNAL_NAS';
  basePath: string;
  originalsPath: string;
  processedPath: string;
  ocrOutputPath: string;
  tempPath: string;
  archivesPath: string;
  backupsPath: string;
  exportsPath: string;
  quotaBytes: number;
  maxFileSizeBytes: number;
  allowedExtensions: string[];
  retentionDays: number;
}

export interface MigrationPlan {
  sourcePath: string;
  targetPath: string;
  fileCount: number;
  totalBytes: number;
  targetFreeBytes: number;
  hasSufficientSpace: boolean;
  targetWritable: boolean;
}

@Injectable()
export class DocumentStorageAdminService {
  private readonly approvedRoots: string[];
  private config: StorageLocationConfig;
  private lastMigration: {
    sourcePath: string;
    targetPath: string;
    verifiedFiles: number;
    completedAt: string;
    sourcePreserved: boolean;
  } | null = null;

  constructor(private readonly state: PlatformStateService) {
    const rawRoots = process.env.APPROVED_STORAGE_ROOTS;
    this.approvedRoots = (rawRoots
      ? rawRoots.split(',').map((r) => path.resolve(r.trim()))
      : [
          path.resolve(process.cwd(), 'tmp', 'storage-root'),
          path.resolve(process.cwd(), 'tmp', 'backup-root'),
        ]
    ).filter(Boolean);

    for (const root of this.approvedRoots) {
      fs.mkdirSync(root, { recursive: true });
    }

    const defaultBase = path.join(this.approvedRoots[0], 'documents');
    fs.mkdirSync(defaultBase, { recursive: true });

    this.config = {
      backendType: 'LOCAL_FS',
      basePath: defaultBase,
      originalsPath: path.join(defaultBase, 'originals'),
      processedPath: path.join(defaultBase, 'processed'),
      ocrOutputPath: path.join(defaultBase, 'ocr'),
      tempPath: path.join(defaultBase, 'temp'),
      archivesPath: path.join(defaultBase, 'archives'),
      backupsPath: path.join(this.approvedRoots[1] ?? this.approvedRoots[0], 'backups'),
      exportsPath: path.join(defaultBase, 'exports'),
      quotaBytes: 500 * 1024 * 1024 * 1024,
      maxFileSizeBytes: 100 * 1024 * 1024,
      allowedExtensions: ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.png', '.jpg', '.jpeg'],
      retentionDays: 365,
    };
  }

  getApprovedRoots(): string[] {
    return [...this.approvedRoots];
  }

  /**
   * Server-side path validation preventing path traversal and symlink escapes.
   */
  validateApprovedPath(requestedPath: string): string {
    if (!requestedPath || typeof requestedPath !== 'string') {
      throw new BadRequestException('مسیر انتخاب‌شده نامعتبر است');
    }
    if (requestedPath.includes('\0')) {
      throw new ForbiddenException('کاراکتر غیرمجاز در مسیر');
    }
    const resolved = path.resolve(requestedPath);
    const inApprovedRoot = this.approvedRoots.some((root) => {
      const rel = path.relative(root, resolved);
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    });
    if (!inApprovedRoot) {
      throw new ForbiddenException(
        `مسیر «${requestedPath}» خارج از ریشه‌های مجاز ذخیره‌سازی سرور است و مسدود شد.`,
      );
    }

    if (fs.existsSync(resolved)) {
      const real = fs.realpathSync(resolved);
      const realAllowed = this.approvedRoots.some((root) => {
        const realRoot = fs.existsSync(root) ? fs.realpathSync(root) : root;
        const rel = path.relative(realRoot, real);
        return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
      });
      if (!realAllowed) {
        throw new ForbiddenException('دسترسی به پیوند نمادین (Symlink) خارج از ریشه مجاز مسدود شد.');
      }
    }
    return resolved;
  }

  getDiskStats(targetPath: string): { totalBytes: number; freeBytes: number; usedBytes: number } {
    const safe = this.validateApprovedPath(targetPath);
    const checkDir = fs.existsSync(safe) ? safe : path.dirname(safe);
    try {
      const stat = fs.statfsSync(checkDir);
      const totalBytes = stat.blocks * stat.bsize;
      const freeBytes = stat.bavail * stat.bsize;
      return { totalBytes, freeBytes, usedBytes: Math.max(0, totalBytes - freeBytes) };
    } catch {
      return { totalBytes: 0, freeBytes: 0, usedBytes: 0 };
    }
  }

  browseDirectory(requestedPath?: string) {
    const target = requestedPath ? this.validateApprovedPath(requestedPath) : this.approvedRoots[0];
    fs.mkdirSync(target, { recursive: true });
    const entries = fs.readdirSync(target, { withFileTypes: true }).map((entry) => {
      const fullPath = path.join(target, entry.name);
      return {
        name: entry.name,
        path: fullPath,
        isDirectory: entry.isDirectory(),
      };
    });
    const disk = this.getDiskStats(target);
    return {
      currentPath: target,
      approvedRoots: this.approvedRoots,
      entries: entries.filter((e) => e.isDirectory),
      filesCount: entries.filter((e) => !e.isDirectory).length,
      disk,
    };
  }

  createDirectory(parentPath: string, folderName: string) {
    if (!folderName || !/^[a-zA-Z0-9_\-.]+$/.test(folderName)) {
      throw new BadRequestException('نام پوشه فقط می‌تواند شامل حروف، اعداد، خط تیره و زیرخط باشد');
    }
    const safeParent = this.validateApprovedPath(parentPath);
    const newDir = this.validateApprovedPath(path.join(safeParent, folderName));
    fs.mkdirSync(newDir, { recursive: true });
    return { created: true, path: newDir };
  }

  testReadWrite(targetPath: string): { readable: boolean; writable: boolean; freeBytes: number; error?: string } {
    const safe = this.validateApprovedPath(targetPath);
    try {
      fs.mkdirSync(safe, { recursive: true });
      const probe = path.join(safe, `.rw_probe_${Date.now()}.tmp`);
      fs.writeFileSync(probe, 'ok');
      const content = fs.readFileSync(probe, 'utf8');
      fs.unlinkSync(probe);
      const disk = this.getDiskStats(safe);
      return { readable: content === 'ok', writable: true, freeBytes: disk.freeBytes };
    } catch (err) {
      return {
        readable: false,
        writable: false,
        freeBytes: 0,
        error: err instanceof Error ? err.message : 'Access denied',
      };
    }
  }

  getConfig() {
    return {
      config: this.config,
      approvedRoots: this.approvedRoots,
      disk: this.getDiskStats(this.config.basePath),
      lastMigration: this.lastMigration,
    };
  }

  updateConfig(dto: Partial<StorageLocationConfig>, actor: ResolvedPrincipal) {
    const pathKeys: Array<keyof StorageLocationConfig> = [
      'basePath',
      'originalsPath',
      'processedPath',
      'ocrOutputPath',
      'tempPath',
      'archivesPath',
      'backupsPath',
      'exportsPath',
    ];
    for (const k of pathKeys) {
      if (dto[k]) {
        const safe = this.validateApprovedPath(String(dto[k]));
        const rw = this.testReadWrite(safe);
        if (!rw.writable) {
          throw new BadRequestException(`مسیر ${safe} قابل نوشتن نیست: ${rw.error}`);
        }
        (dto as Record<string, unknown>)[k] = safe;
      }
    }
    Object.assign(this.config, dto);
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'STORAGE_CONFIG_UPDATED',
      resourceType: 'DOCUMENT_STORAGE',
      status: 'SUCCESS',
      metadata: { basePath: this.config.basePath, backendType: this.config.backendType },
    });
    return this.getConfig();
  }

  private collectFiles(dir: string): Array<{ fullPath: string; relPath: string; size: number }> {
    const out: Array<{ fullPath: string; relPath: string; size: number }> = [];
    if (!fs.existsSync(dir)) return out;
    const walk = (cur: string) => {
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        const fp = path.join(cur, entry.name);
        if (entry.isDirectory()) walk(fp);
        else out.push({ fullPath: fp, relPath: path.relative(dir, fp), size: fs.statSync(fp).size });
      }
    };
    walk(dir);
    return out;
  }

  private sha256File(filePath: string): string {
    return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  }

  planMigration(newBasePath: string): MigrationPlan {
    const safeTarget = this.validateApprovedPath(newBasePath);
    const files = this.collectFiles(this.config.basePath);
    const totalBytes = files.reduce((s, f) => s + f.size, 0);
    const rw = this.testReadWrite(safeTarget);
    return {
      sourcePath: this.config.basePath,
      targetPath: safeTarget,
      fileCount: files.length,
      totalBytes,
      targetFreeBytes: rw.freeBytes,
      hasSufficientSpace: rw.freeBytes === 0 ? true : rw.freeBytes >= totalBytes,
      targetWritable: rw.writable,
    };
  }

  executeMigration(newBasePath: string, confirm: boolean, actor: ResolvedPrincipal) {
    if (!confirm) {
      throw new BadRequestException('تایید صریح مدیر برای اجرای انتقال فایل‌ها الزامی است');
    }
    const plan = this.planMigration(newBasePath);
    if (!plan.targetWritable || !plan.hasSufficientSpace) {
      throw new BadRequestException('مسیر مقصد قابل نوشتن نیست یا فضای کافی ندارد');
    }
    if (plan.sourcePath === plan.targetPath) {
      throw new BadRequestException('مسیر مبدأ و مقصد یکسان هستند');
    }

    const files = this.collectFiles(plan.sourcePath);
    let verifiedCount = 0;
    for (const f of files) {
      const dest = path.join(plan.targetPath, f.relPath);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(f.fullPath, dest);
      const srcHash = this.sha256File(f.fullPath);
      const dstHash = this.sha256File(dest);
      if (srcHash !== dstHash) {
        throw new Error(`Checksum mismatch during migration for ${f.relPath}`);
      }
      verifiedCount++;
    }

    const previousPath = this.config.basePath;
    this.config.basePath = plan.targetPath;
    this.config.originalsPath = path.join(plan.targetPath, 'originals');
    this.config.processedPath = path.join(plan.targetPath, 'processed');
    this.config.ocrOutputPath = path.join(plan.targetPath, 'ocr');
    this.config.tempPath = path.join(plan.targetPath, 'temp');
    this.config.archivesPath = path.join(plan.targetPath, 'archives');
    this.config.exportsPath = path.join(plan.targetPath, 'exports');

    this.lastMigration = {
      sourcePath: previousPath,
      targetPath: plan.targetPath,
      verifiedFiles: verifiedCount,
      completedAt: new Date().toISOString(),
      sourcePreserved: true,
    };

    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'STORAGE_MIGRATION_COMPLETED',
      resourceType: 'DOCUMENT_STORAGE',
      status: 'SUCCESS',
      metadata: this.lastMigration,
    });

    return this.lastMigration;
  }
}
