import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PrincipalType, ResolvedPrincipal, SystemRole } from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import { CryptoService } from '../../common/crypto.service';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';

@ApiTags('IAM (Standalone & RBAC)')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/iam')
export class IamController {
  constructor(
    private readonly state: PlatformStateService,
    private readonly crypto: CryptoService,
  ) {}

  @RequirePermissions('admin:iam')
  @Get('users')
  listUsers(@Req() req: { principal: ResolvedPrincipal }) {
    const isSuper = req.principal.roles.includes(SystemRole.SUPER_ADMIN);
    return Array.from(this.state.users.values())
      .filter((u) => isSuper || u.organizationId === req.principal.organizationId)
      .map(({ passwordHash, ...rest }) => rest);
  }

  @RequirePermissions('admin:iam')
  @Post('users')
  async createUser(
    @Body()
    body: {
      username: string;
      password: string;
      fullName: string;
      email?: string;
      organizationId?: string;
      roles?: string[];
      allowedApplications?: string[];
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    if (!body.username || !body.password || body.password.length < 8) {
      throw new BadRequestException('نام کاربری و رمز عبور حداقل ۸ کاراکتری الزامی است');
    }
    const existing = Array.from(this.state.users.values()).find(
      (u) => u.username === body.username,
    );
    if (existing) {
      throw new BadRequestException('کاربر با این نام کاربری وجود دارد');
    }

    const isSuper = req.principal.roles.includes(SystemRole.SUPER_ADMIN);
    const orgId = isSuper && body.organizationId ? body.organizationId : req.principal.organizationId;

    const id = uuid();
    const passwordHash = await this.crypto.hashPassword(body.password);
    const user = {
      id,
      organizationId: orgId,
      username: body.username.trim(),
      email: body.email,
      fullName: body.fullName,
      passwordHash,
      principalType: PrincipalType.LOCAL_AUTHENTICATED,
      isActive: true,
      failedAttempts: 0,
      roles: body.roles?.length ? body.roles : [SystemRole.USER],
      allowedApplications: body.allowedApplications ?? ['*'],
    };
    this.state.users.set(id, user);
    const { passwordHash: _, ...safe } = user;
    return safe;
  }

  @RequirePermissions('admin:iam')
  @Patch('users/:id')
  updateUser(
    @Param('id') id: string,
    @Body() body: { isActive?: boolean; roles?: string[]; allowedApplications?: string[]; unlock?: boolean },
  ) {
    const user = this.state.users.get(id);
    if (!user) throw new NotFoundException('User not found');
    if (body.isActive !== undefined) user.isActive = body.isActive;
    if (body.roles) user.roles = body.roles;
    if (body.allowedApplications) user.allowedApplications = body.allowedApplications;
    if (body.unlock) {
      user.failedAttempts = 0;
      user.lockedUntil = undefined;
    }
    const { passwordHash: _, ...safe } = user;
    return safe;
  }

  @RequirePermissions('admin:iam')
  @Delete('users/:id')
  deleteUser(@Param('id') id: string) {
    return { deleted: this.state.users.delete(id) };
  }

  @RequirePermissions('admin:iam')
  @Get('roles')
  listRoles() {
    return Array.from(this.state.roles.values());
  }

  @RequirePermissions('admin:iam')
  @Post('roles')
  createRole(@Body() body: { code: string; name: string; description?: string; permissions?: string[] }) {
    const role = {
      id: uuid(),
      code: body.code.toUpperCase(),
      name: body.name,
      description: body.description ?? '',
      isSystem: false,
      permissions: body.permissions ?? [],
    };
    this.state.roles.set(role.code, role);
    return role;
  }

  @RequirePermissions('admin:iam')
  @Put('roles/:code/permissions')
  assignRolePermissions(@Param('code') code: string, @Body() body: { permissions: string[] }) {
    const role = this.state.roles.get(code);
    if (!role) throw new NotFoundException('Role not found');
    role.permissions = body.permissions;
    return role;
  }

  @RequirePermissions('admin:iam')
  @Get('permissions')
  listPermissions() {
    return Array.from(this.state.permissions);
  }
}
