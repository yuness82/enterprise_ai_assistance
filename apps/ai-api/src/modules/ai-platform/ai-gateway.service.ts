import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import * as fs from 'fs';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';
import { ResourceManagementService } from './resource-management.service';

export type ModelProviderType = 'LLAMA_CPP' | 'OLLAMA' | 'VLLM' | 'OPENAI_COMPATIBLE' | 'CUSTOM_LOCAL';
export type ModelTaskRole = 'CHAT' | 'INTENT' | 'DOCUMENT' | 'VISION' | 'AGENT' | 'EMBEDDING' | 'RERANKER' | 'FALLBACK';
export type ModelHealthState =
  | 'READY'
  | 'LOADING'
  | 'UNAVAILABLE'
  | 'OVERLOADED'
  | 'TIMEOUT'
  | 'FAILED'
  | 'UNLOADED'
  | 'HEALTHY'
  | 'DEGRADED';

export interface RegisteredAiModel {
  id: string;
  name: string;
  version: string;
  provider: ModelProviderType;
  role: ModelTaskRole;
  modelPathOrEndpoint: string;
  format: 'GGUF' | 'SAFETENSORS' | 'ONNX' | 'API';
  quantization?: string;
  contextWindow: number;
  maxOutputTokens: number;
  estimatedRamGb: number;
  priority: number;
  fallbackModelId?: string;
  isActive: boolean;
  healthState: ModelHealthState;
  lastHealthCheckAt?: string;
  lastError?: string;
}

@Injectable()
export class AiGatewayService {
  private models = new Map<string, RegisteredAiModel>();
  private circuitFailures = new Map<string, number>();
  private gatewayMetrics = {
    totalRequests: 0,
    fallbackRequests: 0,
    rejectedByBackpressure: 0,
  };

  constructor(
    private readonly resources: ResourceManagementService,
    private readonly state: PlatformStateService,
  ) {
    this.models.set('qwen2.5-14b-q4', {
      id: 'qwen2.5-14b-q4',
      name: 'Qwen 2.5 14B Instruct (Persian)',
      version: '1.0.0',
      provider: 'LLAMA_CPP',
      role: 'CHAT',
      modelPathOrEndpoint: '/models/llm/qwen2.5-14b-instruct-q4_k_m.gguf',
      format: 'GGUF',
      quantization: 'Q4_K_M',
      contextWindow: 8192,
      maxOutputTokens: 1024,
      estimatedRamGb: 10.5,
      priority: 1,
      fallbackModelId: 'qwen2.5-3b-q4',
      isActive: true,
      healthState: 'HEALTHY',
    });

    this.models.set('qwen2.5-3b-q4', {
      id: 'qwen2.5-3b-q4',
      name: 'Qwen 2.5 3B Lightweight Fallback',
      version: '1.0.0',
      provider: 'LLAMA_CPP',
      role: 'FALLBACK',
      modelPathOrEndpoint: '/models/llm/qwen2.5-3b-instruct-q4_k_m.gguf',
      format: 'GGUF',
      quantization: 'Q4_K_M',
      contextWindow: 4096,
      maxOutputTokens: 512,
      estimatedRamGb: 2.8,
      priority: 2,
      isActive: true,
      healthState: 'HEALTHY',
    });
  }

  listModels() {
    return Array.from(this.models.values());
  }

