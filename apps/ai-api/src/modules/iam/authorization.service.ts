import { Injectable } from '@nestjs/common';
import {
  DocumentClassification,
  PrincipalType,
  ResolvedPrincipal,
} from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../../common/platform-state.service';

export interface RetrievalScopeFilter {
  organizationId: string;
  principalId: string;
  principalType: PrincipalType;
  allowedClassifications: DocumentClassification[];
  allowedApplicationCodes: string[];
  publicOnly: boolean;
}

@Injectable()
export class AuthorizationService {
  constructor(private readonly state: PlatformStateService) {}

  canAccessApplication(principal: ResolvedPrincipal, applicationCode: string): boolean {
    const app = this.state.applications.get(applicationCode);
    if (!app || !app.isActive) return false;

    if (app.organizationId && app.organizationId !== principal.organizationId && !principal.roles.includes('SUPER_ADMIN')) {
      return false;
    }
    if (principal.principalType === PrincipalType.ANONYMOUS_PUBLIC) {
      return this.state.publicPolicy.globalEnabled && app.publicAccessEnabled;
    }

    if (
      principal.allowedApplications.includes('*') ||
      principal.allowedApplications.includes(applicationCode)
    ) {
      return true;
    }
    return principal.roles.includes('SUPER_ADMIN') || principal.roles.includes('ADMIN');
  }

  /**
   * Computes trusted pre-retrieval filters BEFORE any vector/BM25 search or LLM prompt
   * construction. Never trusts browser-supplied claims.
   */
  computeRetrievalScope(principal: ResolvedPrincipal, requestedAppCode?: string): RetrievalScopeFilter {
    if (principal.principalType === PrincipalType.ANONYMOUS_PUBLIC) {
      const publicApps = Array.from(this.state.applications.values())
        .filter((a) => a.isActive && a.publicAccessEnabled)
        .map((a) => a.code);

      const allowedApps =
        requestedAppCode && publicApps.includes(requestedAppCode)
          ? [requestedAppCode]
          : publicApps;

      return {
        organizationId: principal.organizationId,
        principalId: principal.principalId,
        principalType: PrincipalType.ANONYMOUS_PUBLIC,
        allowedClassifications: [DocumentClassification.PUBLIC],
        allowedApplicationCodes: allowedApps,
        publicOnly: true,
      };
    }

    const activeApps = Array.from(this.state.applications.values())
      .filter((a) => a.isActive)
      .map((a) => a.code);

    const allowedApps = principal.allowedApplications.includes('*')
      ? activeApps
      : activeApps.filter((code) => principal.allowedApplications.includes(code));

    const classifications = [DocumentClassification.PUBLIC, DocumentClassification.INTERNAL];
    if (principal.roles.includes('SUPER_ADMIN') || principal.roles.includes('ADMIN')) {
      classifications.push(DocumentClassification.RESTRICTED, DocumentClassification.CONFIDENTIAL);
    }

    return {
      organizationId: principal.organizationId,
      principalId: principal.principalId,
      principalType: principal.principalType,
      allowedClassifications: classifications,
      allowedApplicationCodes:
        requestedAppCode && allowedApps.includes(requestedAppCode)
          ? [requestedAppCode, 'GLOBAL']
          : [...allowedApps, 'GLOBAL'],
      publicOnly: false,
    };
  }
}
