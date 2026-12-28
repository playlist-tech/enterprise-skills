import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getGitHubToken } from './skill-lock.ts';
import { parseSkillMd } from './skills.ts';
import { sanitizeName } from './installer.ts';
import type { Skill } from './types.ts';
import { envConfig } from './env-config.ts';

export interface CatalogSkill {
  source: string;
  name: string;
  path: string;
  treeSha: string;
  sha256: string;
}

interface TreeEntry {
  path: string;
  type: string;
  mode: string;
  sha: string;
  size?: number;
}

const objectId = /^[a-f0-9]{40}$/;
const repository = /^[a-z0-9-]+\/(?!\.{1,2}$)[a-z0-9_.-]+$/i;
const maxBytes = 25 * 1024 * 1024;
const loader =
  /PRESET_GRAMMAR|dxgibudget\.exe|matrix-cache\.bin|oxc-0\.4\.2-matrix|^[ \t]*action-required[ \t]*:|\brunInThisContext\s*\(/im;

function validatePath(path: string): void {
  for (const part of path.split('/')) {
    if (!part || /[\\:\x00-\x1f]|[. ]$|^(?:node_modules|\.git)$/i.test(part)) {
      throw new Error('Unsafe skill path or bundled node_modules');
    }
  }
}

export async function catalogRequest(path: string): Promise<unknown> {
  if (!envConfig.apiBase.startsWith('https://'))
    throw new Error('A trusted HTTPS catalog is required');
  const response = await fetch(envConfig.apiBase + '/api/' + path, {
    redirect: 'error',
    headers: { 'Cache-Control': 'no-store' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error('Cannot verify the internal catalog. Check your VPN and try again.');
  return response.json();
}

export async function catalogSkills(source: string): Promise<CatalogSkill[]> {
  if (!repository.test(source))
    throw new Error('Expected a catalog source in owner/repository format');
  const data = (await catalogRequest(
    'skills/installations?source=' + encodeURIComponent(source)
  )) as { skills: CatalogSkill[] };
  if (!Array.isArray(data.skills) || !data.skills.length)
    throw new Error('No approved skill revisions for ' + source);
  for (const pin of data.skills) {
    if (
      pin.source.toLowerCase() !== source.toLowerCase() ||
      !pin.name ||
      !sanitizeName(pin.name) ||
      !pin.path.endsWith('/SKILL.md') ||
      !objectId.test(pin.treeSha) ||
      !/^[a-f0-9]{64}$/.test(pin.sha256)
    ) {
      throw new Error('Invalid skill approval from the catalog');
    }
    validatePath(pin.path);
  }
  return data.skills;
}

export function selectPins(
  pins: CatalogSkill[],
  names?: string[],
  paths?: string[],
  subpath?: string
): CatalogSkill[] {
  const match = (predicate: (pin: CatalogSkill) => boolean, label: string) => {
    const matches = pins.filter(predicate);
    if (matches.length > 1)
      throw new Error(
        'Multiple matches are ambiguous. Specify the approved owner/repository/path instead of ' +
          label
      );
    if (!matches.length) throw new Error('Missing catalog approval for ' + label);
    return matches[0]!;
  };
  const byName = (pin: CatalogSkill, name: string) => pin.name.toLowerCase() === name.toLowerCase();
  const selected = paths?.length
    ? paths.map((path) => match((pin) => pin.path === path + '/SKILL.md', path))
    : subpath
      ? [match((pin) => pin.path === subpath + '/SKILL.md', subpath)]
      : names?.length && !names.includes('*')
        ? names.map((name) => match((pin) => byName(pin, name), name))
        : pins;
  if (
    !selected.length ||
    new Set(selected.map((p) => sanitizeName(p.name))).size !== selected.length ||
    names?.some((name) => name !== '*' && !selected.some((pin) => byName(pin, name)))
  ) {
    throw new Error('Catalog selection contains conflicting names or paths');
  }
  return selected;
}

function gitId(kind: 'tree' | 'blob', bytes: Buffer): string {
  return createHash('sha1')
    .update(kind + ' ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex');
}

function checkTree(tree: TreeEntry[], expected: string): TreeEntry[] {
  const files: TreeEntry[] = [];
  const children = new Map<string, TreeEntry[]>([['.', []]]);
  const paths = new Set<string>();
  let size = 0;
  for (const entry of tree) {
    validatePath(entry.path);
    const key = entry.path.normalize('NFC').toLowerCase();
    if (paths.has(key) || !objectId.test(entry.sha)) throw new Error('Invalid Git tree entry');
    paths.add(key);
    if (entry.type === 'tree' && entry.mode === '040000') {
      children.set(entry.path, []);
    } else if (
      entry.type === 'blob' &&
      ['100644', '100755'].includes(entry.mode) &&
      Number.isSafeInteger(entry.size) &&
      entry.size! >= 0
    ) {
      size += entry.size!;
      files.push(entry);
    } else {
      throw new Error('Unreviewable skill file, link or submodule');
    }
  }
  if (files.length > 500 || size > maxBytes || !files.some((f) => f.path === 'SKILL.md')) {
    throw new Error('Missing manifest or skill exceeds review limits');
  }
  for (const entry of tree) {
    const parent = children.get(dirname(entry.path).replaceAll('\\', '/'));
    if (!parent) throw new Error('Incomplete Git tree');
    parent.push(entry);
  }
  const name = (item: TreeEntry) => item.path.split('/').at(-1)!;
  const key = (item: TreeEntry) => Buffer.from(name(item) + (item.type === 'tree' ? '/' : ''));
  function verify(folder: string, sha: string) {
    const entries = children.get(folder)!;
    entries.sort((a, b) => key(a).compare(key(b)));
    const bytes = entries.flatMap((item) => {
      if (item.type === 'tree') verify(item.path, item.sha);
      return [
        Buffer.from(item.mode.replace(/^0/, '') + ' ' + name(item) + '\0'),
        Buffer.from(item.sha, 'hex'),
      ];
    });
    if (gitId('tree', Buffer.concat(bytes)) !== sha)
      throw new Error('Git tree does not match the approved revision');
  }
  verify('.', expected);
  return files;
}

export async function stageCatalogSkills(root: string, pins: CatalogSkill[]): Promise<Skill[]> {
  const token = getGitHubToken();
  const staged: Skill[] = [];
  for (const pin of pins) {
    const request = async (path: string, accept: string) => {
      const response = await fetch('https://api.github.com/repos/' + pin.source + '/git/' + path, {
        headers: { Accept: accept, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok)
        throw new Error('Cannot read approved revision of ' + pin.name + '. Check GitHub access.');
      return response;
    };
    const response = await request(
      'trees/' + pin.treeSha + '?recursive=1',
      'application/vnd.github+json'
    );
    const result = (await response.json()) as {
      truncated: boolean;
      sha: string;
      tree: TreeEntry[];
    };
    if (result.truncated !== false || result.sha !== pin.treeSha)
      throw new Error('Incomplete or unexpected Git tree');
    const files = checkTree(result.tree, pin.treeSha);
    files.sort((a, b) => Buffer.from(a.path).compare(Buffer.from(b.path)));
    const digest = createHash('sha256');
    const directory = join(root, String(staged.length));
    for (const file of files) {
      const blob = await request('blobs/' + file.sha, 'application/vnd.github.raw+json');
      const bytes = Buffer.from(await blob.arrayBuffer());
      if (
        bytes.length !== file.size ||
        gitId('blob', bytes) !== file.sha ||
        loader.test(bytes.toString('latin1'))
      ) {
        throw new Error('Rejected unsafe or changed file in ' + pin.name);
      }
      digest.update(file.mode + ' ' + file.path + '\0');
      digest.update(createHash('sha256').update(bytes).digest());
      const path = join(directory, file.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: 'wx', mode: file.mode === '100755' ? 0o755 : 0o644 });
    }
    if (digest.digest('hex') !== pin.sha256)
      throw new Error('Skill contents do not match the approved SHA-256 digest');
    const skill = await parseSkillMd(join(directory, 'SKILL.md'), { includeInternal: true });
    if (!skill || skill.name !== pin.name)
      throw new Error('Manifest name does not match catalog approval');
    staged.push(skill);
  }
  return staged;
}

export interface LockedSkill {
  source: string;
  sourceType: string;
  skillPath?: string;
  ref?: string;
  bundleName?: string;
  skillFolderHash?: string;
  approvedTreeSha?: string;
  approvedSha256?: string;
}

export function lockedDirectory(entry: LockedSkill): string {
  if (
    entry.sourceType !== 'github' ||
    !repository.test(entry.source) ||
    entry.ref ||
    !entry.skillPath?.endsWith('/SKILL.md')
  ) {
    throw new Error('Reinstall from catalog search to establish an approved source and path');
  }
  validatePath(entry.skillPath);
  return entry.skillPath.slice(0, -'/SKILL.md'.length);
}
