// The real website and services. Costs about 7 of the 1,000 free Google searches a month and up to 3 map loads.
import fs from 'node:fs'
import { isOpenAt } from '../../src/utils/hours.ts'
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
    if (google) {
      const timed = r.d.places.filter((x) => x.regularOpeningHours?.periods?.length).length
      ok('Google sends opening hours (needed for "closed now")', timed >= r.d.places.length / 2, `only ${timed} of ${r.d.places.length} places have them`)
    }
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

const p = await chrome()
await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `if(location.protocol==='https:'&&!localStorage.getItem('where2eat.config.v1'))localStorage.setItem('where2eat.config.v1','{"language":"en"}');navigator.geolocation.getCurrentPosition=(f)=>setTimeout(()=>f({coords:{latitude:${at.lat},longitude:${at.lon}}}),50)` })
await p.go(SITE)
await step('live site lists real places and spins', async () => { await p.poll(`document.querySelectorAll('.legend-item').length>3`, 45000); await p.see('.legend-star'); await p.click('.spin-button'); await p.see('.result-card', undefined, 15000) })
await step('map is drawn with pins', async () => {
  await p.poll(`document.querySelectorAll('.places-map gmp-advanced-marker').length>3||!!document.querySelector('.places-map-error')`, 20000)
  await p.ev(`document.querySelector('.places-map-wrap').scrollIntoView()`); await p.shot('live-map')
  const bad = await p.ev(`document.querySelector('.places-map-error')?.textContent`)
  if (bad) throw new Error(bad)
})
const wheel = () => p.ev(`[...document.querySelectorAll('.legend-name')].map(e=>e.textContent)`)
const matching = () => p.ev(`Number(document.querySelector('.tagline').textContent.match(/(\\d+) places? match/)?.[1] ?? 0)`)
if (google) {
  // The places the app saved from Google, within the default 1,000 m.
  const near = (await p.ev(`JSON.parse(localStorage.getItem('where2eat.places.v3')??'[]')[0]?.restaurants??[]`)).filter((r) => r.distanceMeters <= 1000)
  // Names that only belong to places the wheel must not show; a chain can have an open and a closed branch.
  const only = (bad) => { const good = new Set(near.filter((r) => !bad(r)).map((r) => r.name)); return near.filter((r) => bad(r) && !good.has(r.name)).map((r) => r.name) }
  await step('real hotels and malls are not on the wheel', async () => {
    const venues = only((r) => r.isVenue), shown = await wheel()
    if (!venues.length) throw new Error('Google sent no hotel or mall here, so this was not tested')
    const wrong = shown.filter((n) => venues.includes(n)); if (wrong.length) throw new Error(wrong.join())
  })
  await step('at 5 in the morning, "closed now" takes the closed places off the wheel, without a new search', async () => {
    await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{const D=Date,t=new D();t.setDate(t.getDate()+1);t.setHours(5,0,0,0);const off=t-D.now();window.Date=class extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.__searches=0;const f=window.fetch;window.fetch=(u,o)=>{if(String(u?.url??u).endsWith('/api/places'))window.__searches++;return f(u,o)}}` })
    await p.go(SITE); await p.poll(`document.querySelectorAll('.legend-item').length>3`, 15000)
    const before = await matching(), at5 = await p.ev('Date.now()')
    await p.click('.icon-button'); await p.click('.check-row', 'closed now'); await p.click('.modal-actions .btn-primary'); await p.shot('live-closed-now')
    const after = await matching(), closed = only((r) => isOpenAt(r.hours, at5) === false), wrong = (await wheel()).filter((n) => closed.includes(n))
    if (!closed.length || after >= before || wrong.length) throw new Error(`${closed.length} closed, ${before} → ${after} places, wrongly shown: ${wrong.join()}`)
    return (await p.ev('__searches')) === 0
  })
}
await step('a shared list link opens on the live site and can be added', async () => {
  const code = Buffer.from(JSON.stringify([['custom-smoke-1', 'Smoke Test Noodles'], ['custom-smoke-2', '测试面馆']])).toString('base64url')
  await p.go(`${SITE}/#list=${code}`); await p.see('.modal-card h2', '2 places shared with you', 15000); await p.shot('live-shared-list')
  await p.click('.share-actions .btn-primary', 'Add to my favorites')
  return (await wheel()).join() === 'Smoke Test Noodles,测试面馆'
})
p.close(); done()
