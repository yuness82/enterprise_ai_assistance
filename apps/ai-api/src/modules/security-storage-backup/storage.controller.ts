import { Body, Controller, Get, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';
import { DocumentStorageAdminService } from './document-storage-admin.service';

@ApiTags('Visual Document Storage Management')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/storage')
export class StorageController {
  constructor(private readonly storageService: DocumentStorageAdminService) {}

  @RequirePermissions('storage.manage')
  @Get('config')
  getConfig() {
    return this.storageService.getConfig();
  }

  @RequirePermissions('storage.manage')
  @Put('config')
  updateConfig(
    @Body() body: Record<string, unknown>,
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.storageService.updateConfig(body, req.principal);
  }

  @RequirePermissions('storage.manage')
  @Get('browse')
  browse(@Query('path') targetPath?: string) {
    return this.storageService.browseDirectory(targetPath);
  }

  @RequirePermissions('storage.manage')
  @Post('mkdir')
  createDirectory(@Body() body: { parentPath: string; folderName: string }) {
    return this.storageService.createDirectory(body.parentPath, body.folderName);
  }

  @RequirePermissions('storage.manage')
  @Post('test-access')
  testAccess(@Body() body: { path: string }) {
    return this.storageService.testReadWrite(body.path);
  }

  @RequirePermissions('storage.migrate')
  @Post('migrate/plan')
  planMigration(@Body() body: { newBasePath: string }) {
    return this.storageService.planMigration(body.newBasePath);
  }

  @RequirePermissions('storage.migrate')
  @Post('migrate/execute')
  executeMigration(
    @Body() body: { newBasePath: string; confirm: boolean },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.storageService.executeMigration(body.newBasePath, Boolean(body.confirm), req.principal);
  }
}
