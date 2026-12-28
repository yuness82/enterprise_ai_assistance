import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { v4 as uuid } from 'uuid';
import {
  PrincipalType,
  ResolvedPrincipal,
  SystemRole,
} from '@enterprise-ai/shared-types';
import { CryptoService } from '../../common/crypto.service';
import { PlatformStateService } from '../../common/platform-state.service';

interface JwtPayload {
  jti: string;
  sub: string;
  organizationId: string;
  username: string;
  principalType: PrincipalType;
  roles: string[];
  allowedApplications: string[];
  sessionId?: string;
}

@Injectable()
export class AuthService {
  private readonly accessSecret = process.env.JWT_ACCESS_SECRET ?? 'dev-access-secret-key';
  private readonly refreshSecret = process.env.JWT_REFRESH_SECRET ?? 'dev-refresh-secret-key';

  constructor(
    private readonly state: PlatformStateService,
    private readonly crypto: CryptoService,
  ) {}

  private resolvePermissionsForRoles(roles: string[]): string[] {
    const perms = new Set<string>();
    for (const roleCode of roles) {
      const role = this.state.roles.get(roleCode);
      if (role) {
        role.permissions.forEach((p) => perms.add(p));
      }
    }
    return Array.from(perms);
  }

  private issueTokenPair(payload: Omit<JwtPayload, 'jti'>) {
    const jti = uuid();
    const accessToken = jwt.sign({ ...payload, jti }, this.accessSecret, {
      expiresIn: '15m',
      issuer: 'enterprise-ai-assistant',
      audience: 'enterprise-ai-clients',
    });
    const refreshId = uuid();
    const refreshToken = jwt.sign(
      { sub: payload.sub, jti: refreshId },
      this.refreshSecret,
      { expiresIn: '7d' },
    );
    this.state.refreshTokens.set(refreshId, {
      userId: payload.sub,
      expiresAt: Date.now() + 7 * 24 * 3600 * 1000,
    });
    return { accessToken, refreshToken, expiresInSeconds: 900 };
  }

