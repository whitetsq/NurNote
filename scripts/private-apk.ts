import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readTrialPack } from './private-pack';

if (process.env.CI || process.env.NURNOTE_PUBLIC_BUILD === 'true') throw new Error('Local trial builds only');
const root = process.cwd();
const out = path.resolve('release-output');
const project = path.join(out, 'trial');
const windows = process.platform === 'win32';
// App revisions advance independently of knowledge releases.
const release = JSON.parse(fs.readFileSync('updates/trial.json', 'utf8'));
if (release.applicationId !== 'com.nurnote.app.trial' || !Number.isSafeInteger(release.versionCode) ||
    release.versionCode < 5 || !/^\d+\.\d+\.\d+$/.test(release.version)) throw new Error('Invalid trial release');
process.env.RUN_NUM = String(release.versionCode);
process.env.APP_VERSION = process.env.VITE_APP_VERSION = release.version;
const expectedSigner = 'd97ae122424db675d6088c9a12fc60f1d8e429e21dd4c80113b99d654304767c';
const key = path.join(os.homedir(), '.android', 'debug.keystore');
if (!fs.existsSync(key)) throw new Error('Missing original trial key. Do not generate a replacement.');
const folderPath = '.private-packs/trial-folder.txt';
const folder = fs.existsSync(folderPath) ? fs.readFileSync(folderPath, 'utf8').trim() : '';
if (folder && !/^[a-zA-Z0-9_-]{10,100}$/.test(folder)) throw new Error('Invalid trial folder');
process.env.VITE_TRIAL_FOLDER_ID = folder;
const { report } = readTrialPack();
const run = (args: string[], cwd = root) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });
run(['--import', 'tsx', 'scripts/accept-private.ts']);
run(['node_modules/vite/bin/vite.js', 'build', '--mode', 'private']);
fs.mkdirSync(project, { recursive: true });
const config = JSON.parse(fs.readFileSync('capacitor.config.json', 'utf8'));
config.webDir = '../private-web';
fs.writeFileSync(path.join(project, 'capacitor.config.json'), JSON.stringify(config));
fs.copyFileSync('package.json', path.join(project, 'package.json'));
const cap = path.resolve('node_modules/@capacitor/cli/bin/capacitor');
const android = path.join(project, 'android');
if (!fs.existsSync(android)) run([cap, 'add', 'android'], project);
run([cap, 'sync', 'android'], project);
run([path.resolve('scripts/configure-android.mjs')], project);

// Keep the debug trial's storage and signing identity separate from public releases.
const gradleFile = path.join(android, 'app/build.gradle');
const build = fs.readFileSync(gradleFile, 'utf8').replace(
  'applicationId "com.nurnote.app"', 'applicationId "com.nurnote.app.trial"');
if (!build.includes('applicationId "com.nurnote.app.trial"')) throw new Error('Unexpected trial application ID');
fs.writeFileSync(gradleFile, build);
const labels = path.join(android, 'app/src/main/res/values/strings.xml');
fs.writeFileSync(labels, fs.readFileSync(labels, 'utf8')
  .replaceAll('>护小记<', '>护小记试学<').replaceAll('>com.nurnote.app<', '>com.nurnote.app.trial<'));
const manifest = path.join(android, 'app/src/main/AndroidManifest.xml');
fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8')
  .replace('android:allowBackup="true"', 'android:allowBackup="false"'));
execFileSync(windows ? 'cmd.exe' : './gradlew',
  windows ? ['/d', '/c', 'gradlew.bat assembleRelease'] : ['assembleRelease'],
  { cwd: android, stdio: 'inherit' });
// Keep v3/v4's signing identity for in-place updates, without a debuggable build.
const unsigned = path.join(android, 'app/build/outputs/apk/release/app-release-unsigned.apk');
const apk = path.join(android, 'app/build/outputs/apk/release/trial.apk');
const tools = path.join(process.env.ANDROID_HOME!, 'build-tools/35.0.0');
const signer = path.join(tools, 'lib/apksigner.jar');
const permissions = execFileSync(path.join(tools, windows ? 'aapt.exe' : 'aapt'),
  ['dump', 'permissions', unsigned], { encoding: 'utf8' });
if (/android\.permission\.(CAMERA|READ_MEDIA_\w+|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|RECORD_AUDIO|REQUEST_INSTALL_PACKAGES)/.test(permissions)) {
  throw new Error('Unexpected Android permissions in trial build');
}
execFileSync('java', ['-jar', signer, 'sign', '--ks', key, '--ks-key-alias', 'androiddebugkey',
  '--out', apk, unsigned], { input: 'android\n' });
const signature = execFileSync('java', ['-jar', signer, 'verify', '--verbose', '--print-certs', apk], {encoding:'utf8'});
if (!signature.includes('Signer #1 certificate SHA-256 digest: ' + expectedSigner) ||
    !signature.includes('Verified using v2 scheme (APK Signature Scheme v2): true')) {
  throw new Error('APK is not signed with the pinned v4 trial certificate');
}
const listing = execFileSync('jar', ['tf', apk], { encoding: 'utf8' });
const chunk = listing.split(/\r?\n/).find(name => name.startsWith('assets/public/assets/') &&
  name.includes('nurnote-bundled-knowledge') && name.endsWith('.js'));
if (!chunk) throw new Error('Bundled knowledge module missing from APK');
const checkDir = fs.mkdtempSync(path.join(out, 'verify-'));
try {
  execFileSync('jar', ['xf', apk, chunk], { cwd: checkDir });
  const bytes = fs.readFileSync(path.join(checkDir, chunk));
  if (!bytes.includes(report.package_sha256) ||
      !bytes.equals(fs.readFileSync(path.join(out, 'private-web/assets', path.basename(chunk))))) {
    throw new Error('APK does not contain the validated trial module');
  }
} finally {
  fs.rmSync(checkDir, {recursive: true});
}
const sha256 = createHash('sha256').update(fs.readFileSync(apk)).digest('hex');
const name = 'NurNote-preview2-v' + process.env.RUN_NUM + '-trial.apk';
fs.copyFileSync(apk, path.join(out, name));
fs.writeFileSync(path.join(out, name + '.sha256'), sha256 + '  ' + name + '\n');
fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify({ ...report, name, versionCode: process.env.RUN_NUM, versionName: process.env.APP_VERSION, sha256, signature, permissions }, null, 2));
console.log(signature, sha256);
