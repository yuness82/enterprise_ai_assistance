import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IdentityMode, SsoStrategy } from '@enterprise-ai/shared-types';
import { DatabaseConnectionConfig } from '@enterprise-ai/database-abstractions';
import { SetupService } from './setup.service';

@ApiTags('Setup Wizard')
@Controller('api/v1/setup')
export class SetupController {
  constructor(private readonly setupService: SetupService) {}

  @Get('status')
  getStatus() {
    return this.setupService.getStatus();
  }

  @Post('database/test')
  testDatabase(@Body() config: DatabaseConnectionConfig) {
    return this.setupService.testDatabaseConnection(config);
  }

  @Post('database/discover')
  discoverDatabase(@Body() config: DatabaseConnectionConfig) {
    return this.setupService.discoverExistingDatabase(config);
  }

  @Post('database/initialize')
  initializeDatabase(@Body() body: { config: DatabaseConnectionConfig; dryRun?: boolean }) {
    return this.setupService.initializeDatabase(body.config, Boolean(body.dryRun));
  }

  @Post('identity-mode')
  configureIdentityMode(@Body() body: { mode: IdentityMode; ssoStrategy?: SsoStrategy }) {
    return this.setupService.configureIdentityMode(body.mode, body.ssoStrategy);
  }

  @Post('bootstrap-admin')
  bootstrapAdmin(
    @Body()
    body: {
      username: string;
      password: string;
      fullName: string;
      email?: string;
    },
  ) {
    return this.setupService.bootstrapSuperAdmin(body);
  }
}
