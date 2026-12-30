import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, expect, vi } from 'vitest';
import { cloneRepo, cleanupTempDir } from '../src/git.ts';

it('clones with the SSH command and askpass environment set', async () => {
  const source = mkdtempSync(join(tmpdir(), 'git-env-'));
  let clone: string | undefined;
  try {
    execFileSync('git', ['init', '--quiet', '--bare', source]);
    vi.stubEnv('GIT_SSH_COMMAND', 'ssh -o BatchMode=yes');
    vi.stubEnv('GIT_ASKPASS', 'git-askpass');
    clone = await cloneRepo(source);
    expect(existsSync(join(clone, '.git', 'HEAD'))).toBe(true);
  } finally {
    vi.unstubAllEnvs();
    rmSync(source, { recursive: true, force: true });
    if (clone) await cleanupTempDir(clone);
  }
});
