export interface HostSsoExchangeRequest {
  ssoToken: string;
  applicationCode: string;
}

export interface AssistantTokenResponse {
  assistantToken: string;
  expiresInSeconds: number;
  principalType: string;
  roles: string[];
}

export interface AiAuthClientOptions {
  aiApiBaseUrl: string;
  serviceApiKey: string;
  applicationCode: string;
}

/**
 * Backend-to-backend client used by existing NestJS enterprise applications
 * (LOAN, HRM, PAYROLL, etc.) to exchange a validated organizational SSO session
 * for a short-lived, scope-restricted Assistant JWT.
 */
export class AiAuthClient {
  constructor(private readonly options: AiAuthClientOptions) {}

  async exchangeSsoToken(ssoToken: string): Promise<AssistantTokenResponse> {
    const url = `${this.options.aiApiBaseUrl.replace(/\/$/, '')}/api/v1/auth/sso/exchange`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Service-Key': this.options.serviceApiKey,
      },
      body: JSON.stringify({
        ssoToken,
        applicationCode: this.options.applicationCode,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Assistant token exchange failed (${res.status}): ${text}`);
    }
    return (await res.json()) as AssistantTokenResponse;
  }
}
