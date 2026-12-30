// Shared by the release checks: result reporting, a local web server, a headless Chrome, App Store Connect.
import { execFileSync, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

export const ROOT = path.resolve(import.meta.dirname, '../..')
export const OUT = path.join(ROOT, '.release')
export const SITE = 'https://whereeat.pages.dev'
export const APP_ID = '6853985099'
/** Pushing to this branch publishes the website. */
export const LIVE_BRANCH = 'claude/restaurant-roulette-app-4ydckv'
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim()
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true })
if (fs.existsSync(path.join(ROOT, '.release.local'))) process.loadEnvFile(path.join(ROOT, '.release.local'))

/** Collects PASS / FAIL / WARN lines for one part and exits with 1 when something failed. */
export function reporter(part, file = part) {
  const rows = []
  const add = (state, name, detail) => {
    rows.push({ part, state, name, ...(detail === undefined ? {} : { detail: String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) }) })
    console.log(`${state} ${part}: ${name}${detail === undefined || state === 'PASS' ? '' : ` → ${rows.at(-1).detail}`}`)
  }
  return {
    ok: (name, cond, detail = 'check failed') => (add(cond ? 'PASS' : 'FAIL', name, cond ? undefined : detail), !!cond),
    warn: (name, detail) => add('WARN', name, detail),
    /** Runs a step; an exception is a failure of that step, and later steps still run. */
    async step(name, fn) {
      try {
        const r = await fn()
        add(r === false ? 'FAIL' : 'PASS', name, r === false ? 'check failed' : undefined)
      } catch (e) {
        add('FAIL', name, e.message)
      }
    },
    done() {
      fs.writeFileSync(path.join(OUT, `${file}.json`), JSON.stringify(rows, null, 1))
      const bad = rows.filter((r) => r.state === 'FAIL').length
      console.log(`${part}: ${rows.filter((r) => r.state === 'PASS').length} passed, ${bad} failed`)
      process.exit(bad ? 1 : 0)
    },
  }
}

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' }
/** Serves the built website (dist/) on this computer. */
export async function serveDist() {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, 'dist', path.normalize(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'))
    if (!fs.existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream' }).end(fs.readFileSync(file))
  })
  await new Promise((ok, bad) => server.on('error', bad).listen(0, '127.0.0.1', ok))
  return { url: `http://localhost:${server.address().port}/`, stop: () => { server.close(); server.closeAllConnections() } }
}

/** Headless Chrome at iPhone size. `errors` collects uncaught page errors. */
export async function chrome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-chrome-'))
  const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })
  let target
  // Chrome picks a free port and writes it here, so tests side by side never share a browser.
  const portFile = path.join(dir, 'DevToolsActivePort')
  for (let i = 0; i < 60 && !target; i++) {
    await wait(250)
    const port = fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').split('\n')[0]
    target = port && await fetch(`http://localhost:${port}/json`).then((r) => r.json()).then((x) => x.find((y) => y.type === 'page')).catch(() => null)
  }
  if (!target) throw new Error('Chrome did not start')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  let n = 0
  const pending = {}
  const errors = []
  const dialogs = []
  const cmd = (method, params = {}) => new Promise((r) => { pending[++n] = r; ws.send(JSON.stringify({ id: n, method, params })) })
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id) pending[m.id]?.(m.result ?? m)
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300) ?? m.params.exceptionDetails.text)
    else if (m.method === 'Page.javascriptDialogOpening') {
      dialogs.push(m.params.message)
      void cmd('Page.handleJavaScriptDialog', { accept: true, promptText: m.params.defaultPrompt })
    }
  }
  const ev = async (expression) => {
    const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? 'page error')
    return r.result?.value
  }
  const poll = async (expression, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
      const v = await ev(expression)
      if (v) return v
    }
    throw new Error(`not seen within ${ms / 1000} s: ${expression.slice(0, 160)}`)
  }
  const find = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.getClientRects().length&&!e.disabled${text ? `&&e.innerText.includes(${JSON.stringify(text)})` : ''})`
  await cmd('Page.enable')
  await cmd('Runtime.enable')
  await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  return {
    cmd, ev, errors, dialogs, poll,
    see: (sel, text, ms) => poll(`!!${find(sel, text)}`, ms),
    /** Waits for a visible, enabled element and clicks it. */
    click: async (sel, text, ms) => { await poll(`!!${find(sel, text)}`, ms); await ev(`${find(sel, text)}.click()`); await wait(250) },
    type: async (sel, value) => { await poll(`!!${find(sel)}`); await ev(`(()=>{const e=${find(sel)};Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))})()`) },
    go: async (url) => { await cmd('Page.navigate', { url: 'about:blank' }); await cmd('Page.navigate', { url }); await wait(500) },
    shot: async (name) => fs.writeFileSync(path.join(OUT, 'shots', `${name}.png`), Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
    close: () => { ws.close(); ch.kill(); setTimeout(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }), 500).unref() },
  }
}

/** Read from App Store Connect. The key file stays in ~/.appstoreconnect/private_keys and is never printed. */
export async function asc(p) {
  const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss } = process.env
  if (!kid || !iss) throw new Error('put ASC_KEY_ID=… and ASC_ISSUER_ID=… in .release.local')
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const head = `${b({ alg: 'ES256', kid, typ: 'JWT' })}.${b({ iss, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' })}`
  const key = fs.readFileSync(`${os.homedir()}/.appstoreconnect/private_keys/AuthKey_${kid}.p8`)
  const jwt = `${head}.${crypto.sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
  const r = await fetch(`https://api.appstoreconnect.apple.com${p}`, { headers: { Authorization: `Bearer ${jwt}` } })
  const d = await r.json()
  if (!r.ok) throw new Error(`App Store Connect ${r.status}: ${d.errors?.[0]?.detail ?? ''}`)
  return d
}
