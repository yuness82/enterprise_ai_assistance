import express, { Request, Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { mapSsoResponse } from './response-mapper';

export interface SsoApiEndpointConfig {
  baseUrl: string;
  authMethod: 'OAUTH2' | 'OIDC' | 'API_KEY' | 'CUSTOM_BEARER';
  endpoints: {
    token?: string;
    tokenValidation?: string;
    jwks?: string;
    userProfile?: string;
    applications?: string;
    menus?: string;
    roles?: string;
    permissions?: string;
  };
  headers?: Record<string, string>;
  timeoutMs?: number;
  responseMappings?: {
    user?: Record<string, string>;
    application?: Record<string, string>;
    menu?: Record<string, string>;
  };
}

export function createSsoAdapterApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'sso-adapter' });
  });

  app.post('/test-endpoint', async (req: Request, res: Response) => {
    const { url, method = 'GET', headers = {}, timeoutMs = 5000 } = req.body ?? {};
    if (!url || typeof url !== 'string') {
      res.status(400).json({ success: false, error: 'Missing url' });
      return;
    }
    const start = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const response = await fetch(url, {
        method,
        headers,
        signal: controller.signal,
      });
      clearTimeout(timer);
      res.json({
        success: response.ok,
        statusCode: response.status,
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      res.status(200).json({
        success: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Endpoint unreachable',
      });
    }
  });

  app.post('/validate-token', async (req: Request, res: Response) => {
    const { token, config } = req.body as { token?: string; config?: SsoApiEndpointConfig };
    if (!token || !config) {
      res.status(400).json({ valid: false, error: 'Missing token or config' });
      return;
    }

    try {
      if (config.endpoints.jwks) {
        const jwks = createRemoteJWKSet(new URL(config.endpoints.jwks));
        const { payload } = await jwtVerify(token, jwks);
        res.json({ valid: true, claims: payload });
        return;
      }

      if (config.endpoints.tokenValidation) {
        const validationUrl = `${config.baseUrl.replace(/\/$/, '')}${config.endpoints.tokenValidation}`;
        const response = await fetch(validationUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            ...(config.headers ?? {}),
          },
          body: JSON.stringify({ token }),
        });
        if (!response.ok) {
          res.status(401).json({ valid: false, error: `SSO returned ${response.status}` });
          return;
        }
        const data = await response.json();
        const mapped = config.responseMappings?.user
          ? mapSsoResponse(data, config.responseMappings.user)
          : data;
        res.json({ valid: true, claims: mapped });
        return;
      }

      res.status(400).json({ valid: false, error: 'No JWKS or tokenValidation endpoint configured' });
    } catch (err) {
      res.status(401).json({
        valid: false,
        error: err instanceof Error ? err.message : 'Token validation failed',
      });
    }
  });

  app.post('/map-preview', (req: Request, res: Response) => {
    const { samplePayload, mappings } = req.body as {
      samplePayload: unknown;
      mappings: Record<string, string>;
    };
    res.json({ mapped: mapSsoResponse(samplePayload, mappings ?? {}) });
  });

  return app;
}
