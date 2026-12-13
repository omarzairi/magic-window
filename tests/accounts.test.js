import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAccounts } from '../public/lib/accounts.js';

test('same account is rejected with the switch-account message', () => {
  const result = checkAccounts({ id: 'user1', display_name: 'OMAR' }, { id: 'user1', display_name: 'OMAR' });
  assert.equal(result.ok, false);
  assert.match(result.message, /Not you\?/);
});

test('different accounts pass', () => {
  assert.deepEqual(
    checkAccounts({ id: 'user1' }, { id: 'user2' }),
    { ok: true },
  );
});
