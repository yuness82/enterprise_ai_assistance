import { BadRequestException, Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import { RamResourcePolicy, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../../common/platform-state.service';

export const PREDEFINED_RAM_PROFILES: Record<'LOW_RESOURCE' | 'BALANCED' | 'HIGH_THROUGHPUT', RamResourcePolicy> = {
  LOW_RESOURCE: {
    profileName: 'LOW_RESOURCE',
    minimum_required_ram_gb: 16,
    minimum_host_ram_gb: 16,
    minimum_available_ram_gb: 4,
    reserved_system_ram_gb: 4,
    model_load_min_available_ram_gb: 6,
    ram_warning_threshold_percent: 75,
    ram_critical_threshold_percent: 90,
    maximum_model_ram_gb: 10,
    maximum_concurrent_inference: 2,
    maximum_queue_size: 20,
    model_unload_idle_timeout: 300,
  },
  BALANCED: {
    profileName: 'BALANCED',
    minimum_required_ram_gb: 64,
    minimum_host_ram_gb: 64,
    minimum_available_ram_gb: 16,
    reserved_system_ram_gb: 12,
    model_load_min_available_ram_gb: 18,
    ram_warning_threshold_percent: 80,
    ram_critical_threshold_percent: 92,
    maximum_model_ram_gb: 36,
    maximum_concurrent_inference: 4,
    maximum_queue_size: 50,
    model_unload_idle_timeout: 900,
  },
  HIGH_THROUGHPUT: {
    profileName: 'HIGH_THROUGHPUT',
    minimum_required_ram_gb: 128,
    minimum_host_ram_gb: 128,
    minimum_available_ram_gb: 24,
    reserved_system_ram_gb: 16,
    model_load_min_available_ram_gb: 28,
    ram_warning_threshold_percent: 85,
    ram_critical_threshold_percent: 95,
    maximum_model_ram_gb: 72,
    maximum_concurrent_inference: 8,
    maximum_queue_size: 120,
    model_unload_idle_timeout: 1800,
  },
};

@Injectable()
export class ResourceManagementService {
  private policy: RamResourcePolicy = { ...PREDEFINED_RAM_PROFILES.BALANCED };
  private activeInferences = 0;
  private queuedRequests = 0;

  constructor(private readonly state: PlatformStateService) {}

  private detectCgroupLimitBytes(): number | null {
    try {
      if (fs.existsSync('/sys/fs/cgroup/memory.max')) {
        const val = fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim();
        if (val !== 'max') return Number(val);
      }
      if (fs.existsSync('/sys/fs/cgroup/memory/memory.limit_in_bytes')) {
        return Number(fs.readFileSync('/sys/fs/cgroup/memory/memory.limit_in_bytes', 'utf8').trim());
      }
    } catch {
      return null;
    }
    return null;
  }

  getLiveTelemetry() {
    const totalBytes = os.totalmem();
    const freeBytes = os.freemem();
    const usedBytes = totalBytes - freeBytes;
    const totalGb = Number((totalBytes / 1024 ** 3).toFixed(2));
    const availableGb = Number((freeBytes / 1024 ** 3).toFixed(2));
    const usedPercent = Number(((usedBytes / totalBytes) * 100).toFixed(1));
    const cgroupBytes = this.detectCgroupLimitBytes();

    const warnings: string[] = [];
    if (usedPercent >= this.policy.ram_critical_threshold_percent) {
      warnings.push(`مصرف رم (${usedPercent}%) از آستانه بحرانی (${this.policy.ram_critical_threshold_percent}%) عبور کرده است.`);
    } else if (usedPercent >= this.policy.ram_warning_threshold_percent) {
      warnings.push(`مصرف رم (${usedPercent}%) به آستانه هشدار (${this.policy.ram_warning_threshold_percent}%) رسیده است.`);
    }
    if (availableGb < this.policy.minimum_available_ram_gb) {
      warnings.push(`رم آزاد فعلی (${availableGb} GB) کمتر از حداقل پیکربندی‌شده (${this.policy.minimum_available_ram_gb} GB) است.`);
    }

    return {
      hostTotalRamGb: totalGb,
      hostAvailableRamGb: availableGb,
      hostUsedPercent: usedPercent,
      containerLimitGb: cgroupBytes ? Number((cgroupBytes / 1024 ** 3).toFixed(2)) : null,
      cpuCores: os.cpus().length,
      activeInferences: this.activeInferences,
      queuedRequests: this.queuedRequests,
      policy: this.policy,
      warnings,
    };
  }

  getPolicy() {
    return {
      policy: this.policy,
      predefinedProfiles: Object.keys(PREDEFINED_RAM_PROFILES),
    };
  }

  applyProfile(profileName: 'LOW_RESOURCE' | 'BALANCED' | 'HIGH_THROUGHPUT', actor: ResolvedPrincipal) {
    const preset = PREDEFINED_RAM_PROFILES[profileName];
    if (!preset) throw new BadRequestException('پروفایل منابع نامعتبر است');
    this.policy = { ...preset };
    this.state.ramPolicy = { ...this.policy };
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'RAM_PROFILE_APPLIED',
      resourceType: 'RESOURCE_POLICY',
      status: 'SUCCESS',
      metadata: { profileName },
    });
    return this.getLiveTelemetry();
  }

  updatePolicy(dto: Partial<RamResourcePolicy>, actor: ResolvedPrincipal) {
    const merged: RamResourcePolicy = {
      ...this.policy,
      ...dto,
      profileName: dto.profileName ?? 'CUSTOM',
    };
    if (merged.minimum_required_ram_gb < 1 || merged.maximum_concurrent_inference < 1) {
      throw new BadRequestException('مقادیر حداقل رم و هم‌زمانی باید مثبت باشند');
    }
    if (merged.ram_warning_threshold_percent >= merged.ram_critical_threshold_percent) {
      throw new BadRequestException('آستانه هشدار باید کمتر از آستانه بحرانی باشد');
    }

    const safetyWarnings: string[] = [];
    if (merged.minimum_available_ram_gb < 2) {
      safetyWarnings.push('هشدار ایمنی: حداقل رم آزاد کمتر از ۲ گیگابایت برای محیط عملیاتی ناپایدار است.');
    }
    if (merged.reserved_system_ram_gb < 2) {
      safetyWarnings.push('هشدار ایمنی: حافظه رزرو سیستم‌عامل بسیار پایین تنظیم شده است.');
    }

    this.policy = merged;
    this.state.ramPolicy = { ...merged };
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'RAM_POLICY_UPDATED',
      resourceType: 'RESOURCE_POLICY',
      status: 'SUCCESS',
      metadata: { ...merged, safetyWarnings },
    });
    return { policy: this.policy, safetyWarnings, telemetry: this.getLiveTelemetry() };
  }

  evaluateModelLoad(estimatedModelRamGb: number, overrideAvailableGb?: number): {
    allowed: boolean;
    degradedFallbackSuggested: boolean;
    reason: string;
  } {
    const telemetry = this.getLiveTelemetry();
    const available = overrideAvailableGb ?? telemetry.hostAvailableRamGb;
    if (estimatedModelRamGb > this.policy.maximum_model_ram_gb) {
      return {
        allowed: false,
        degradedFallbackSuggested: true,
        reason: `مصرف تخمینی مدل (${estimatedModelRamGb} GB) از سقف مجاز مدل (${this.policy.maximum_model_ram_gb} GB) بیشتر است.`,
      };
    }
    const usableAfterReserve = available - this.policy.reserved_system_ram_gb;
    if (usableAfterReserve < estimatedModelRamGb || available < this.policy.model_load_min_available_ram_gb) {
      return {
        allowed: false,
        degradedFallbackSuggested: true,
        reason: `حافظه آزاد کافی نیست (آزاد: ${available} GB، مورد نیاز مدل: ${estimatedModelRamGb} GB + رزرو سیستم: ${this.policy.reserved_system_ram_gb} GB).`,
      };
    }
    return {
      allowed: true,
      degradedFallbackSuggested: false,
      reason: 'منابع حافظه برای بارگذاری ایمن مدل کافی است.',
    };
  }

  acquireInferenceSlot(): { acquired: boolean; degraded: boolean } {
    if (this.activeInferences >= this.policy.maximum_concurrent_inference) {
      return { acquired: false, degraded: true };
    }
    this.activeInferences += 1;
    return { acquired: true, degraded: false };
  }

  async acquireInferenceSlotAsync(timeoutMs = 2000): Promise<{ acquired: boolean; queued: boolean; reason?: string }> {
    if (this.activeInferences < this.policy.maximum_concurrent_inference) {
      this.activeInferences += 1;
      return { acquired: true, queued: false };
    }
    if (this.queuedRequests >= this.policy.maximum_queue_size) {
      return { acquired: false, queued: false, reason: 'QUEUE_FULL' };
    }
    this.queuedRequests += 1;
    const deadline = Date.now() + timeoutMs;
    try {
      while (Date.now() < deadline) {
        if (this.activeInferences < this.policy.maximum_concurrent_inference) {
          this.activeInferences += 1;
          return { acquired: true, queued: true };
        }
        await new Promise((r) => setTimeout(r, 25));
      }
      return { acquired: false, queued: true, reason: 'QUEUE_TIMEOUT' };
    } finally {
      if (this.queuedRequests > 0) this.queuedRequests -= 1;
    }
  }

  releaseInferenceSlot(_wasQueued = false) {
    if (this.activeInferences > 0) this.activeInferences -= 1;
  }
}
