/**
 * Makes the branch of an object with git's low commands: the checkout of the maintainer is not touched, no file is
 * written to disk, and no filter, attribute or hook sees the files of a stranger.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface RunOptions {
  cwd: string;
  input?: Uint8Array | string;
  env?: Readonly<Record<string, string>>;
}
/** Starts git or gh with a list of arguments, never a shell. Returns what it prints; throws when it fails. */
export type Runner = (program: 'git' | 'gh', args: readonly string[], options: RunOptions) => Promise<Buffer>;

export const MAIN = 'origin/main';
const ZERO = '0'.repeat(40);
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false', '-c', 'core.protectHFS=true', '-c', 'core.protectNTFS=true'];
/** Names that a tool or a coding agent obeys, also deep in a folder. Hidden names hold those of git. */
const OBEYED = /^(\..*|git~\d+|agents\.md|claude(\.local)?\.md|gemini\.md)$/i;

export class Repository {
  readonly #run: Runner;
  readonly root: string;
  constructor(run: Runner, root: string) {
    this.#run = run;
    this.root = root;
  }

  async #git(args: readonly string[], options: Omit<RunOptions, 'cwd'> = {}): Promise<Buffer> {
    return this.#run('git', [...SAFE, ...args], { cwd: this.root, ...options });
  }
  async #line(args: readonly string[], options: Omit<RunOptions, 'cwd'> = {}): Promise<string> {
    return (await this.#git(args, options)).toString().trim();
  }

  async fetchMain(): Promise<string> {
    await this.#git(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', 'origin', `+refs/heads/main:refs/remotes/${MAIN}`]);
    return this.#line(['rev-parse', '--verify', `refs/remotes/${MAIN}^{commit}`]);
  }

  /** The files under a folder of a commit, with their mode. */
  async files(commit: string, folder: string): Promise<Map<string, string>> {
    const listed = (await this.#git(['ls-tree', '-r', '-z', '--full-tree', commit, '--', folder])).toString().split('\0').filter(Boolean);
    return new Map(listed.map((entry) => [entry.slice(entry.indexOf('\t') + 1), entry.slice(0, entry.indexOf(' '))]));
  }

  read(commit: string, file: string): Promise<Buffer> {
    return this.#git(['cat-file', 'blob', `${commit}:${file}`]);
  }

  /** The tree of `base` with exactly these files in objects/<id>/, all plain files. */
  async tree(base: string, id: string, files: ReadonlyMap<string, Uint8Array>): Promise<string> {
    const home = objectFolder(id);
    const lines: string[] = [];
    for (const old of (await this.files(base, home)).keys()) lines.push(`0 ${ZERO}\t${old}`);
    for (const [name, bytes] of files) {
      const target = safeTarget(home, name);
      const blob = await this.#line(['hash-object', '-w', '--no-filters', '--stdin'], { input: bytes });
      lines.push(`100644 ${blob}\t${target}`);
    }
    const folder = await mkdtemp(path.join(tmpdir(), 'workshop-index-'));
    try {
      const env = { GIT_INDEX_FILE: path.join(folder, 'index') };
      await this.#git(['read-tree', base], { env });
      await this.#git(['update-index', '-z', '--index-info'], { env, input: lines.map((line) => `${line}\0`).join('') });
      return await this.#line(['write-tree'], { env });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  /** A commit on `base`; its bytes are read back and compared. */
  async commit(base: string, tree: string, message: string, id: string, files: ReadonlyMap<string, Uint8Array>): Promise<string> {
    const commit = await this.#line(['commit-tree', tree, '-p', base, '-F', '-'], { input: message });
    await this.verify(commit, id, files);
    return commit;
  }

  /** Throws unless objects/<id>/ of the commit is exactly these files, byte for byte. */
  async verify(commit: string, id: string, files: ReadonlyMap<string, Uint8Array>): Promise<void> {
    const home = objectFolder(id);
    const found = await this.files(commit, home);
    const wrong = () => new Error('the files in the commit are not the checked files');
    if (found.size !== files.size) throw wrong();
    for (const [name, bytes] of files) {
      const target = safeTarget(home, name);
      if (found.get(target) !== '100644' || !(await this.read(commit, target)).equals(bytes)) throw wrong();
    }
  }

  async branchCommit(branch: string): Promise<string | undefined> {
    return (await this.#line(['for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`])) || undefined;
  }
  async message(commit: string): Promise<string> {
    const raw = (await this.#git(['cat-file', 'commit', commit])).toString();
    return raw.slice(raw.indexOf('\n\n') + 2);
  }
  /** The paths that the commit changes compared with its parent. */
  async changes(commit: string): Promise<string[]> {
    return (await this.#git(['diff-tree', '-r', '-z', '--no-commit-id', '--name-only', commit])).toString().split('\0').filter(Boolean);
  }
  /** Whether the branch is one commit on top of `main`, so that a push sends nothing else. */
  async onTopOf(commit: string, main: string): Promise<boolean> {
    return this.#git(['merge-base', '--is-ancestor', `${commit}^`, main]).then(() => true, () => false);
  }
  /** Only when there is no such branch. */
  async createBranch(branch: string, commit: string): Promise<void> {
    await this.#git(['update-ref', `refs/heads/${branch}`, commit, ZERO]);
  }
  async remoteCommit(branch: string): Promise<string | undefined> {
    return (await this.#line(['ls-remote', 'origin', `refs/heads/${branch}`])).split(/\s/)[0] || undefined;
  }
  /** Never forced: git refuses to replace other work. */
  async push(commit: string, branch: string): Promise<void> {
    await this.#git(['push', '--quiet', '--no-recurse-submodules', 'origin', `${commit}:refs/heads/${branch}`]);
  }
}

export const objectFolder = (id: string): string => `objects/${id}`;

/** The path of a file of the object; throws when it leaves the folder or has a name that something obeys. */
export function safeTarget(home: string, name: string): string {
  const target = path.posix.join(home, name);
  if (!target.startsWith(`${home}/`) || target !== `${home}/${name}` || name.includes('\\') || name.includes('\0')) throw new Error('a file of the zip leaves the folder of the object');
  const bad = name.split('/').find((part) => OBEYED.test(part));
  if (bad !== undefined) throw new Error(`a file or folder with the name "${bad}" is not taken: it is hidden, or git or a coding agent obeys it. Remove it from the zip.`);
  return target;
}
