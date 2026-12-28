import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { BadRequestException } from '@nestjs/common';
import { PrincipalType, ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { PlatformStateService } from '../src/common/platform-state.service';
import { ResourceManagementService } from '../src/modules/ai-platform/resource-management.service';
import { AiGatewayService } from '../src/modules/ai-platform/ai-gateway.service';
import { ToolRegistryService } from '../src/modules/agents-workflows/tool-registry.service';
import { WorkflowEngineService } from '../src/modules/agents-workflows/workflow-engine.service';
import { AgentRuntimeService } from '../src/modules/agents-workflows/agent-runtime.service';

const adminPrincipal: ResolvedPrincipal = {
  principalId: 'admin-p3',
  principalType: PrincipalType.LOCAL_AUTHENTICATED,
  organizationId: 'default-org',
  username: 'admin-p3',
  displayName: 'مدیر آزمون',
  roles: ['ADMIN'],
  permissions: ['ai.gateway.manage', 'ai.resources.manage', 'admin:workflows', 'admin:agents'],
  allowedApplications: ['*'],
  isAnonymous: false,
};

describe('Phases B, D, E — Gateway Failure Semantics, RAM Policy, Workflows & Agents', () => {
  it('Phase B & D: verifies real HTTP model readiness and never fabricates LLM output on failure', async () => {
    const state = new PlatformStateService();
    const resources = new ResourceManagementService(state);
    const gateway = new AiGatewayService(resources, state);

    // 1. RAM policy persists to PlatformStateService
    resources.updatePolicy({ maximum_model_ram_gb: 32, minimum_available_ram_gb: 2 }, adminPrincipal);
    assert.ok(state.ramPolicy);

    // 2. Spin up a local mock LLM HTTP server
    const server = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }
      if (req.url === '/generate' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: 'پاسخ واقعی از سرویس مدل زبانی' }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const endpoint = `http://127.0.0.1:${addr.port}`;

    try {
      const mdl = gateway.registerModel(
        {
          name: 'Test HTTP Agent Model',
          version: '1.0.0',
          provider: 'OPENAI_COMPATIBLE',
          role: 'AGENT',
          modelPathOrEndpoint: endpoint,
          format: 'API',
          contextWindow: 4096,
          maxOutputTokens: 512,
          estimatedRamGb: 1,
          priority: 1,
          isActive: true,
        },
        adminPrincipal,
      );

      const checked = await gateway.verifyModelReadiness(mdl.id);
      assert.equal(checked.healthState, 'READY');

      // Connect AgentRuntimeService to Gateway and verify LLM output flows through
      const tools = new ToolRegistryService(state);
      const agents = new AgentRuntimeService(state, tools, gateway);
      const exec = await agents.runSupervisor('وضعیت سلامت سامانه چیست؟', adminPrincipal);
      assert.equal(exec.finalOutput, 'پاسخ واقعی از سرویس مدل زبانی');
      assert.equal(exec.modelMode, 'LLM');
      assert.ok(exec.steps.some((s: { agentId: string; summary: string }) => s.agentId === 'agent-evaluation' && s.summary.includes('پالایش')));
    } finally {
      server.close();
    }

    // 3. Unreachable model must report UNAVAILABLE and never fabricate a response
    const unreachable = gateway.registerModel(
      {
        name: 'Dead Model',
        version: '1.0.0',
        provider: 'OPENAI_COMPATIBLE',
        role: 'CHAT',
        modelPathOrEndpoint: 'http://127.0.0.1:59999',
        format: 'API',
        contextWindow: 4096,
        maxOutputTokens: 512,
        estimatedRamGb: 1,
        priority: 0,
        isActive: true,
      },
      adminPrincipal,
    );
    const deadCheck = await gateway.verifyModelReadiness(unreachable.id, 500);
    assert.equal(deadCheck.healthState, 'UNAVAILABLE');
    const inferFail = await gateway.invokeModel(
      'CHAT',
      [{ role: 'user', content: 'سلام' }],
      adminPrincipal,
      { timeoutMs: 500 },
    );
    assert.equal(inferFail.ok, false);
    if (!inferFail.ok) {
      assert.equal(inferFail.errorState, 'UNAVAILABLE');
    }
  });

  it('Phase B: WorkflowEngineService enforces approval TTL expiration (EXPIRED)', async () => {
    const state = new PlatformStateService();
    const tools = new ToolRegistryService(state);
    const workflows = new WorkflowEngineService(state, tools);

    const wf = workflows.prepareWorkflow(
      {
        workflowCode: 'WF_EXPIRE_TEST',
        title: 'آزمون انقضای تایید',
        payload: { x: 1 },
        requiresApproval: true,
        ttlSeconds: -10, // already expired
      },
      adminPrincipal,
    );

    await assert.rejects(
      () => workflows.approveAndExecute(wf.id, 'APPROVE', 'تایید دیرهنگام', adminPrincipal),
      BadRequestException,
    );
    assert.equal(wf.status, 'EXPIRED');
  });

  it('persists setupCompleted and state across PlatformStateService restarts', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-state-'));
    const stateFile = path.join(tmpDir, 'platform-state.json');
    process.env.STATE_FILE_PATH = stateFile;
    try {
      const s1 = new PlatformStateService();
      s1.identityConfig.setupCompleted = true;
      s1.persistState();

      const s2 = new PlatformStateService();
      assert.equal(s2.identityConfig.setupCompleted, true);
    } finally {
      delete process.env.STATE_FILE_PATH;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
