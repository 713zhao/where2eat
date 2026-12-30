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
  (async () => {
    // The app asks OpenStreetMap's servers directly first, then through our own server. They are free community
    // servers that are sometimes down, so one working route is enough.
    const query = `[out:json][timeout:20];node["amenity"="restaurant"](around:500,${at.lat},${at.lon});out tags;`
    const direct = async (host) => (await (await fetch(`https://${host}/api/interpreter`, { method: 'POST', headers: { 'User-Agent': 'nomspin-release-check/1.0' }, body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(15000) })).json()).elements.length > 0 || Promise.reject()
    const tries = { directly: () => Promise.any(['overpass-api.de', 'overpass.kumi.systems'].map(direct)), 'through our server': async () => (await post('/api/overpass', { query })).d.elements.length > 0 }
    const down = (await Promise.all(Object.entries(tries).map(async ([name, f]) => ((await f().catch(() => false)) ? null : name)))).filter(Boolean)
    ok('OpenStreetMap backup answers (used when Google stops)', down.length < 2, 'both routes are down')
    if (down.length === 1) warn('one of the two OpenStreetMap routes is down', down[0])
  })(),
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
