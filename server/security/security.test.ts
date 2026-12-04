import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAuthEnabled,
  issueAccessToken,
  verifyAccessToken,
  verifyInviteCode,
} from './auth';
import { AiQuotaGuard } from './rateLimit';

test('invite code auth rejects wrong codes and verifies valid signed tokens', () => {
  const cfg = {
    inviteCodesRaw: 'NURSE2027, FRIEND88',
    tokenSecret: 'test-signing-secret-xyz',
    ttlSeconds: 3600,
  };
  assert.equal(isAuthEnabled(cfg), true);
  assert.equal(verifyInviteCode('WRONG', cfg), null);

  const member = verifyInviteCode('FRIEND88', cfg);
  assert.equal(member, 'member-2');

  const now = 1_700_000_000_000;
  const { token } = issueAccessToken(member!, cfg, now);
  const verified = verifyAccessToken(token, cfg, now + 60_000);
  assert.equal(verified?.sub, 'member-2');

  // Tampered token must fail
  assert.equal(verifyAccessToken(`${token}x`, cfg, now + 60_000), null);

  // Expired token must fail
  assert.equal(verifyAccessToken(token, cfg, now + 4_000_000), null);
});

test('AiQuotaGuard enforces concurrency, per-minute rate limit, user daily, and global daily limits', () => {
  const guard = new AiQuotaGuard({
    maxPerMinutePerUser: 3,
    maxConcurrentPerUser: 1,
    maxDailyPerUser: 4,
    maxDailyGlobal: 5,
  });

  const t0 = Date.UTC(2026, 11, 4, 10, 0, 0);

  // First succeeds
  assert.equal(guard.acquire('u1', t0).allowed, true);
  // Second concurrent fails before release
  assert.equal(guard.acquire('u1', t0 + 100).code, 'CONCURRENCY_LIMIT');
  guard.release('u1');

  // Hit per-minute cap (3/min)
  assert.equal(guard.acquire('u1', t0 + 200).allowed, true);
  guard.release('u1');
  assert.equal(guard.acquire('u1', t0 + 300).allowed, true);
  guard.release('u1');
  assert.equal(guard.acquire('u1', t0 + 400).code, 'RATE_LIMITED');

  // Next minute -> 4th succeeds, 5th hits per-user daily cap (4/day)
  assert.equal(guard.acquire('u1', t0 + 65_000).allowed, true);
  guard.release('u1');
  assert.equal(guard.acquire('u1', t0 + 66_000).code, 'USER_DAILY_QUOTA');

  // Another user hits global cap (5/day) on 2nd call
  assert.equal(guard.acquire('u2', t0 + 66_000).allowed, true);
  guard.release('u2');
  assert.equal(guard.acquire('u2', t0 + 67_000).code, 'GLOBAL_DAILY_BUDGET');
});
