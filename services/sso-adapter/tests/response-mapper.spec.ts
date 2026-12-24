import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractByPath, mapSsoResponse } from '../src/response-mapper';

describe('SSO Adapter Response Mapper', () => {
  it('maps nested SSO API responses including arrays', () => {
    const rawSsoPayload = {
      data: {
        user: {
          id: 'emp-1024',
          username: 'reza.ahmadi',
          profile: { fullName: 'رضا احمدی' },
        },
        roles: [{ code: 'LOAN_OFFICER' }, { code: 'EMPLOYEE' }],
      },
    };

    assert.equal(extractByPath(rawSsoPayload, 'data.user.profile.fullName'), 'رضا احمدی');
    const mapped = mapSsoResponse(rawSsoPayload, {
      subject: 'data.user.id',
      username: 'data.user.username',
      displayName: 'data.user.profile.fullName',
      roles: 'data.roles[].code',
    });

    assert.deepEqual(mapped, {
      subject: 'emp-1024',
      username: 'reza.ahmadi',
      displayName: 'رضا احمدی',
      roles: ['LOAN_OFFICER', 'EMPLOYEE'],
    });
  });
});
