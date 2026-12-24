/* What is installed and shipped: updates reach an existing install, the same version everywhere, folder names, pinned pieces,
 * protected copies. No network, no real npm (a stand-in records what the launcher asks for). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRoots } from '../src/config.js';
import { unlistedProxy } from '../src/http/util.js';

const mcpDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), repo = path.resolve(mcpDir, '..');
const read = (...p: string[]) => fs.readFileSync(path.join(repo, ...p), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-pack-test-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('the five manifests and the lock file carry the same version', () => {
  const v = JSON.parse(read('mcp', 'package.json')).version;
  const lock = JSON.parse(read('mcp', 'package-lock.json'));
  assert.match(v, /^\d+\.\d+\.\d+$/);
  for (const f of [['.claude-plugin', 'plugin.json'], ['mcp', 'mcpb', 'manifest.json'], ['mcp', 'gemini-extension.json']]) assert.equal(JSON.parse(read(...f)).version, v, f.join('/'));
  assert.equal(JSON.parse(read('.claude-plugin', 'marketplace.json')).plugins[0].version, v, 'marketplace.json');
  assert.deepEqual([lock.version, lock.packages[''].version], [v, v]);
});

test('the launcher installs and builds again when the sources changed, and only then', { skip: process.platform === 'win32' && 'needs a shell script' }, () => {
  const dir = path.join(tmp, 'mcp'), bin = path.join(tmp, 'bin'), calls = path.join(tmp, 'calls');
  for (const d of ['bin', 'src/sub']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.mkdirSync(bin);
  fs.copyFileSync(path.join(mcpDir, 'bin', 'launch.mjs'), path.join(dir, 'bin', 'launch.mjs'));
  const w = (f: string, s: string) => fs.writeFileSync(path.join(dir, f), s);
  w('package.json', '{"type":"module"}'); w('package-lock.json', '1'); w('tsconfig.json', '{}'); w('src/sub/a.ts', 'one');
  fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh
echo "$*" >> "${calls}"
if [ -e offline ]; then rm -rf node_modules; exit 1; fi
if [ "$1" = ci ]; then mkdir -p node_modules/@modelcontextprotocol/server; echo {} > node_modules/@modelcontextprotocol/server/package.json; fi
if [ "$1" = run ]; then mkdir -p dist; echo 'console.log("RUNS " + process.env.VFX_SYNTECH_ROOTS)' > dist/index.js; fi
`, { mode: 0o755 });
  const start = (...args: string[]) => {
    fs.rmSync(calls, { force: true });
    const r = spawnSync(process.execPath, [path.join(dir, 'bin', 'launch.mjs'), ...args], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(r.status, 0, r.stderr);
    return { asked: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').map((l) => l.split(' ')[0]) : [], out: r.stdout };
  };
  assert.deepEqual(start().asked, ['ci', 'run']);
  assert.deepEqual(start().asked, []);
  w('src/sub/a.ts', 'two'); w('dist/old.js', '');
  assert.deepEqual(start().asked, ['run'], 'new code: built again');
  assert.ok(!fs.existsSync(path.join(dir, 'dist', 'old.js')));
  w('package-lock.json', '2');
  assert.deepEqual(start().asked, ['ci'], 'new dependencies: installed again');
  assert.deepEqual(start().asked, []);
  w('package-lock.json', '3'); w('src/sub/a.ts', 'three'); w('offline', '');
  assert.match(start().out, /^RUNS/, 'an update that cannot be installed leaves the old version working');
  fs.rmSync(path.join(dir, 'offline'));
  assert.deepEqual(start().asked, ['ci', 'run'], 'and is tried again');
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('.old')), []);
  fs.rmSync(path.join(dir, 'src'), { recursive: true }); fs.rmSync(path.join(dir, 'dist', '.made-from.json'));
  assert.deepEqual(start().asked, [], 'a packaged copy has nothing to rebuild');
  /* the folders picked in Claude Desktop arrive whole */
  const { out } = start('--roots', '/x/Documents, clips', '/y');
  assert.deepEqual(parseRoots(out.trim().replace(/^RUNS /, '')), ['/x/Documents, clips', '/y'].map((p) => path.resolve(p)));
});

test('VFX_SYNTECH_ROOTS: a name cut at its comma stops the start instead of opening another folder', () => {
  assert.deepEqual(parseRoots('/a, ~/b;/c\n/d'), ['/a', path.join(os.homedir(), 'b'), '/c', '/d'].map((p) => path.resolve(p)));
  assert.deepEqual(parseRoots('["/a, b", "~/c"]'), [path.resolve('/a, b'), path.join(os.homedir(), 'c')]);
  assert.deepEqual([parseRoots(''), parseRoots(undefined), parseRoots('[]')], [[], [], []]);
  assert.throws(() => parseRoots('/home/me/Documents, clips'), /"clips" is not a full path.*holds a comma/);
  assert.throws(() => parseRoots('["/a", 3]'), /not a JSON list/);
  assert.throws(() => parseRoots('[/a'), /not a JSON list/);
});

