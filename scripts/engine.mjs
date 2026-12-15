// Builds the native engine (Rust) and puts it where the desktop app and its installer look for it: engine/bin/<system>-<processor>/
import { execFileSync } from 'node:child_process';
import { copyFileSync, chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const root = join(import.meta.dirname, '..', 'engine'), win = process.platform === 'win32', name = win ? 'cd-engine.exe' : 'cd-engine';
const os = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
const targets = process.argv.includes('--all') && os === 'mac' ? [['aarch64-apple-darwin', 'arm64'], ['x86_64-apple-darwin', 'x64']] : [[null, process.arch]];
for (const [triple, arch] of targets) {
  execFileSync('cargo', ['build', '--release', '--locked', '--manifest-path', join(root, 'Cargo.toml'), ...(triple ? ['--target', triple] : [])], { stdio: 'inherit' });
  const dir = join(root, 'bin', `${os}-${arch}`), to = join(dir, name); mkdirSync(dir, { recursive: true });
  copyFileSync(join(process.env.CARGO_TARGET_DIR || join(root, 'target'), ...(triple ? [triple] : []), 'release', name), to); if (!win) chmodSync(to, 0o755); console.log('Engine ready:', to);
}
