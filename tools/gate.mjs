#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';
const npx = isWin ? 'npx.cmd' : 'npx';

const steps = [
  { name: 'typecheck', cmd: npx, args: ['tsc', '--noEmit'] },
  { name: 'unit+card-tests', cmd: npx, args: ['vitest', 'run'] },
  { name: 'validate-data', cmd: npx, args: ['tsx', 'tools/validate-data.ts'], optional: !existsSync('tools/validate-data.ts') },
  { name: 'audit-cards', cmd: npx, args: ['tsx', 'tools/audit-cards.ts'], optional: !existsSync('tools/audit-cards.ts') },
  { name: 'sim-invariants', cmd: npx, args: ['tsx', 'tools/sim.ts', '--games', '20', '--quiet'], optional: !existsSync('tools/sim.ts') },
  { name: 'check-look', cmd: 'node', args: ['tools/check-look.mjs'], optional: !existsSync('tools/check-look.mjs') },
  { name: 'check-art', cmd: 'node', args: ['tools/check-art.mjs'], optional: !existsSync('tools/check-art.mjs') },
  { name: 'build', cmd: npm, args: ['run', 'build'] },
];

let failed = false;
for (const step of steps) {
  if (step.optional) continue;
  const t0 = Date.now();
  const res = spawnSync(step.cmd, step.args, {
    stdio: 'pipe',
    encoding: 'utf8',
    shell: isWin,
  });
  const ms = Date.now() - t0;
  if (res.status !== 0) {
    console.error(`[FAIL] ${step.name} (${ms}ms)`);
    if (res.stdout) console.error(res.stdout.trim());
    if (res.stderr) console.error(res.stderr.trim());
    failed = true;
    break;
  } else {
    const summary = (res.stdout || '').trim().split('\n').filter(Boolean).slice(-1)[0] || 'ok';
    console.log(`[PASS] ${step.name} (${ms}ms) — ${summary}`);
  }
}

process.exit(failed ? 1 : 0);
