import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  DocumentClassification,
  DocumentStatus,
  PrincipalType,
  ResolvedPrincipal,
} from '@enterprise-ai/shared-types';
import { v4 as uuid } from 'uuid';
import * as path from 'path';
import * as fs from 'fs';
import { PlatformStateService } from '../../common/platform-state.service';
import { IdentityGuard, RequirePermissions } from '../auth/identity.guard';

@ApiTags('Enterprise Document Management')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/documents')
export class DocumentsController {
  private readonly storageDir = process.env.DOC_STORAGE_DIR ?? './tmp/documents';

  constructor(private readonly state: PlatformStateService) {
    fs.mkdirSync(this.storageDir, { recursive: true });
  }

  @RequirePermissions('admin:documents')
  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  uploadDocument(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body()
    body: {
      title: string;
      applicationCode?: string;
      collectionCode?: string;
      classification?: DocumentClassification;
      docNumber?: string;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    if (!body.title) {
      throw new BadRequestException('عنوان سند الزامی است');
    }
    const id = uuid();
    const safeName = file ? `${id}_${path.basename(file.originalname)}` : `${id}.txt`;
    const filePath = path.join(this.storageDir, safeName);
    if (file?.buffer) {
      fs.writeFileSync(filePath, file.buffer);
    }

    const doc = {
      id,
      organizationId: req.principal.organizationId,
      collectionCode: body.collectionCode ?? 'GENERAL',
      title: body.title,
      docNumber: body.docNumber,
      applicationCode: (body.applicationCode ?? 'GLOBAL').toUpperCase(),
      classification: body.classification ?? DocumentClassification.INTERNAL,
      status: DocumentStatus.PENDING_APPROVAL,
      isPublic: false, // Never public by default
      currentVersion: 1,
      filePath,
      mimeType: file?.mimetype ?? 'text/plain',
      ocrStatus: 'PENDING' as const,
      createdAt: new Date().toISOString(),
    };

    this.state.documents.set(id, doc);
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'DOCUMENT_UPLOADED',
      resourceType: 'DOCUMENT',
      resourceId: id,
      status: 'SUCCESS',
    });
    return doc;
  }

  @Get()
  listDocuments(@Req() req: { principal: ResolvedPrincipal }) {
    const isSuper = req.principal.roles.includes('SUPER_ADMIN');
    const docs = Array.from(this.state.documents.values()).filter(
      (d) => isSuper || d.organizationId === req.principal.organizationId,
    );
    if (req.principal.principalType === PrincipalType.ANONYMOUS_PUBLIC) {
      return docs.filter(
        (d) =>
          d.status === DocumentStatus.PUBLISHED &&
          d.isPublic &&
          d.classification === DocumentClassification.PUBLIC,
      );
    }
    return docs;
  }

  @RequirePermissions('admin:documents')
  @Post(':id/publish')
  publishDocument(
    @Param('id') id: string,
    @Body() body: { isPublic?: boolean; confirmPublicExposure?: boolean },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    const doc = this.state.documents.get(id);
    if (!doc) throw new NotFoundException('Document not found');
    if (doc.organizationId !== req.principal.organizationId && !req.principal.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('دسترسی به انتشار سند سازمان دیگر مجاز نیست');
    }

    if (body.isPublic) {
      if (!body.confirmPublicExposure) {
        throw new BadRequestException(
          'انتشار عمومی سند نیازمند تایید صریح مدیر سیستم (confirmPublicExposure=true) است',
        );
      }
      doc.classification = DocumentClassification.PUBLIC;
      doc.isPublic = true;
    }

    doc.status = DocumentStatus.PUBLISHED;
    this.state.recordAudit({
      actorId: req.principal.principalId,
      actorType: req.principal.principalType,
      action: 'DOCUMENT_PUBLISHED',
      resourceType: 'DOCUMENT',
      resourceId: id,
      status: 'SUCCESS',
      metadata: { isPublic: doc.isPublic, classification: doc.classification },
    });
    return doc;
  }

  @RequirePermissions('admin:documents')
  @Post(':id/archive')
  archiveDocument(@Param('id') id: string, @Req() req: { principal: ResolvedPrincipal }) {
    const doc = this.state.documents.get(id);
    if (!doc) throw new NotFoundException('Document not found');
    if (doc.organizationId !== req.principal.organizationId && !req.principal.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('دسترسی به بایگانی سند سازمان دیگر مجاز نیست');
    }
    doc.status = DocumentStatus.OBSOLETE;
    doc.isPublic = false;
    return doc;
  }
}
