import { execFileSync } from 'node:child_process';
import { readTrialPack } from './private-pack';

readTrialPack();
execFileSync(process.execPath, ['--import', 'tsx', '--test', 'src/utils/*.test.ts',
  'src/schemas/*.test.ts', 'server/security/*.test.ts'], {
  stdio: 'inherit', env: { ...process.env, NURNOTE_PRIVATE_TEST: '1' },
});
