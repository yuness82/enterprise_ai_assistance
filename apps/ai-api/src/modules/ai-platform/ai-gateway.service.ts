import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { PlatformStateService } from '../../common/platform-state.service';
import { ResourceManagementService } from './resource-management.service';

export type ModelProviderType = 'LLAMA_CPP' | 'OLLAMA' | 'VLLM' | 'OPENAI_COMPATIBLE' | 'CUSTOM_LOCAL';
export type ModelTaskRole = 'CHAT' | 'INTENT' | 'DOCUMENT' | 'VISION' | 'AGENT' | 'EMBEDDING' | 'RERANKER' | 'FALLBACK';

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
  healthState: 'HEALTHY' | 'DEGRADED' | 'UNLOADED';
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
}
