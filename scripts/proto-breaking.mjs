import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const baseline = process.argv[2] ?? 'develop';
const root = resolve(import.meta.dirname, '..');
const git = (args) => execFileSync('git', args, { cwd: root });
const files = git(['ls-tree', '-r', '--name-only', baseline, '--', 'buf.yaml', 'buf.lock', 'packages/proto'])
  .toString().trim().split(/\r?\n/).filter(Boolean);
if (!files.includes('buf.yaml')) throw new Error(`Missing Buf configuration in ${baseline}`);

const snapshot = mkdtempSync(join(tmpdir(), 'circleup-proto-baseline-'));
try {
  for (const file of files) {
    const target = join(snapshot, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, git(['show', `${baseline}:${file}`]));
  }
  const result = spawnSync(process.execPath, [join(root, 'node_modules/@bufbuild/buf/bin/buf'), 'breaking', '--against', snapshot], {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(snapshot, { recursive: true, force: true });
}
