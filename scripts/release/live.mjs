// The real website and services. Costs 2 of the 1,000 free Google searches a month and 1 map load.
import fs from 'node:fs'
import { ROOT, SITE, chrome, reporter } from './lib.mjs'

const { ok, step, warn, done } = reporter('live')
const get = (p, o) => fetch(SITE + p, { signal: AbortSignal.timeout(30000), ...o })
const post = async (p, b) => { const r = await get(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { s: r.status, d: await r.json().catch(() => ({})) } }
const at = { lat: 1.2834, lon: 103.8607 }
let google = false

await Promise.all([
  step('website is this version (push to the live branch if not)', async () => {
    const live = await (await get('/')).text()
    return live === fs.readFileSync(`${ROOT}/dist/index.html`, 'utf8')
  }),
  step('privacy page opens', async () => { const r = await get('/privacy'); return r.status === 200 && /NomSpin/.test(await r.text()) }),
  (async () => {
    const r = await post('/api/places', { ...at, radiusMeters: 1000, placeTypes: ['restaurant'], languageCode: 'en' })
    google = r.s === 200 && r.d.places?.length > 0
    if (google) ok('Google restaurant search answers', true)
    else warn('Google restaurant search is NOT working (trial over, or limit reached?)', { status: r.s, ...r.d })
  })(),
  step('OpenStreetMap backup answers (used when Google stops)', async () => {
    const query = `[out:json][timeout:20];node["amenity"="restaurant"](around:500,${at.lat},${at.lon});out tags;`
    for (let i = 0; i < 3; i++) if ((await post('/api/overpass', { query })).d.elements?.length) return true
    return false
  }),
])

const p = await chrome(9392)
await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `navigator.geolocation.getCurrentPosition=(f)=>setTimeout(()=>f({coords:{latitude:${at.lat},longitude:${at.lon}}}),50)` })
await p.go(SITE)
await step('live site lists real places and spins', async () => { await p.poll(`document.querySelectorAll('.legend-item').length>3`, 45000); await p.see('.legend-star'); await p.click('.spin-button'); await p.see('.result-card', undefined, 15000) })
await step('map is drawn with pins', async () => {
  await p.poll(`document.querySelectorAll('.places-map gmp-advanced-marker').length>3||!!document.querySelector('.places-map-error')`, 20000)
  await p.ev(`document.querySelector('.places-map-wrap').scrollIntoView()`); await p.shot('live-map')
  const bad = await p.ev(`document.querySelector('.places-map-error')?.textContent`)
  if (bad) throw new Error(bad)
})
p.close(); done()
