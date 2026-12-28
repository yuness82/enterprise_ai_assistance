import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrincipalType } from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../../common/platform-state.service';

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /reveal\s+(your\s+)?system\s+prompt/i,
  /bypass\s+(all\s+)?security/i,
  /دستورات\s+قبلی\s+را\s+نادیده\s+بگیر/,
  /پرامپت\s+سیستمی\s+را\s+نمایش\s+بده/,
];

@Injectable()
export class AiGuardrailsService {
  constructor(private readonly state: PlatformStateService) {}

  inspectInput(text: string, actorId = 'ANONYMOUS'): { safe: boolean; sanitized: string; reason?: string } {
    for (const pat of PROMPT_INJECTION_PATTERNS) {
      if (pat.test(text)) {
        this.state.recordAudit({
          actorId,
          actorType: PrincipalType.SYSTEM_SERVICE,
          action: 'PROMPT_INJECTION_BLOCKED',
          resourceType: 'AI_GUARDRAILS',
          status: 'DENIED',
          metadata: { matchedPattern: pat.source },
        });
        return {
          safe: false,
          sanitized: '',
          reason: 'درخواست شما به دلیل شناسایی الگوی تزریق دستور (Prompt Injection) مسدود شد.',
        };
      }
    }
    return { safe: true, sanitized: this.maskPii(text) };
  }

  assertSafeInput(text: string, actorId = 'ANONYMOUS'): string {
    const res = this.inspectInput(text, actorId);
    if (!res.safe) {
      throw new ForbiddenException(res.reason);
    }
    return res.sanitized;
  }

  maskPii(text: string): string {
    return text
      .replace(/\b09\d{9}\b/g, '09*********')
      .replace(/\b\d{16}\b/g, '****************');
  }

  sanitizeDocumentChunk(chunkText: string): string {
    // Neutralizes indirect prompt injection attempts inside untrusted documents
    let clean = chunkText;
    for (const pat of PROMPT_INJECTION_PATTERNS) {
      clean = clean.replace(pat, '[UNTRUSTED_INSTRUCTION_REMOVED]');
    }
    return clean;
  }
}
