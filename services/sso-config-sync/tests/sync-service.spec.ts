import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapRecords } from '../src/sync-service';

describe('SSO Config Sync Mapping', () => {
  it('maps external SSO database columns to normalized internal app/menu fields', () => {
    const externalRows = [
      { APP_ID: 1, SYS_CODE: 'LOAN', SYS_TITLE: 'سیستم تسهیلات', BASE_URL: 'https://loan.internal' },
    ];
    const mapped = mapRecords<{ externalId: number; code: string; name: string; baseUrl: string }>(
      externalRows,
      {
        externalId: 'APP_ID',
        code: 'SYS_CODE',
        name: 'SYS_TITLE',
        baseUrl: 'BASE_URL',
      },
    );
    assert.equal(mapped.length, 1);
    assert.equal(mapped[0].code, 'LOAN');
    assert.equal(mapped[0].name, 'سیستم تسهیلات');
  });
});
