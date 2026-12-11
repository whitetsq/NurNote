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

test('HTTP /api/ai/* routes enforce invite-code authentication (401) and rate limiting (429)', async (t) => {
  const fs = await import('node:fs');
  const http = await import('node:http');

  const prevInvite = process.env.APP_INVITE_CODES;
  const prevSecret = process.env.APP_TOKEN_SECRET;
  const prevQuotaPath = process.env.QUOTA_STORE_PATH;
  const tempQuotaPath = `/tmp/nurnote-security-test-quota-${Date.now()}-${Math.random().toString(16).slice(2)}.json`;
  process.env.APP_INVITE_CODES = 'REGRESS2027';
  process.env.APP_TOKEN_SECRET = 'regression-test-secret-0123456789abcdef';
  process.env.QUOTA_STORE_PATH = tempQuotaPath;

  const { createApp } = await import('../../server');

  const app = createApp({
    getProviders: () => ({
      textProvider: 'deepseek',
      visionProvider: 'deepseek',
      ttsProvider: 'browser-only',
      deepseekModel: 'deepseek-chat',
      deepseekBaseUrl: 'https://api.deepseek.com',
    }),
    callTextLlm: async () =>
      JSON.stringify({
        cards: [
          {
            subject: '专业知识',
            chapter: '循环系统 · 心力衰竭',
            front: '洋地黄给药前成人脉率低于多少次/分应暂停？',
            back: '低于 60 次/分应暂停给药并报告医生。',
            mnemonic: '洋地黄看心率，低于六十要停药',
            linkNote: '关联低钾血症易诱发洋地黄中毒',
          },
        ],
      }),
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  t.after(async () => {
    if (prevInvite === undefined) delete process.env.APP_INVITE_CODES;
    else process.env.APP_INVITE_CODES = prevInvite;
    if (prevSecret === undefined) delete process.env.APP_TOKEN_SECRET;
    else process.env.APP_TOKEN_SECRET = prevSecret;
    if (prevQuotaPath === undefined) delete process.env.QUOTA_STORE_PATH;
    else process.env.QUOTA_STORE_PATH = prevQuotaPath;
    try {
      fs.unlinkSync(tempQuotaPath);
    } catch {
      // Ignore if file was not created
    }
    server.closeAllConnections?.();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  // 1. Unauthenticated /api/ai/* call MUST return 401 AUTH_REQUIRED
  const unauthRes = await fetch(`${baseUrl}/api/ai/generate-cards`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      notes: '洋地黄中毒护理要点：成人脉率低于60次/分应暂停给药。',
      privacyConfirmed: true,
      count: 2,
    }),
  });
  assert.equal(unauthRes.status, 401);
  const unauthBody = (await unauthRes.json()) as { code?: string };
  assert.equal(unauthBody.code, 'AUTH_REQUIRED');

  // 2. Wrong invite code MUST return 401
  const badRedeem = await fetch(`${baseUrl}/api/auth/redeem`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.88.1.1' },
    body: JSON.stringify({ inviteCode: 'WRONG-CODE' }),
  });
  assert.equal(badRedeem.status, 401);

  // 3. Valid invite code issues signed Bearer token
  const okRedeem = await fetch(`${baseUrl}/api/auth/redeem`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.88.1.1' },
    body: JSON.stringify({ inviteCode: 'REGRESS2027' }),
  });
  assert.equal(okRedeem.status, 200);
  const redeemJson = (await okRedeem.json()) as { token?: string };
  assert.ok(redeemJson.token);

  // 4. Authenticated /api/auth/status reflects authenticated: true
  const statusRes = await fetch(`${baseUrl}/api/auth/status`, {
    headers: { Authorization: `Bearer ${redeemJson.token}` },
  });
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as { authEnabled: boolean; authenticated: boolean };
  assert.equal(statusJson.authEnabled, true);
  assert.equal(statusJson.authenticated, true);

  // 5. Authenticated calls succeed up to per-minute cap (default 8), then hit 429 RATE_LIMITED
  let okCount = 0;
  let got429 = false;
  for (let i = 0; i < 12; i++) {
    const aiRes: Response = await fetch(`${baseUrl}/api/ai/generate-cards`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${redeemJson.token}`,
      },
      body: JSON.stringify({
        notes: `心力衰竭护理要点第 ${i + 1} 条：劳力性呼吸困难最早出现，夜间阵发性呼吸困难较典型。`,
        privacyConfirmed: true,
        count: 2,
      }),
    });
    if (aiRes.status === 429) {
      got429 = true;
      const body = (await aiRes.json()) as { code?: string };
      assert.equal(body.code, 'RATE_LIMITED');
      assert.ok(aiRes.headers.get('retry-after'));
      break;
    }
    assert.equal(aiRes.status, 200);
    okCount += 1;
  }
  assert.ok(okCount >= 1, 'Authenticated requests under cap must succeed');
  assert.equal(got429, true, 'Repeated requests must trigger 429 RATE_LIMITED');
});
