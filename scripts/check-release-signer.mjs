import { readFileSync } from 'node:fs';

// Public certificate fingerprint. A new signing identity requires an explicit migration.
const expected = '3e3c42e70819f39728bf8b6b8f92d17bad3e79421d5c1b4ee5a1d7d76710c5fa';
const report = readFileSync(0, 'utf8');
const signers = [...report.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$/gmi)];
if (signers.length !== 1 || signers[0][1].toLowerCase() !== expected ||
    !/^Verified using v2 scheme \(APK Signature Scheme v2\): true$/m.test(report)) {
  throw new Error('Expected a single pinned production signer and APK signature scheme v2');
}
console.log('Production signing certificate verified');
