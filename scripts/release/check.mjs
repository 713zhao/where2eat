// The last gate before "Submit for Review": a complete smoke test of exactly this commit, and a ready store page.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { OUT, ROOT, git } from './lib.mjs'

let r = null
try { r = JSON.parse(fs.readFileSync(`${OUT}/smoke.json`)) } catch { /* never run */ }
const why = !r ? 'no smoke test result: npm run smoke' : r.commit !== git('rev-parse', 'HEAD') ? 'the code changed since the smoke test: run it again' : r.dirty ? 'the smoke test ran with uncommitted changes: commit, then run it again' : !r.complete ? 'only some parts were run: npm run smoke' : !r.pass ? 'the smoke test failed' : ''
console.log(why ? `FAIL smoke: ${why}` : `PASS smoke: ${r.checks.filter((c) => c.state === 'PASS').length} checks passed on ${r.commit.slice(0, 7)} at ${r.at}`)
const store = spawnSync('node', ['scripts/release/store.mjs'], { cwd: ROOT, stdio: 'inherit' })
const ready = !why && store.status === 0
console.log(ready ? '\nREADY: ask the owner before submitting.' : '\nNOT READY: fix every FAIL above first.')
process.exit(ready ? 0 : 1)
