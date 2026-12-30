import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { discoverySkill } from '../src/add.ts';
import { selectPins } from '../src/catalog.ts';

const source = 'org/repo';
const name = 'example';
const path = 'skills/example/SKILL.md';
const manifest = '---\nname: example\ndescription: A test skill\n---\n';
const base = 'https://catalog.example/api/';
const git = 'https://api.github.com/repos/org/repo/git/';
const approvals = base + 'skills/installations?source=org%2Frepo';
const riskSource = 'openclaw/repo';
const riskApprovals = base + 'skills/installations?source=openclaw%2Frepo';
const riskGit = 'https://api.github.com/repos/openclaw/repo/git/';
const cli = join(import.meta.dirname, '..', 'src', 'cli.ts');

function id(kind: string, data: Buffer) {
  return createHash('sha1').update(`${kind} ${data.length}\0`).update(data).digest('hex');
}

function snapshot(helper = 'reviewed helper') {
  const blob = (path: string, value: string) => ({
    path,
    type: 'blob',
    mode: '100644',
    size: Buffer.byteLength(value),
    sha: id('blob', Buffer.from(value)),
  });
  const skill = blob('SKILL.md', manifest);
  const script = blob('scripts/check.js', helper);
  const scripts = {
    path: 'scripts',
    type: 'tree',
    mode: '040000',
    sha: id(
      'tree',
      Buffer.concat([Buffer.from('100644 check.js\0'), Buffer.from(script.sha, 'hex')])
    ),
  };
  const treeSha = id(
    'tree',
    Buffer.concat([
      Buffer.from('100644 SKILL.md\0'),
      Buffer.from(skill.sha, 'hex'),
      Buffer.from('40000 scripts\0'),
      Buffer.from(scripts.sha, 'hex'),
    ])
  );
  const tree = { truncated: false, sha: treeSha, tree: [skill, scripts, script] };
  const sha256 = createHash('sha256')
    .update('100644 SKILL.md\0')
    .update(createHash('sha256').update(manifest).digest())
    .update('100644 scripts/check.js\0')
    .update(createHash('sha256').update(helper).digest())
    .digest('hex');
  const pin = { source, path, name, treeSha, sha256 };
  const responses: Record<string, unknown> = {
    [approvals]: { skills: [pin] },
    [base + 'bundles/tools']: { source, name: 'tools', skills: ['skills/example'] },
    [git + 'trees/' + treeSha + '?recursive=1']: tree,
    [git + 'blobs/' + skill.sha]: manifest,
    [git + 'blobs/' + script.sha]: helper,
  };
  return { tree, pin, responses, script };
}

let root: string;
let project: string;
let installed: string;
let lock: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'catalog-test-'));
  project = join(root, 'project');
  mkdirSync(project);
  installed = join(project, '.agents/skills/example');
  lock = join(project, 'skills-lock.json');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function run(args: string[], responses: Record<string, unknown>) {
  const preload = join(root, 'offline.mjs');
  writeFileSync(
    preload,
    `
    import {appendFileSync} from 'node:fs';
    const responses = ${JSON.stringify(responses)};
    globalThis.fetch = async url => {
      appendFileSync('requests.txt',String(url)+'\\n');
      if (!(url in responses)) return new Response(null,{status:404});
      const data=responses[url];
      return typeof data === 'string' ? new Response(data) : Response.json(data);
    };
  `
  );
  const result = spawnSync(
    process.execPath,
    ['--import', pathToFileURL(preload).href, cli, ...args],
    {
      cwd: project,
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        HOME: root,
        USERPROFILE: root,
        XDG_STATE_HOME: root,
        DISABLE_TELEMETRY: '1',
        GITHUB_TOKEN: 'offline',
        SKILLS_REQUIRE_CATALOG: '1',
        SKILLS_API_URL: 'https://catalog.example',
      },
    }
  );
  expect(result.error).toBeUndefined();
  const history = join(project, 'requests.txt');
  const requests = existsSync(history) ? readFileSync(history, 'utf8').trim().split('\n') : [];
  expect(
    requests.every((url) => url.startsWith(base) || url.startsWith(git) || url.startsWith(riskGit))
  ).toBe(true);
  return { status: result.status, output: result.stdout + result.stderr, requests };
}

