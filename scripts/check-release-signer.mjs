import { readFileSync } from 'node:fs';

// Public certificate fingerprint. A new signing identity requires an explicit migration.
const expected = '03fcf6f323486d906d3ea61667483d7a6bd71e3f030505a9d03f4e9094357be3';
const report = readFileSync(0, 'utf8');
const signers = [...report.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$/gmi)];
if (signers.length !== 1 || signers[0][1].toLowerCase() !== expected ||
    !/^Verified using v2 scheme \(APK Signature Scheme v2\): true$/m.test(report)) {
  throw new Error('Expected a single pinned production signer and APK signature scheme v2');
}
console.log('Production signing certificate verified');