test('a proxy that nobody listed is noticed; the deploy guides list it wherever they trust one', () => {
  const req = (peer: string, xff?: string) => ({ socket: { remoteAddress: peer }, headers: xff ? { 'x-forwarded-for': xff } : {} }) as unknown as http.IncomingMessage;
  assert.equal(unlistedProxy(req('172.17.0.1', '9.9.9.9'), true, new Set()), '172.17.0.1');
  assert.equal(unlistedProxy(req('172.17.0.1', '9.9.9.9'), true, new Set(['172.17.0.1'])), null);
  assert.equal(unlistedProxy(req('127.0.0.1', '9.9.9.9'), true), null);
  assert.equal(unlistedProxy(req('9.9.9.9'), true), null);
  assert.equal(unlistedProxy(req('9.9.9.9', '1.1.1.1'), false), null);
  for (const f of ['Dockerfile', 'README.md', 'docs/clients.md', 'docs/oracle.md', 'deploy/oracle/docker-compose.yml']) {
    const text = read('mcp', f), n = (re: RegExp) => (text.match(re) ?? []).length;
    assert.ok(n(/TRUSTED_PROXIES/g) >= n(/TRUST_PROXY\W+1\b/g), `${f}: TRUST_PROXY=1 without TRUSTED_PROXIES`);
    assert.ok(!/OWNER_PASSPHRASE=['"<]/.test(text), `${f}: the passphrase on a command line stays in the shell history`);
  }
});

test('nothing that is downloaded floats: images, actions, the packer', () => {
  for (const l of read('mcp', 'Dockerfile').split('\n').filter((x) => x.startsWith('FROM '))) assert.match(l, /:v[\d.]+-\w+@sha256:[0-9a-f]{64} AS/);
  const pw = JSON.parse(read('mcp', 'package.json')).dependencies['playwright-core'];
  assert.equal(read('mcp', 'Dockerfile').split(`playwright:v${pw}-`).length - 1, 2, 'the image follows playwright-core');
  const compose = read('mcp', 'deploy', 'oracle', 'docker-compose.yml');
  assert.match(compose, /image: caddy:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}/);
  for (const k of [/cap_drop: \[ALL\]/g, /no-new-privileges:true/g, /mem_limit:/g, /pids_limit:/g]) assert.equal((compose.match(k) ?? []).length, 2, String(k));
  const uses = read('.github', 'workflows', 'mcp.yml').match(/uses: .*/g) ?? [];
  assert.ok(uses.length >= 2 && uses.every((u) => /@[0-9a-f]{40} # v\d/.test(u)), uses.join());
  assert.match(read('mcp', 'scripts', 'pack.mjs'), /'@anthropic-ai\/mcpb@\d+\.\d+\.\d+'/);
});

test('packages carry protected copies and the licences; without the protector nothing is packed', async () => {
  const dir = path.join(tmp, 'copy', 'mcp', 'scripts'), out = path.join(tmp, 'out');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(out);
  fs.copyFileSync(path.join(mcpDir, 'scripts', 'protect.mjs'), path.join(dir, 'protect.mjs'));
  const r = spawnSync(process.execPath, [path.join(dir, 'protect.mjs'), out], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /missing.*Nothing was packed/);
  const { protectCopies } = await import('../scripts/protect.mjs' as string) as { protectCopies: (d: string[]) => Promise<void> };
  fs.copyFileSync(path.join(mcpDir, 'bin', 'launch.mjs'), path.join(out, 'launch.mjs'));
  fs.writeFileSync(path.join(out, 'a.js'), '#!/usr/bin/env node\n/* how it is made */\nexport const answer = (first, second) => first + second; // why\n');
  await protectCopies([out]);
  const a = fs.readFileSync(path.join(out, 'a.js'), 'utf8');
  assert.match(a, /^\/\*! VFX SYNTECH\. Copyright/);
  assert.ok(!/how it is made|why|first/.test(a) && a.includes('answer'));
  assert.equal(spawnSync(process.execPath, ['--check', path.join(out, 'launch.mjs')]).status, 0);
  const pack = read('mcp', 'scripts', 'pack.mjs'), docker = read('mcp', 'Dockerfile');
  for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.txt']) assert.ok(pack.includes(f) && docker.includes(f), f);
});