const add = ['add', 'org/repo@example', '-y', '-a', 'codex'];
describe('catalog installs', () => {
  it('installs the approved tree, records its path and rechecks on update', () => {
    const first = snapshot();
    const added = run(add, first.responses);
    expect(added.status, added.output).toBe(0);
    expect(JSON.parse(readFileSync(lock, 'utf8')).skills.example).toMatchObject({
      skillPath: path,
      approvedTreeSha: first.pin.treeSha,
      approvedSha256: first.pin.sha256,
    });
    expect(readFileSync(join(installed, 'scripts/check.js'), 'utf8')).toBe('reviewed helper');
    const next = snapshot('new approved helper');
    const updated = run(['update', '--project', '-y'], next.responses);
    expect(updated.status, updated.output).toBe(0);
    expect(readFileSync(join(installed, 'scripts/check.js'), 'utf8')).toBe('new approved helper');
    const denied = run(['update', '--project', '-y'], { [approvals]: { skills: [] } });
    expect(denied.status).toBe(1);
    expect(readFileSync(join(installed, 'scripts/check.js'), 'utf8')).toBe('new approved helper');
  });
  it('restores a legacy lock only when its name and directory match an approval', () => {
    const legacy = { source, sourceType: 'github', skillPath: path, computedHash: 'local' };
    const restore = (entry: typeof legacy) => {
      writeFileSync(lock, JSON.stringify({ version: 1, skills: { example: entry } }));
      return run(['experimental_install'], snapshot().responses);
    };
    expect(restore({ ...legacy, skillPath: 'other/example/SKILL.md' }).status).toBe(1);
    expect(existsSync(installed)).toBe(false);
    const result = restore(legacy);
    expect(result.status, result.output).toBe(0);
    expect(JSON.parse(readFileSync(lock, 'utf8')).skills.example.approvedTreeSha).toBe(
      snapshot().pin.treeSha
    );
  });
  it.each(['use', 'experimental_sync'])('disables %s without fetching a source', (command) => {
    const result = run([command, 'org/repo@example'], {});
    expect(result.status, result.output).toBe(1);
    expect(result.requests).toEqual([]);
  });
  it.each([
    ['update', '--project'],
    ['experimental_install', '-y'],
  ])('continues %s after a failed download', (command, flag) => {
    const { pin, responses } = snapshot();
    const missing = {
      ...pin,
      name: 'missing',
      path: 'skills/missing/SKILL.md',
      treeSha: '1'.repeat(40),
    };
    responses[approvals] = { skills: [missing, pin] };
    const entry = { source, sourceType: 'github', computedHash: 'legacy' };
    writeFileSync(
      lock,
      JSON.stringify({
        version: 1,
        skills: {
          missing: { ...entry, skillPath: missing.path },
          example: { ...entry, skillPath: path },
        },
      })
    );
    const result = run([command, flag], responses);
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain('Cannot read approved revision');
    expect(existsSync(join(project, '.agents/skills/missing'))).toBe(false);
    expect(readFileSync(join(installed, 'scripts/check.js'), 'utf8')).toBe('reviewed helper');
    if (command === 'update') expect(result.output).toContain('Updated 1 skill(s), 1 failed');
  });
  it.each([
    ['update', '--project'],
    ['experimental_install', '-y'],
  ])('requires explicit OpenClaw consent and an approval on each %s', (command, scope) => {
    const { pin, responses } = snapshot();
    const riskPin = { ...pin, source: riskSource };
    const args = [command, scope, '--yes'];
    const accepted = [...args, '--dangerously-accept-openclaw-risks'];
    const locked = {
      source: riskSource,
      sourceType: 'github',
      skillPath: path,
      computedHash: 'legacy',
      dangerouslyAcceptOpenclawRisks: true,
    };
    writeFileSync(lock, JSON.stringify({ version: 1, skills: { example: locked } }));
    const fixtures = Object.fromEntries(
      Object.entries(responses)
        .filter(([url]) => url.startsWith(git))
        .map(([url, value]) => [url.replace(git, riskGit), value])
    );
    fixtures[riskApprovals] = { skills: [riskPin] };
    const denied = run(args, fixtures);
    expect(denied.status, denied.output).toBe(1);
    expect(denied.output).toContain('--dangerously-accept-openclaw-risks');
    expect(denied.requests.some((url) => url.startsWith(riskGit))).toBe(false);
    const revoked = run(accepted, { [riskApprovals]: { skills: [] } });
    expect(revoked.status, revoked.output).toBe(1);
    expect(existsSync(installed)).toBe(false);
    const result = run(accepted, fixtures);
    expect(result.status, result.output).toBe(0);
    expect(readFileSync(join(installed, 'scripts/check.js'), 'utf8')).toBe('reviewed helper');
    const saved = JSON.parse(readFileSync(lock, 'utf8')).skills.example;
    expect(saved.approvedSha256).toBe(pin.sha256);
    expect(saved).not.toHaveProperty('dangerouslyAcceptOpenclawRisks');
  });
  it('checks global locks against the catalog before updating', () => {
    const added = run([...add, '-g'], snapshot().responses);
    expect(added.status, added.output).toBe(0);
    const result = run(['update', '-g', '-y'], { [approvals]: { skills: [] } });
    expect(result.status, result.output).toBe(1);
  });
  it('uses the catalog manifest for bundles and refuses any unapproved member', () => {
    const args = ['bundle', 'install', 'org/repo@tools', '-y', '-a', 'codex'];
    const { responses } = snapshot();
    const blocked = run(args, {
      ...responses,
      [base + 'bundles/tools']: {
        name: 'tools',
        source,
        skills: ['skills/example', 'skills/extra'],
      },
    });
    expect(blocked.status).toBe(1);
    expect(existsSync(installed)).toBe(false);
    const allowed = run(args, responses);
    expect(allowed.status, allowed.output).toBe(0);
    expect(JSON.parse(readFileSync(lock, 'utf8')).skills.example.bundleName).toBe('tools');
  });
  it.each(['./local', 'https://example.org', 'org/repo#main', 'org/other@example'])(
    'blocks unapproved %s',
    (value) => {
      const result = run(['add', value, '-y', '-a', 'codex'], {});
      expect(result.status, result.output).toBe(1);
      expect(existsSync(lock)).toBe(false);
      expect(result.requests.every((url) => url.startsWith(base))).toBe(true);
    }
  );
  it.each([
    'truncated',
    'dependency',
    'link',
    'changed helper',
    'wrong tree',
    'wrong digest',
    'missing digest',
    'loader',
    'parent path',
  ])('rejects %s before touching the agent folder', (reason) => {
    const { pin, tree, script, responses } = snapshot(
      reason === 'loader' ? 'PRESET_GRAMMAR' : 'normal'
    );
    if (reason === 'truncated') tree.truncated = true;
    if (reason === 'wrong digest') pin.sha256 = '1'.repeat(64);
    if (reason === 'missing digest') pin.sha256 = '';
    if (reason === 'dependency') script.path = 'scripts/NODE_MODULES/check.js';
    if (reason === 'parent path') script.path = '../check.js';
    if (reason === 'link') script.mode = '120000';
    if (reason === 'wrong tree') script.path = 'scripts/other.js';
    if (reason === 'changed helper') responses[git + 'blobs/' + script.sha] = 'edited';
    const result = run(add, responses);
    expect(result.status, result.output).toBe(1);
    expect(existsSync(installed)).toBe(false);
    expect(existsSync(lock)).toBe(false);
  });
  it('rejects dependency restores without loading packages', () => {
    writeFileSync(
      lock,
      JSON.stringify({
        version: 1,
        skills: { example: { source: 'pkg', sourceType: 'node_modules' } },
      })
    );
    expect(run(['experimental_install'], {}).status).toBe(1);
  });
  it('lists and narrows a repository using the catalog before downloading files', () => {
    const { pin } = snapshot();
    const responses = {
      [approvals]: { skills: [pin, { ...pin, name: 'extra', path: 'skills/extra/SKILL.md' }] },
    };
    const listing = run(['add', source, '--list'], responses);
    expect(listing.status, listing.output).toBe(0);
    expect(listing.output).toContain('org/repo/skills/extra');
    expect(listing.requests).toEqual([approvals]);
    const unattended = run(['add', source, '-y'], responses);
    expect(unattended.status, unattended.output).toBe(1);
    expect(unattended.requests.every((url) => url === approvals)).toBe(true);
    expect(existsSync(installed)).toBe(false);
  });
  it.each(['project', 'global'])(
    'reports when the %s approval record cannot be written',
    (scope) => {
      const global = scope === 'global';
      mkdirSync(global ? join(root, 'skills', '.skill-lock.json') : lock, { recursive: true });
      const result = run(global ? [...add, '-g'] : add, snapshot().responses);
      expect(result.status, result.output).toBe(1);
      expect(result.output).toContain('could not save approval records');
    }
  );
  it('installs by approved directory when names are ambiguous', () => {
    const { pin, responses } = snapshot();
    responses[approvals] = { skills: [pin, { ...pin, path: 'extra/example/SKILL.md' }] };
    expect(run(add, responses).status).toBe(1);
    const result = run(['add', 'org/repo/skills/example', '-y', '-a', 'codex'], responses);
    expect(result.status, result.output).toBe(0);
    expect(JSON.parse(readFileSync(lock, 'utf8')).skills.example.skillPath).toBe(path);
  });
  it('requires an exact path for duplicate names and never suggests a public fallback', () => {
    const { pin } = snapshot();
    const other = { ...pin, path: 'other/example/SKILL.md' };
    expect(() => selectPins([pin, other], [name])).toThrow(/ambiguous/);
    expect(selectPins([pin, other], [name], ['skills/example'])).toEqual([pin]);
    expect(discoverySkill(true, 'org/tools@internal-search')).toEqual({
      source: 'org/tools',
      name: 'internal-search',
    });
    expect(discoverySkill(true, '')).toBeNull();
  });
});
