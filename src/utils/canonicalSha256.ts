/**
 * Canonical JSON serialization and pure-TypeScript FIPS 180-4 SHA-256 implementation.
 *
 * Works synchronously and deterministically across Node.js, Bun, browsers, PWAs,
 * and Capacitor Android WebViews (including non-HTTPS local preview origins where
 * `crypto.subtle` may be unavailable).
 *
 * Canonicalization contract (aligned with upstream Python `json.dumps(..., ensure_ascii=False, sort_keys=True, separators=(',', ':'))`):
 * 1. Remove top-level `package_sha256` field.
 * 2. Recursively sort all object keys lexicographically (UTF-16 code unit order / ASCII keys).
 * 3. Preserve array order.
 * 4. Serialize compact UTF-8 JSON without trailing newline.
 * 5. Hash UTF-8 bytes with SHA-256 -> lowercase 64-character hex string.
 *
 * Security note: SHA-256 verifies file integrity against accidental corruption or
 * unsigned modification; it does NOT provide cryptographic publisher authentication.
 */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_H0 = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export function sha256HexBytes(bytes: Uint8Array): string {
  const bitLen = bytes.length * 8;
  // Pad: 1 byte (0x80) + k zero bytes + 8 bytes length => multiple of 64 bytes
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes, 0);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = SHA256_H0[0];
  let h1 = SHA256_H0[1];
  let h2 = SHA256_H0[2];
  let h3 = SHA256_H0[3];
  let h4 = SHA256_H0[4];
  let h5 = SHA256_H0[5];
  let h6 = SHA256_H0[6];
  let h7 = SHA256_H0[7];

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

export function sha256HexUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return sha256HexBytes(bytes);
}

export function canonicalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeJsonValue(item));
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    const keys = Object.keys(record).sort();
    for (const key of keys) {
      const v = record[key];
      if (v !== undefined) {
        sorted[key] = canonicalizeJsonValue(v);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeJsonValue(value));
}

export function computeExternalPackageSha256(rawPackageObject: Record<string, unknown>): string {
  const withoutHash: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawPackageObject)) {
    if (key === 'package_sha256') continue;
    if (value !== undefined) {
      withoutHash[key] = value;
    }
  }
  return sha256HexUtf8(canonicalJsonStringify(withoutHash));
}

export const SHA256_INTEGRITY_DISCLAIMER =
  'SHA-256 哈希仅校验文件完整性（防传输损坏或意外篡改），不等同于发布者身份认证。';

export type PackageIntegrityCheckResult =
  | {
      ok: true;
      computedSha256: string;
      declaredSha256: string;
      note: string;
    }
  | {
      ok: false;
      code: 'SHA256_MISSING' | 'SHA256_FORMAT_INVALID' | 'SHA256_MISMATCH';
      computedSha256?: string;
      declaredSha256?: string;
      error: string;
    };

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

export function verifyExternalPackageIntegrity(
  rawPackageObject: Record<string, unknown>
): PackageIntegrityCheckResult {
  const declaredRaw = rawPackageObject.package_sha256;
  if (typeof declaredRaw !== 'string' || !declaredRaw.trim()) {
    return {
      ok: false,
      code: 'SHA256_MISSING',
      error: `知识包缺少 package_sha256 完整性摘要字段，已拒绝导入。${SHA256_INTEGRITY_DISCLAIMER}`,
    };
  }

  const declaredSha256 = declaredRaw.trim().toLowerCase();
  if (!SHA256_HEX_REGEX.test(declaredSha256)) {
    return {
      ok: false,
      code: 'SHA256_FORMAT_INVALID',
      declaredSha256,
      error: `知识包 package_sha256 格式无效（需为 64 位十六进制 SHA-256），已拒绝导入。`,
    };
  }

  const computedSha256 = computeExternalPackageSha256(rawPackageObject);
  if (computedSha256 !== declaredSha256) {
    return {
      ok: false,
      code: 'SHA256_MISMATCH',
      computedSha256,
      declaredSha256,
      error: `完整性校验失败：package_sha256 与规范化 JSON 计算结果不一致（声明 ${declaredSha256.slice(
        0,
        12
      )}…，实算 ${computedSha256.slice(0, 12)}…），已拒绝写入。${SHA256_INTEGRITY_DISCLAIMER}`,
    };
  }

  return {
    ok: true,
    computedSha256,
    declaredSha256,
    note: `完整性已校验（${SHA256_INTEGRITY_DISCLAIMER}）`,
  };
}
