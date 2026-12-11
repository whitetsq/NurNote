import assert from 'node:assert/strict';
import test from 'node:test';
import { compareVersions, normalizeVersion, shouldPromptApkUpdate } from './appUpdate';

test('normalizeVersion strips v prefix and prerelease suffixes', () => {
  assert.equal(normalizeVersion('v1.0.2'), '1.0.2');
  assert.equal(normalizeVersion(' V1.2.10-beta.1 '), '1.2.10');
});

test('compareVersions handles multi-digit segments accurately', () => {
  assert.equal(compareVersions('1.0.1', '1.0.2'), 1);
  assert.equal(compareVersions('1.0.2', '1.0.10'), 1);
  assert.equal(compareVersions('v1.0.2', '1.0.2'), 0);
  assert.equal(compareVersions('1.1.0', '1.0.9'), -1);
  assert.equal(compareVersions('invalid', '1.0.2'), 0);
});

test('shouldPromptApkUpdate only auto-prompts in native APK when newer and not skipped', () => {
  assert.equal(
    shouldPromptApkUpdate({
      isNativeApk: false,
      currentVersion: '1.0.1',
      latestVersion: '1.0.2',
    }),
    false
  );

  assert.equal(
    shouldPromptApkUpdate({
      isNativeApk: true,
      currentVersion: '1.0.1',
      latestVersion: '1.0.2',
      skippedVersion: null,
    }),
    true
  );

  assert.equal(
    shouldPromptApkUpdate({
      isNativeApk: true,
      currentVersion: '1.0.1',
      latestVersion: '1.0.2',
      skippedVersion: '1.0.2',
    }),
    false
  );

  assert.equal(
    shouldPromptApkUpdate({
      isNativeApk: true,
      currentVersion: '1.0.2',
      latestVersion: '1.0.2',
    }),
    false
  );

  assert.equal(
    shouldPromptApkUpdate({
      isNativeApk: true,
      currentVersion: '1.0.1',
      latestVersion: '1.0.2',
      skippedVersion: '1.0.2',
      manualCheck: true,
    }),
    true
  );
});
