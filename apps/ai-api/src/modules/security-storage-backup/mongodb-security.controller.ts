import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';
import { MongoDBSecurityService } from './mongodb-security.service';

@ApiTags('MongoDB Security & Network Access')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/security/mongodb')
export class MongoDBSecurityController {
  constructor(private readonly mongoSec: MongoDBSecurityService) {}

  @RequirePermissions('mongodb.connection.view')
  @Get('dashboard')
  getDashboard() {
    return this.mongoSec.getSecurityDashboard();
  }

  @RequirePermissions('mongodb.connection.view')
  @Get('config')
  getConfig() {
    return this.mongoSec.getMaskedConfig();
  }

  @RequirePermissions('mongodb.security.manage')
  @Put('config')
  updateConfig(
    @Body() body: Record<string, unknown>,
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.mongoSec.updateConfig(body, req.principal);
  }

  @RequirePermissions('mongodb.connection.view')
  @Post('test-connection')
  testConnection() {
    return this.mongoSec.testConnection();
  }

  @RequirePermissions('mongodb.connection.view')
  @Get('network-rules')
  listNetworkRules() {
    return this.mongoSec.listNetworkRules();
  }

  @RequirePermissions('mongodb.security.manage')
  @Post('network-rules')
  addNetworkRule(
    @Body() body: { cidr: string; action: 'ALLOW' | 'DENY'; description: string },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.mongoSec.addNetworkRule(body, req.principal);
  }

  @RequirePermissions('mongodb.security.manage')
  @Delete('network-rules/:id')
  deleteNetworkRule(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    return this.mongoSec.deleteNetworkRule(id, req.principal);
  }

  @RequirePermissions('mongodb.security.manage')
  @Post('network-rules/evaluate')
  evaluateIp(@Body() body: { sourceIp: string; service?: string }) {
    return this.mongoSec.evaluateNetworkAccess(body.sourceIp, body.service);
  }

  @RequirePermissions('mongodb.connection.view')
  @Get('accounts')
  listAccounts() {
    return this.mongoSec.listAccounts();
  }

  @RequirePermissions('mongodb.security.manage')
  @Post('accounts')
  upsertAccount(
    @Body()
    body: {
      username: string;
      roleType: 'APP_SERVICE' | 'READ_ONLY' | 'BACKUP_SERVICE' | 'ADMIN';
      database: string;
      password: string;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.mongoSec.createOrRotateAccount(body, req.principal);
  }

  @RequirePermissions('mongodb.security.manage')
  @Patch('accounts/:id')
  toggleAccount(
    @Param('id') id: string,
    @Body() body: { isActive: boolean },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.mongoSec.toggleAccount(id, body.isActive, req.principal);
  }
}