  registerModel(dto: Omit<RegisteredAiModel, 'id' | 'healthState'>, actor: ResolvedPrincipal) {
    if (!dto.name || !dto.modelPathOrEndpoint) {
      throw new BadRequestException('نام مدل و مسیر/نشانی سرویس الزامی است');
    }
    if (dto.modelPathOrEndpoint.includes('..')) {
      throw new BadRequestException('مسیر مدل نامعتبر است');
    }
    const id = `mdl-${uuid().slice(0, 8)}`;
    const model: RegisteredAiModel = {
      ...dto,
      id,
      healthState: 'UNLOADED',
    };
    this.models.set(id, model);
    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'AI_MODEL_REGISTERED',
      resourceType: 'AI_MODEL',
      resourceId: id,
      status: 'SUCCESS',
      metadata: { name: model.name, provider: model.provider, estimatedRamGb: model.estimatedRamGb },
    });
    return model;
  }

  hotReloadModel(
    modelId: string,
    actor: ResolvedPrincipal,
    overrideAvailableRamGb?: number,
  ) {
    const target = this.models.get(modelId);
    if (!target) throw new BadRequestException('مدل یافت نشد');

    const loadCheck = this.resources.evaluateModelLoad(target.estimatedRamGb, overrideAvailableRamGb);
    if (!loadCheck.allowed) {
      this.state.recordAudit({
        actorId: actor.principalId,
        actorType: actor.principalType,
        action: 'AI_MODEL_HOT_RELOAD_REJECTED',
        resourceType: 'AI_MODEL',
        resourceId: modelId,
        status: 'DENIED',
        metadata: { reason: loadCheck.reason },
      });
      throw new BadRequestException(loadCheck.reason);
    }

    // Deactivate previous active model of same role, activate new model
    for (const m of this.models.values()) {
      if (m.role === target.role && m.id !== target.id) {
        m.isActive = false;
        m.healthState = 'UNLOADED';
      }
    }
    target.isActive = true;
    target.healthState = 'HEALTHY';
    this.state.modelConfig.activeLlmModel = target.name;

    this.state.recordAudit({
      actorId: actor.principalId,
      actorType: actor.principalType,
      action: 'AI_MODEL_HOT_RELOADED',
      resourceType: 'AI_MODEL',
      resourceId: modelId,
      status: 'SUCCESS',
      metadata: { name: target.name, provider: target.provider },
    });
    return { reloaded: true, model: target };
  }

  routeRequest(taskRole: ModelTaskRole, principal: ResolvedPrincipal): {
    traceId: string;
    selectedModel: RegisteredAiModel;
    usedFallback: boolean;
  } {
    this.gatewayMetrics.totalRequests += 1;
    const slot = this.resources.acquireInferenceSlot();
    if (!slot.acquired) {
      this.gatewayMetrics.rejectedByBackpressure += 1;
      throw new ServiceUnavailableException('صف پردازش هوش مصنوعی پر است؛ لطفاً لحظاتی دیگر تلاش کنید.');
    }

    try {
      const candidates = Array.from(this.models.values())
        .filter((m) => m.isActive && m.role === taskRole)
        .sort((a, b) => a.priority - b.priority);
      const primary = candidates[0] ?? Array.from(this.models.values())[0];

      const failures = this.circuitFailures.get(primary.id) ?? 0;
      const loadCheck = this.resources.evaluateModelLoad(primary.estimatedRamGb);

      if ((failures >= 3 || !loadCheck.allowed || slot.degraded) && primary.fallbackModelId) {
        const fb = this.models.get(primary.fallbackModelId);
        if (fb) {
          this.gatewayMetrics.fallbackRequests += 1;
          return { traceId: uuid(), selectedModel: fb, usedFallback: true };
        }
      }
      return { traceId: uuid(), selectedModel: primary, usedFallback: false };
    } finally {
      this.resources.releaseInferenceSlot(slot.degraded);
    }
  }

  getGatewayStats() {
    return {
      ...this.gatewayMetrics,
      registeredModelsCount: this.models.size,
      activeModels: Array.from(this.models.values()).filter((m) => m.isActive),
    };
  }

  /**
   * Performs a real readiness check against HTTP model endpoints or local model files.
   * Updates healthState to READY, LOADING, UNAVAILABLE, OVERLOADED, TIMEOUT, or FAILED.
   */
  async verifyModelReadiness(modelId: string, timeoutMs = 2500): Promise<RegisteredAiModel> {
    const model = this.models.get(modelId);
    if (!model) throw new BadRequestException('مدل یافت نشد');

    const target = model.modelPathOrEndpoint.trim();
    model.lastHealthCheckAt = new Date().toISOString();

    if (!/^https?:\/\//i.test(target)) {
      if (fs.existsSync(target)) {
        model.healthState = 'READY';
        model.lastError = undefined;
      } else {
        model.healthState = 'UNAVAILABLE';
        model.lastError = `فایل مدل در مسیر ${target} یافت نشد`;
      }
      return model;
    }

    const base = target.replace(/\/+$/, '');
    const probeUrl = `${base}/health`;
    try {
      const resp = await fetch(probeUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.ok) {
        model.healthState = 'READY';
        model.lastError = undefined;
        this.circuitFailures.set(model.id, 0);
      } else if (resp.status === 429) {
        model.healthState = 'OVERLOADED';
        model.lastError = `HTTP ${resp.status}`;
      } else if (resp.status === 503 || resp.status === 502) {
        model.healthState = 'UNAVAILABLE';
        model.lastError = `HTTP ${resp.status}`;
      } else {
        model.healthState = 'FAILED';
        model.lastError = `HTTP ${resp.status}`;
      }
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      model.healthState = isTimeout ? 'TIMEOUT' : 'UNAVAILABLE';
      model.lastError = err instanceof Error ? err.message : 'Model endpoint unreachable';
    }
    return model;
  }

  /**
   * Executes real inference against a configured HTTP model endpoint.
   * Never fabricates fake LLM output when the model is unavailable or fails.
   */
  async invokeModel(
    taskRole: ModelTaskRole,
    messages: Array<{ role: string; content: string }>,
    principal: ResolvedPrincipal,
    opts?: { timeoutMs?: number },
  ): Promise<
    | { ok: true; text: string; modelId: string; usedFallback: boolean; traceId: string }
    | { ok: false; errorState: 'UNAVAILABLE' | 'OVERLOADED' | 'TIMEOUT' | 'FAILED'; errorMessage: string; modelId: string; traceId: string }
  > {
    const route = this.routeRequest(taskRole, principal);
    const model = route.selectedModel;
    const endpoint = model.modelPathOrEndpoint.trim();

    if (!/^https?:\/\//i.test(endpoint)) {
      model.healthState = 'UNAVAILABLE';
      model.lastError = 'No HTTP inference endpoint configured for local model path';
      return {
        ok: false,
        errorState: 'UNAVAILABLE',
        errorMessage: 'سرویس استنتاج HTTP برای مدل محلی متصل نیست.',
        modelId: model.id,
        traceId: route.traceId,
      };
    }

    const base = endpoint.replace(/\/+$/, '');
    const timeoutMs = opts?.timeoutMs ?? 8000;
    const slot = await this.resources.acquireInferenceSlotAsync(Math.min(timeoutMs, 2000));
    if (!slot.acquired) {
      this.gatewayMetrics.rejectedByBackpressure += 1;
      model.healthState = 'OVERLOADED';
      model.lastError = slot.reason ?? 'CONCURRENCY_LIMIT_REACHED';
      return {
        ok: false,
        errorState: 'OVERLOADED',
        errorMessage: 'ظرفیت هم‌زمانی پردازش مدل تکمیل است؛ لطفاً لحظاتی دیگر تلاش کنید.',
        modelId: model.id,
        traceId: route.traceId,
      };
    }

    try {
      const resp = await fetch(`${base}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages, temperature: 0.15 }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) {
        const failures = (this.circuitFailures.get(model.id) ?? 0) + 1;
        this.circuitFailures.set(model.id, failures);
        const errorState = resp.status === 429 ? 'OVERLOADED' : resp.status === 503 ? 'UNAVAILABLE' : 'FAILED';
        model.healthState = errorState;
        model.lastError = `HTTP ${resp.status}`;
        return {
          ok: false,
          errorState,
          errorMessage: `خطای سرویس مدل زبانی (HTTP ${resp.status})`,
          modelId: model.id,
          traceId: route.traceId,
        };
      }
      const data = (await resp.json()) as { text?: string; choices?: Array<{ message?: { content?: string } }> };
      const text = data.text ?? data.choices?.[0]?.message?.content;
      if (!text || !text.trim()) {
        model.healthState = 'FAILED';
        model.lastError = 'Empty model response';
        return {
          ok: false,
          errorState: 'FAILED',
          errorMessage: 'پاسخ خالی از سرویس مدل دریافت شد.',
          modelId: model.id,
          traceId: route.traceId,
        };
      }
      this.circuitFailures.set(model.id, 0);
      model.healthState = 'READY';
      model.lastError = undefined;
      return { ok: true, text, modelId: model.id, usedFallback: route.usedFallback, traceId: route.traceId };
    } catch (err) {
      const failures = (this.circuitFailures.get(model.id) ?? 0) + 1;
      this.circuitFailures.set(model.id, failures);
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      const errorState = isTimeout ? 'TIMEOUT' : 'UNAVAILABLE';
      model.healthState = errorState;
      model.lastError = err instanceof Error ? err.message : 'Inference request failed';
      return {
        ok: false,
        errorState,
        errorMessage: isTimeout ? 'زمان انتظار پاسخ مدل زبانی به پایان رسید.' : 'اتصال به سرویس مدل زبانی برقرار نشد.',
        modelId: model.id,
        traceId: route.traceId,
      };
    } finally {
      this.resources.releaseInferenceSlot();
    }
  }
}
