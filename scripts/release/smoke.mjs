// Smoke test before a release: builds the app once, then runs the parts side by side.
//   npm run smoke              server code + website + live service + iPhone app in the simulator
//   npm run smoke -- api web   only these parts (does not count as a release test)
// Result: .release/smoke.json (commit, time, every check). Screenshots: .release/shots/
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import { OUT, ROOT, git } from './lib.mjs'

const ALL = ['api', 'web', 'live', 'ios']
const parts = process.argv.slice(2).length ? process.argv.slice(2) : ALL
if (parts.some((p) => !ALL.includes(p))) throw new Error(`parts: ${ALL.join(', ')}`)
const t0 = Date.now()
const commit = git('rev-parse', 'HEAD')
const dirty = !!git('status', '--porcelain')
for (const p of ALL) fs.rmSync(`${OUT}/${p}.json`, { force: true })
fs.rmSync(`${OUT}/smoke.json`, { force: true })
fs.rmSync(`${OUT}/shots`, { recursive: true, force: true })
fs.mkdirSync(`${OUT}/shots`)

console.log('Building…')
execFileSync('npm', ['run', 'lint'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] })
execFileSync('npm', ['run', 'build', '--silent', '--', '--logLevel', 'error'], { cwd: ROOT, stdio: 'inherit' })

const run = (p) =>
  new Promise((res) => {
    const c = p === 'ios' ? spawn('bash', ['scripts/release/ios.sh'], { cwd: ROOT, stdio: 'inherit' }) : spawn('node', [`scripts/release/${p}.mjs`], { cwd: ROOT, stdio: 'inherit' })
    const kill = setTimeout(() => { console.log(`FAIL ${p}: stopped after 8 minutes`); c.kill() }, 480000)
    c.on('exit', (code) => { clearTimeout(kill); res([p, code === 0]) })
  })
const results = Object.fromEntries(await Promise.all(parts.map(run)))
const checks = parts.flatMap((p) => { try { return JSON.parse(fs.readFileSync(`${OUT}/${p}.json`)) } catch { return [{ part: p, state: 'FAIL', name: 'did not finish' }] } })
const failed = checks.filter((c) => c.state === 'FAIL')
const pass = !failed.length && Object.values(results).every(Boolean)
fs.writeFileSync(`${OUT}/smoke.json`, JSON.stringify({ commit, dirty, complete: ALL.every((p) => parts.includes(p)), pass, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), checks }, null, 1))
console.log(`\n${pass ? 'SMOKE TEST PASSED' : 'SMOKE TEST FAILED'}: ${checks.filter((c) => c.state === 'PASS').length} passed, ${failed.length} failed, ${Math.round((Date.now() - t0) / 1000)} s, commit ${commit.slice(0, 7)}${dirty ? ' + uncommitted changes' : ''}`)
for (const f of failed) console.log(`  ✗ ${f.part}: ${f.name}${f.detail ? ` → ${f.detail}` : ''}`)
process.exit(pass ? 0 : 1)
