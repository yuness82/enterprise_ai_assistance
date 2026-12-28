import { Controller, Get, Module } from '@nestjs/common';
import { CryptoService } from './common/crypto.service';
import { PlatformStateService } from './common/platform-state.service';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { IdentityGuard } from './modules/auth/identity.guard';
import { SetupController } from './modules/setup/setup.controller';
import { SetupService } from './modules/setup/setup.service';
import { AuthorizationService } from './modules/iam/authorization.service';
import { IamController } from './modules/iam/iam.controller';
import { PublicAccessController } from './modules/public-access/public-access.controller';
import { RegistryController } from './modules/registry/registry.controller';
import { SsoController } from './modules/sso/sso.controller';
import { DocumentsController } from './modules/documents/documents.controller';
import { ChatController } from './modules/chat/chat.controller';
import { AdminController } from './modules/admin/admin.controller';
import { ConversationStorageService } from './modules/conversations/conversation-storage.service';
import { ConversationsController } from './modules/conversations/conversations.controller';
import { MongoDBSecurityService } from './modules/security-storage-backup/mongodb-security.service';
import { MongoDBSecurityController } from './modules/security-storage-backup/mongodb-security.controller';
import { DocumentStorageAdminService } from './modules/security-storage-backup/document-storage-admin.service';
import { StorageController } from './modules/security-storage-backup/storage.controller';
import { BackupManagementService } from './modules/security-storage-backup/backup-management.service';
import { BackupController } from './modules/security-storage-backup/backup.controller';
import { OrganizationsController } from './modules/organizations/organizations.controller';
import { ResourceManagementService } from './modules/ai-platform/resource-management.service';
import { AiGatewayService } from './modules/ai-platform/ai-gateway.service';
import { AiPlatformController } from './modules/ai-platform/ai-platform.controller';
import { KnowledgeGraphService } from './modules/knowledge-graph/knowledge-graph.service';
import { KnowledgeGraphController } from './modules/knowledge-graph/knowledge-graph.controller';
import { ToolRegistryService } from './modules/agents-workflows/tool-registry.service';
import { AgentRuntimeService } from './modules/agents-workflows/agent-runtime.service';
import { WorkflowEngineService } from './modules/agents-workflows/workflow-engine.service';
import { AgentsWorkflowsController } from './modules/agents-workflows/agents-workflows.controller';
import { AiGuardrailsService } from './modules/governance-eval-obs/guardrails.service';
import { GovernanceEvalObsService } from './modules/governance-eval-obs/governance-eval-obs.service';
import { GovernanceEvalObsController } from './modules/governance-eval-obs/governance-eval-obs.controller';
import { OnboardingController } from './modules/onboarding/onboarding.controller';
import { FaqController } from './modules/faq/faq.controller';

@Controller('api/v1/health')
class HealthController {
  @Get()
  check() {
    return { status: 'ok', service: 'ai-api', timestamp: new Date().toISOString() };
  }
}

@Module({
  controllers: [
    HealthController,
    SetupController,
    AuthController,
    IamController,
    PublicAccessController,
    RegistryController,
    SsoController,
    DocumentsController,
    ChatController,
    ConversationsController,
    MongoDBSecurityController,
    StorageController,
    BackupController,
    OrganizationsController,
    AiPlatformController,
    KnowledgeGraphController,
    AgentsWorkflowsController,
    GovernanceEvalObsController,
    OnboardingController,
    FaqController,
    AdminController,
  ],
  providers: [
    PlatformStateService,
    CryptoService,
    SetupService,
    AuthService,
    IdentityGuard,
    AuthorizationService,
    RegistryController,
    ConversationStorageService,
    MongoDBSecurityService,
    DocumentStorageAdminService,
    BackupManagementService,
    ResourceManagementService,
    AiGatewayService,
    KnowledgeGraphService,
    ToolRegistryService,
    AgentRuntimeService,
    WorkflowEngineService,
    AiGuardrailsService,
    GovernanceEvalObsService,
  ],
})
export class AppModule {}
