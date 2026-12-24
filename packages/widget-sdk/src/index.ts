import { NavigationSuggestion, WidgetContextHint } from '@enterprise-ai/shared-types';

export interface WidgetSdkConfig {
  apiBaseUrl: string;
  applicationCode: string;
  tokenProvider?: () => Promise<string | null>;
  onNavigate?: (suggestion: NavigationSuggestion) => void;
  onHighlightMenu?: (menuCode: string) => void;
  onError?: (error: Error) => void;
}

/**
 * Host-side SDK for Angular applications embedding <enterprise-ai-assistant>.
 * Handles context updates, token acquisition callbacks, and safe navigation events.
 */
export class EnterpriseAiWidgetSdk {
  private context: WidgetContextHint;

  constructor(private readonly config: WidgetSdkConfig) {
    this.context = {
      applicationCode: config.applicationCode,
      locale: 'fa-IR',
    };
  }

  updateContext(partial: Partial<WidgetContextHint>): void {
    this.context = {
      ...this.context,
      ...partial,
      applicationCode: this.config.applicationCode,
    };
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('enterprise-ai:context-updated', { detail: this.context }),
      );
    }
  }

  getContext(): WidgetContextHint {
    return { ...this.context };
  }

  async acquireToken(): Promise<string | null> {
    if (!this.config.tokenProvider) {
      return null;
    }
    try {
      return await this.config.tokenProvider();
    } catch (err) {
      this.config.onError?.(err instanceof Error ? err : new Error('Token acquisition failed'));
      return null;
    }
  }

  handleNavigationSuggestion(suggestion: NavigationSuggestion): void {
    this.config.onHighlightMenu?.(suggestion.menuCode);
    this.config.onNavigate?.(suggestion);
  }
}
