import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import * as http from 'http';
import {
  DocumentClassification,
  DocumentStatus,
  PrincipalType,
  ResolvedPrincipal,
} from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../src/common/platform-state.service';
import { ResourceManagementService } from '../src/modules/ai-platform/resource-management.service';
import { AiGatewayService } from '../src/modules/ai-platform/ai-gateway.service';
import { ToolRegistryService } from '../src/modules/agents-workflows/tool-registry.service';
import { WorkflowEngineService } from '../src/modules/agents-workflows/workflow-engine.service';
import { AgentRuntimeService } from '../src/modules/agents-workflows/agent-runtime.service';

function userFor(orgId: string, id: string, roles: string[] = ['USER'], permissions: string[] = []): ResolvedPrincipal {
  return {
    principalId: id,
    principalType: PrincipalType.LOCAL_AUTHENTICATED,
    organizationId: orgId,
    username: id,
    displayName: id,
    roles,
    permissions,
    allowedApplications: ['APP_A'],
    isAnonymous: false,
  };
}

describe('p4 Targeted Remediation V2 — Phases A–E', () => {
  it('Phase A: isolates AgentRuntimeService documents and ToolRegistryService menus by organization & permissions', async () => {
    const state = new PlatformStateService();
    state.documents.set('doc-org-a', {
      id: 'doc-org-a',
      organizationId: 'org-a',
      collectionCode: 'GEN',
      title: 'گزارش محرمانه بودجه',
      applicationCode: 'APP_A',
      classification: DocumentClassification.INTERNAL,
      status: DocumentStatus.PUBLISHED,
      isPublic: false,
      currentVersion: 1,
      filePath: '/tmp/a.txt',
      mimeType: 'text/plain',
      ocrStatus: 'COMPLETED',
      createdAt: new Date().toISOString(),
    });
    state.menus.set('menu-org-a', {
      id: 'menu-org-a',
      organizationId: 'org-a',
      applicationCode: 'APP_A',
      code: 'M_A',
      title: 'منوی بودجه آلفا',
      description: 'بودجه',
      keywordsFa: ['بودجه'],
      route: '/budget',
      sortOrder: 1,
      isActive: true,
      isPublic: false,
      requiredPermission: 'budget:read',
    });

    const tools = new ToolRegistryService(state);
    const agents = new AgentRuntimeService(state, tools);

    // Org B user cannot see Org A docs or menus
    const orgBUser = userFor('org-b', 'u-b', ['ADMIN'], ['public:menus:read', 'budget:read']);
    const menuResB = await tools.executeTool('tool-nav-lookup', { query: 'بودجه' }, orgBUser);
    assert.equal((menuResB.result as { count: number }).count, 0);

    const agentResB = await agents.runSupervisor('گزارش بودجه را بده', orgBUser);
    const retStepB = agentResB.toolResult as { matchedDocuments?: unknown[] } | undefined;
    assert.equal(retStepB?.matchedDocuments?.length ?? 0, 0);

    // Org A user without 'budget:read' cannot see the permission-gated menu, whereas user with permission can
    const orgAUserNoPerm = userFor('org-a', 'u-a1', ['USER'], ['public:menus:read']);
    const menuResNoPerm = await tools.executeTool('tool-nav-lookup', { query: 'بودجه' }, orgAUserNoPerm);
    assert.equal((menuResNoPerm.result as { count: number }).count, 0);

    const orgAUserWithPerm = userFor('org-a', 'u-a2', ['USER'], ['public:menus:read', 'budget:read']);
    const menuResOk = await tools.executeTool('tool-nav-lookup', { query: 'بودجه' }, orgAUserWithPerm);
    assert.equal((menuResOk.result as { count: number }).count, 1);
  });

  it('Phase C & D: WorkflowEngineService rejects missing toolId (FAILED) and shares persistent state', async () => {
    const state = new PlatformStateService();
    const tools = new ToolRegistryService(state);
    const wfEngine1 = new WorkflowEngineService(state, tools);
    const admin = userFor('org-a', 'admin-a', ['ADMIN'], ['admin:workflows', 'ai.workflows.approve']);

    const wf = wfEngine1.prepareWorkflow(
      {
        workflowCode: 'NO_HANDLER',
        title: 'فرآیند بدون ابزار',
        payload: { test: true },
        requiresApproval: true,
      },
      admin,
    );

    // Shared state across new WorkflowEngineService instance
    const wfEngine2 = new WorkflowEngineService(state, tools);
    const res = await wfEngine2.approveAndExecute(wf.id, 'APPROVE', 'تایید', admin);
    assert.equal(res.status, 'FAILED');
    assert.ok(res.executionError?.includes('ابزار'));
  });

  it('Phase B & E: enforces real concurrency slots across HTTP inference and marks TIMED_OUT/FAILED accurately', async () => {
    const state = new PlatformStateService();
    const resources = new ResourceManagementService(state);
    const admin = userFor('org-a', 'admin-a', ['ADMIN'], ['ai.resources.manage', 'ai.gateway.manage']);
    resources.updatePolicy({ maximum_concurrent_inference: 1, maximum_queue_size: 1 }, admin);

    // Direct acquireInferenceSlot never returns acquired:true when limit is reached
    const s1 = resources.acquireInferenceSlot();
    const s2 = resources.acquireInferenceSlot();
    assert.equal(s1.acquired, true);
    assert.equal(s2.acquired, false);
    resources.releaseInferenceSlot();

    // Slow mock HTTP server to verify slot is held during inference and timeout is propagated
    const server = http.createServer((_req, res) => {
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: 'ok' }));
      }, 250);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const gateway = new AiGatewayService(resources, state);
      gateway.registerModel(
        {
          name: 'Slow Agent Model',
          version: '1.0.0',
          provider: 'OPENAI_COMPATIBLE',
          role: 'AGENT',
          modelPathOrEndpoint: `http://127.0.0.1:${port}`,
          format: 'API',
          contextWindow: 4096,
          maxOutputTokens: 256,
          estimatedRamGb: 1,
          priority: 0,
          isActive: true,
        },
        admin,
      );

      // Force tight timeout via invokeModel
      const inferTimeout = await gateway.invokeModel('AGENT', [{ role: 'user', content: 'hi' }], admin, { timeoutMs: 50 });
      assert.equal(inferTimeout.ok, false);
      if (!inferTimeout.ok) assert.equal(inferTimeout.errorState, 'TIMEOUT');
      assert.equal(resources.getLiveTelemetry().activeInferences, 0);
    } finally {
      server.close();
    }
  });

  it('discovers Ollama/LM Studio models, masks apiKey, and assigns model to AgentRuntimeService', async () => {
    const state = new PlatformStateService();
    const resources = new ResourceManagementService(state);
    const gateway = new AiGatewayService(resources, state);
    const tools = new ToolRegistryService(state);
    const agents = new AgentRuntimeService(state, tools, gateway);
    const admin = userFor('default-org', 'admin-ext', ['ADMIN'], ['ai.gateway.manage', 'ai.agents.manage']);

    const mockSrv = http.createServer((req, res) => {
      if (req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ models: [{ name: 'qwen2.5:14b', details: { parameter_size: '14B' } }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => mockSrv.listen(0, '127.0.0.1', resolve));
    const port = (mockSrv.address() as { port: number }).port;

    try {
      const disc = await gateway.discoverProviderModels({
        provider: 'OLLAMA',
        endpointUrl: `http://127.0.0.1:${port}`,
      });
      assert.equal(disc.reachable, true);
      assert.equal(disc.models.length, 1);
      assert.equal(disc.models[0].name, 'qwen2.5:14b');

      const imported = gateway.registerDiscoveredModels(
        {
          provider: 'OLLAMA',
          endpointUrl: `http://127.0.0.1:${port}`,
          apiKey: 'secret-key-123',
          modelNames: ['qwen2.5:14b'],
        },
        admin,
      );
      assert.equal(imported.imported, 1);
      assert.equal(imported.models[0].apiKey, '********');

      const updated = agents.assignAgentModel('agent-supervisor', imported.models[0].id, admin);
      assert.equal(updated.assignedModelId, imported.models[0].id);
    } finally {
      mockSrv.close();
    }
  });
});
