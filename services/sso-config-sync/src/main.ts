import express, { Request, Response } from 'express';
import { DatabaseConnectionConfig } from '@enterprise-ai/database-abstractions';
import { SsoSyncService, SyncMappingConfig, TableMappingConfig } from './sync-service';

const app = express();
app.use(express.json({ limit: '2mb' }));
const syncService = new SsoSyncService();

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'sso-config-sync' });
});

app.post('/discover', async (req: Request, res: Response) => {
  try {
    const config = req.body as DatabaseConnectionConfig;
    const result = await syncService.discoverDatabase(config);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Discovery failed' });
  }
});

app.post('/discover/table', async (req: Request, res: Response) => {
  try {
    const { config, schema, table } = req.body as {
      config: DatabaseConnectionConfig;
      schema: string;
      table: string;
    };
    const result = await syncService.discoverTableDetails(config, schema, table);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Table discovery failed' });
  }
});

app.post('/preview', async (req: Request, res: Response) => {
  try {
    const { config, mapping, limit } = req.body as {
      config: DatabaseConnectionConfig;
      mapping: TableMappingConfig;
      limit?: number;
    };
    const rows = await syncService.previewMapping(config, mapping, limit);
    res.json({ rows });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Preview failed' });
  }
});

app.post('/sync', async (req: Request, res: Response) => {
  try {
    const { config, mapping } = req.body as {
      config: DatabaseConnectionConfig;
      mapping: SyncMappingConfig;
    };
    const result = await syncService.runSync(config, mapping);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Sync error' });
  }
});

const port = Number(process.env.PORT ?? 3011);
app.listen(port, () => {
  console.log(`sso-config-sync listening on port ${port}`);
});
