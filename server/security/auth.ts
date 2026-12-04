import crypto from 'crypto';

export interface AuthConfig {
  inviteCodesRaw?: string;
  tokenSecret?: string;
  ttlSeconds?: number;
}

export interface VerifiedSession {
  sub: string;
  iat: number;
  exp: number;
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function parseInviteCodes(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length >= 4);
}

function getSigningKey(config: AuthConfig): Buffer {
  const configured = config.tokenSecret?.trim();
  if (configured) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  const codes = config.inviteCodesRaw?.trim();
  if (codes) {
    // Deterministic across CloudBase cold starts when APP_INVITE_CODES is set
    return crypto.createHash('sha256').update(`nurnote-hmac-v1:${codes}`).digest();
  }
  return crypto.createHash('sha256').update(EPHEMERAL_FALLBACK_SECRET).digest();
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value).digest();
}

export function isAuthEnabled(config: AuthConfig): boolean {
  return parseInviteCodes(config.inviteCodesRaw).length > 0;
}

/**
 * Constant-time invite code verification. Returns an opaque slot ID (e.g. "member-1") on match.
 */
export function verifyInviteCode(code: string, config: AuthConfig): string | null {
  const candidate = code.trim();
  if (!candidate) return null;
  const codes = parseInviteCodes(config.inviteCodesRaw);
  const candidateHash = sha256Buffer(candidate);

  for (let idx = 0; idx < codes.length; idx++) {
    const targetHash = sha256Buffer(codes[idx]);
    if (crypto.timingSafeEqual(candidateHash, targetHash)) {
      return `member-${idx + 1}`;
    }
  }
  return null;
}

export function issueAccessToken(
  subject: string,
  config: AuthConfig,
  nowMs = Date.now()
): { token: string; expiresAt: string } {
  const ttl = config.ttlSeconds ?? 60 * 60 * 24 * 30; // 30 days
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + ttl;
  const payload: VerifiedSession = { sub: subject, iat, exp };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningKey(config))
    .update(payloadB64)
    .digest('base64url');
  return {
    token: `v1.${payloadB64}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyAccessToken(
  token: string,
  config: AuthConfig,
  nowMs = Date.now()
): VerifiedSession | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const [, payloadB64, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningKey(config))
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as VerifiedSession;
    if (
      typeof parsed.sub !== 'string' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number'
    ) {
      return null;
    }
    const nowSec = Math.floor(nowMs / 1000);
    if (parsed.exp <= nowSec) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