  async loginLocal(username: string, password: string) {
    const user = Array.from(this.state.users.values()).find((u) => u.username === username);
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('نام کاربری یا رمز عبور نادرست است');
    }
    if (!user.isActive) {
      throw new ForbiddenException('حساب کاربری غیرفعال است');
    }
    if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
      throw new ForbiddenException('حساب کاربری به دلیل تلاش‌های ناموفق موقتاً مسدود شده است');
    }

    const valid = await this.crypto.verifyPassword(user.passwordHash, password);
    if (!valid) {
      user.failedAttempts += 1;
      if (user.failedAttempts >= 5) {
        user.lockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      }
      this.state.recordAudit({
        actorId: user.id,
        actorType: PrincipalType.LOCAL_AUTHENTICATED,
        action: 'LOCAL_LOGIN_FAILED',
        resourceType: 'AUTH',
        status: 'DENIED',
      });
      throw new UnauthorizedException('نام کاربری یا رمز عبور نادرست است');
    }

    user.failedAttempts = 0;
    user.lockedUntil = undefined;

    const tokens = this.issueTokenPair({
      sub: user.id,
      organizationId: user.organizationId ?? 'default-org',
      username: user.username,
      principalType: PrincipalType.LOCAL_AUTHENTICATED,
      roles: user.roles,
      allowedApplications: user.allowedApplications,
    });

    this.state.recordAudit({
      actorId: user.id,
      actorType: PrincipalType.LOCAL_AUTHENTICATED,
      action: 'LOCAL_LOGIN_SUCCESS',
      resourceType: 'AUTH',
      status: 'SUCCESS',
    });

    return {
      ...tokens,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        roles: user.roles,
      },
    };
  }

  refreshLocalToken(refreshToken: string) {
    try {
      const decoded = jwt.verify(refreshToken, this.refreshSecret) as { sub: string; jti: string };
      const stored = this.state.refreshTokens.get(decoded.jti);
      if (!stored || stored.expiresAt < Date.now()) {
        throw new UnauthorizedException('Refresh token invalid or expired');
      }
      this.state.refreshTokens.delete(decoded.jti);
      const user = this.state.users.get(decoded.sub);
      if (!user || !user.isActive) {
        throw new UnauthorizedException('User inactive');
      }
      return this.issueTokenPair({
        sub: user.id,
        organizationId: user.organizationId ?? 'default-org',
        username: user.username,
        principalType: PrincipalType.LOCAL_AUTHENTICATED,
        roles: user.roles,
        allowedApplications: user.allowedApplications,
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  logout(accessToken?: string) {
    if (accessToken) {
      try {
        const decoded = jwt.decode(accessToken) as JwtPayload | null;
        if (decoded?.jti) {
          this.state.revokedTokens.add(decoded.jti);
        }
      } catch {
        // ignore malformed token on logout
      }
    }
    return { loggedOut: true };
  }

  async exchangeSsoToken(ssoToken: string, applicationCode: string) {
    const adapterUrl = process.env.SSO_ADAPTER_URL ?? 'http://sso-adapter:3010';
    let claims: Record<string, unknown>;

    if (this.state.ssoApiConfig) {
      const resp = await fetch(`${adapterUrl}/validate-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: ssoToken, config: this.state.ssoApiConfig }),
      });
      if (!resp.ok) {
        throw new UnauthorizedException('SSO token validation failed');
      }
      const data = (await resp.json()) as { valid: boolean; claims: Record<string, unknown> };
      if (!data.valid) {
        throw new UnauthorizedException('Invalid SSO token');
      }
      claims = data.claims;
    } else {
      throw new ForbiddenException('SSO API configuration is not initialized');
    }

    const subject = String(claims.sub ?? claims.subject ?? claims.username ?? '');
    if (!subject) {
      throw new UnauthorizedException('SSO claims missing subject');
    }
    const roles = Array.isArray(claims.roles) ? claims.roles.map(String) : [SystemRole.USER];
    const tokenPair = this.issueTokenPair({
      sub: subject,
      organizationId: String(claims.organizationId ?? 'default-org'),
      username: String(claims.username ?? subject),
      principalType: PrincipalType.SSO_AUTHENTICATED,
      roles,
      allowedApplications: [applicationCode],
    });

    return {
      assistantToken: tokenPair.accessToken,
      expiresInSeconds: tokenPair.expiresInSeconds,
      principalType: PrincipalType.SSO_AUTHENTICATED,
      roles,
    };
  }

  createAnonymousPublicSession(applicationCode: string, origin?: string) {
    if (!this.state.publicPolicy.globalEnabled) {
      throw new ForbiddenException('دسترسی عمومی (مهمان) توسط مدیر سیستم غیرفعال است');
    }
    const app = this.state.applications.get(applicationCode);
    if (!app || !app.isActive || !app.publicAccessEnabled) {
      throw new ForbiddenException(`دسترسی عمومی برای سامانه ${applicationCode} مجاز نیست`);
    }
    const allowedOrigins = this.state.publicPolicy.allowedOrigins;
    if (origin && !allowedOrigins.includes('*') && !allowedOrigins.includes(origin)) {
      throw new ForbiddenException('Origin not allowed for public access');
    }

    const sessionId = `pub-${this.crypto.generateRandomToken(24)}`;
    const ttlMs = this.state.publicPolicy.sessionTtlSeconds * 1000;
    this.state.anonymousSessions.set(sessionId, {
      sessionId,
      expiresAt: Date.now() + ttlMs,
      requestCount: 0,
    });

    const publicToken = jwt.sign(
      {
        jti: uuid(),
        sub: sessionId,
        organizationId: app.organizationId ?? 'default-org',
        username: 'PUBLIC_GUEST',
        principalType: PrincipalType.ANONYMOUS_PUBLIC,
        roles: [SystemRole.PUBLIC],
        allowedApplications: [applicationCode],
        sessionId,
      },
      this.accessSecret,
      {
        expiresIn: this.state.publicPolicy.sessionTtlSeconds,
        issuer: 'enterprise-ai-assistant',
        audience: 'enterprise-ai-clients',
      },
    );

    this.state.recordAudit({
      actorId: sessionId,
      actorType: PrincipalType.ANONYMOUS_PUBLIC,
      action: 'PUBLIC_SESSION_CREATED',
      resourceType: 'APPLICATION',
      resourceId: applicationCode,
      status: 'SUCCESS',
    });

    return {
      sessionId,
      token: publicToken,
      principalType: PrincipalType.ANONYMOUS_PUBLIC,
      expiresInSeconds: this.state.publicPolicy.sessionTtlSeconds,
    };
  }

  resolvePrincipalFromHeader(authHeader?: string, internalServiceKey?: string): ResolvedPrincipal {
    const expectedServiceKey = process.env.INTERNAL_SERVICE_TOKEN;
    if (internalServiceKey && expectedServiceKey && internalServiceKey === expectedServiceKey) {
      return {
        principalId: 'SYSTEM_SERVICE',
        principalType: PrincipalType.SYSTEM_SERVICE,
        organizationId: 'default-org',
        username: 'system',
        roles: [SystemRole.SUPER_ADMIN],
        permissions: Array.from(this.state.permissions),
        allowedApplications: ['*'],
        isAnonymous: false,
      };
    }

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Authentication token required');
    }

    const token = authHeader.slice(7).trim();
    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(token, this.accessSecret, {
        issuer: 'enterprise-ai-assistant',
        audience: 'enterprise-ai-clients',
      }) as JwtPayload;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    if (this.state.revokedTokens.has(decoded.jti)) {
      throw new UnauthorizedException('Token has been revoked');
    }

    if (decoded.principalType === PrincipalType.ANONYMOUS_PUBLIC) {
      const sess = decoded.sessionId ? this.state.anonymousSessions.get(decoded.sessionId) : undefined;
      if (!sess || sess.expiresAt < Date.now()) {
        throw new UnauthorizedException('Anonymous public session expired');
      }
      sess.requestCount += 1;
      if (sess.requestCount > this.state.publicPolicy.maxRequestsPerMin * 5) {
        throw new ForbiddenException('Public session rate limit exceeded');
      }
      // Server-side enforcement: ANONYMOUS_PUBLIC always gets ONLY the PUBLIC role
      return {
        principalId: sess.sessionId,
        principalType: PrincipalType.ANONYMOUS_PUBLIC,
        organizationId: decoded.organizationId ?? 'default-org',
        username: 'PUBLIC_GUEST',
        roles: [SystemRole.PUBLIC],
        permissions: this.resolvePermissionsForRoles([SystemRole.PUBLIC]),
        allowedApplications: decoded.allowedApplications ?? [],
        sessionId: sess.sessionId,
        isAnonymous: true,
      };
    }

    return {
      principalId: decoded.sub,
      principalType: decoded.principalType,
      organizationId: decoded.organizationId ?? 'default-org',
      username: decoded.username,
      roles: decoded.roles,
      permissions: this.resolvePermissionsForRoles(decoded.roles),
      allowedApplications: decoded.allowedApplications ?? [],
      isAnonymous: false,
    };
  }
}
