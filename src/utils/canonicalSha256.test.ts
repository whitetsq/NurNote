import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  canonicalJsonStringify,
  computeExternalPackageSha256,
  SHA256_INTEGRITY_DISCLAIMER,
  sha256HexUtf8,
  verifyExternalPackageIntegrity,
} from './canonicalSha256';

const LOCAL_PRIVATE_BETA_PATH = path.resolve(
  process.cwd(),
  '.private-packs/nurnote-knowledge-beta-0.1.json'
);

test('pure-TS sha256HexUtf8 matches node:crypto across empty, ASCII, and multi-byte UTF-8 inputs', () => {
  const samples = [
    '',
    'abc',
    'The quick brown fox jumps over the lazy dog',
    '初级护师203·循环系统·心力衰竭（洋地黄中毒<60次/分）',
    'a'.repeat(10_000),
    JSON.stringify({ z: 1, a: ['中文', true, null, 3.14] }),
  ];

  for (const s of samples) {
    const expected = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    const actual = sha256HexUtf8(s);
    assert.equal(actual, expected);
  }
});

test('canonicalJsonStringify sorts nested object keys deterministically while preserving array order', () => {
  const objA = {
    b: 2,
    a: { y: [3, 1, 2], x: '护理' },
    c: null,
  };
  const objB = {
    c: null,
    a: { x: '护理', y: [3, 1, 2] },
    b: 2,
  };

  assert.equal(canonicalJsonStringify(objA), canonicalJsonStringify(objB));
  assert.equal(
    canonicalJsonStringify(objA),
    '{"a":{"x":"护理","y":[3,1,2]},"b":2,"c":null}'
  );
});

test('verifyExternalPackageIntegrity accepts valid canonical SHA-256 and rejects tampered or missing hashes', () => {
  const basePkg = {
    schema_version: 'knowledge-beta-0.2',
    package_id: 'nurnote-test-v02',
    facts: [{ id: 'fact:1', revision: 1, statement: '正常血钾 3.5~5.5 mmol/L' }],
    cards: [{ id: 'card-1', fact_id: 'fact:1', back: '3.5~5.5 mmol/L', revision: 1 }],
  };

  const validHash = computeExternalPackageSha256(basePkg);
  const signed = { ...basePkg, package_sha256: validHash };

  const okRes = verifyExternalPackageIntegrity(signed);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.computedSha256, validHash);
    assert.equal(okRes.note.includes(SHA256_INTEGRITY_DISCLAIMER), true);
  }

  // Reordered top-level keys must produce the exact same hash
  const reordered = {
    cards: signed.cards,
    package_sha256: signed.package_sha256,
    facts: signed.facts,
    package_id: signed.package_id,
    schema_version: signed.schema_version,
  };
  assert.equal(verifyExternalPackageIntegrity(reordered).ok, true);

  // Tampering a single character in statement MUST fail integrity check
  const tampered = structuredClone(signed);
  tampered.facts[0].statement = '正常血钾 3.5~5.6 mmol/L';
  const badRes = verifyExternalPackageIntegrity(tampered);
  assert.equal(badRes.ok, false);
  if (!badRes.ok) {
    assert.equal(badRes.code, 'SHA256_MISMATCH');
  }

  // Missing package_sha256 MUST fail
  const missingRes = verifyExternalPackageIntegrity(basePkg);
  assert.equal(missingRes.ok, false);
  if (!missingRes.ok) {
    assert.equal(missingRes.code, 'SHA256_MISSING');
  }
});

test('matches real private beta-0.1 package_sha256 exactly when local private pack is present', (t) => {
  if (!fs.existsSync(LOCAL_PRIVATE_BETA_PATH)) {
    t.skip('Private beta pack is intentionally excluded from public repo');
    return;
  }

  const raw = fs.readFileSync(LOCAL_PRIVATE_BETA_PATH, 'utf8');
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const check = verifyExternalPackageIntegrity(parsed);

  assert.equal(check.ok, true);
  if (check.ok) {
    assert.equal(
      check.computedSha256,
      '58da43597d0d4b8a6d0baf16c24741556ed3c377acf1a5644d73080e6ddc4016'
    );
    assert.equal(check.declaredSha256, check.computedSha256);
  }
});
