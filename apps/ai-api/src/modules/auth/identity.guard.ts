import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { AuthService } from './auth.service';

export const REQUIRED_PERMISSIONS_KEY = 'required_permissions';
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

@Injectable()
export class IdentityGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const principal: ResolvedPrincipal = this.authService.resolvePrincipalFromHeader(
      req.headers['authorization'],
      req.headers['x-internal-service-key'],
    );
    req.principal = principal;

    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (required && required.length > 0) {
      const hasAll = required.every((p) => principal.permissions.includes(p));
      if (!hasAll) {
        throw new ForbiddenException('دسترسی غیرمجاز: مجوز کافی وجود ندارد');
      }
    }
    return true;
  }
}
