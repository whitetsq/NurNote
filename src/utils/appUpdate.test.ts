import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTrialRelease, compareVersions, normalizeVersion, shouldPromptApkUpdate } from './appUpdate';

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

test('trial release checks reject other channels and discard download links', () => {
  const trial = { applicationId: 'com.nurnote.app.trial', version: '2.0.3', versionCode: 6,
    notes: '试学版更新', releaseUrl: 'https://example.org/', apkDownloadUrl: 'https://example.org/x.apk' };
  const info = parseTrialRelease(trial);
  assert.equal(info.latestVersion, trial.version);
  assert.equal(info.apkDownloadUrl, '');
  assert.equal(info.releaseUrl, '');
  for (const input of [null, {}, { ...trial, applicationId: 'com.nurnote.app' },
    { ...trial, versionCode: -1 }, { ...trial, version: '2.0.3-beta' }]) {
    assert.throws(() => parseTrialRelease(input));
  }
});
