import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';
import { BackupDatabaseType, BackupManagementService } from './backup-management.service';

@ApiTags('Centralized Database Backup & Restore')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/backups')
export class BackupController {
  constructor(private readonly backupService: BackupManagementService) {}

  @RequirePermissions('backup.view')
  @Get('dashboard')
  getDashboard() {
    return this.backupService.getDashboardSummary();
  }

  @RequirePermissions('backup.view')
  @Get('databases')
  listDatabases() {
    return this.backupService.listDatabases();
  }

  @RequirePermissions('backup.create')
  @Post('databases')
  registerDatabase(
    @Body()
    body: {
      name: string;
      type: BackupDatabaseType;
      host: string;
      port: number;
      databaseName: string;
      username: string;
      password: string;
      backupDestinationId?: string;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.backupService.registerDatabase(body, req.principal);
  }

  @RequirePermissions('backup.view')
  @Get('destinations')
  listDestinations() {
    return this.backupService.listDestinations();
  }

  @RequirePermissions('backup.create')
  @Post('destinations')
  addDestination(
    @Body() body: { name: string; path: string; type: 'LOCAL_DIR' | 'DEDICATED_VOLUME' | 'INTERNAL_NAS' },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.backupService.addDestination(body, req.principal);
  }

  @RequirePermissions('backup.view')
  @Get()
  listBackups(@Query('databaseId') databaseId?: string, @Query('status') status?: string) {
    return this.backupService.listBackups({ databaseId, status });
  }

  @RequirePermissions('backup.create')
  @Post('create-now')
  createBackupNow(
    @Body()
    body: {
      databaseId: string;
      destinationId?: string;
      scope?: 'FULL' | 'SCHEMA' | 'SELECTED_OBJECTS';
      backupName?: string;
      description?: string;
      compressed?: boolean;
      encrypted?: boolean;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.backupService.createBackupNow(body, req.principal);
  }

  @RequirePermissions('backup.view')
  @Post(':id/verify')
  verifyIntegrity(@Param('id') id: string) {
    return this.backupService.verifyBackupIntegrity(id);
  }

  @RequirePermissions('backup.create')
  @Patch(':id/protect')
  toggleProtect(@Param('id') id: string, @Body() body: { protected: boolean }) {
    return this.backupService.toggleProtectBackup(id, Boolean(body.protected));
  }

  @RequirePermissions('backup.delete')
  @Delete(':id')
  deleteBackup(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    return this.backupService.deleteBackup(id, req.principal);
  }

  @RequirePermissions('backup.delete')
  @Post('retention-cleanup')
  runRetentionCleanup(@Req() req: { principal: ResolvedPrincipal }) {
    return this.backupService.runRetentionCleanup(req.principal);
  }

  @RequirePermissions('backup.schedule.manage')
  @Get('schedules')
  listSchedules() {
    return this.backupService.listSchedules();
  }

  @RequirePermissions('backup.schedule.manage')
  @Post('schedules')
  createSchedule(
    @Body()
    body: {
      databaseId: string;
      scope: 'FULL' | 'SCHEMA' | 'SELECTED_OBJECTS';
      destinationId: string;
      frequency: 'HOURLY' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';
      cronExpression?: string;
      compressed: boolean;
      encrypted: boolean;
      retentionDays: number;
      keepLastN: number;
      retryOnFailure: boolean;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.backupService.createSchedule(body, req.principal);
  }

  @RequirePermissions('backup.schedule.manage')
  @Patch('schedules/:id')
  toggleSchedule(
    @Param('id') id: string,
    @Body() body: { status: 'ACTIVE' | 'PAUSED' },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.backupService.toggleSchedule(id, body.status, req.principal);
  }

  @RequirePermissions('backup.schedule.manage')
  @Delete('schedules/:id')
  deleteSchedule(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    return this.backupService.deleteSchedule(id, req.principal);
  }

  @RequirePermissions('backup.create')
  @Post('rotate-key')
  rotateKey(@Req() req: { principal: ResolvedPrincipal }) {
    return this.backupService.rotateEncryptionKey(req.principal);
  }

  @RequirePermissions('backup.restore')
  @Post('restore')
  restoreBackup(
    @Body() body: { backupId: string; targetDatabaseId?: string; confirmRestore: boolean },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    return this.backupService.restoreBackup(body, req.principal);
  }
}
