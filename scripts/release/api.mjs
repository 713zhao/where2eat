// The two server functions (functions/api), run here with a pretend Google and OpenStreetMap: free, and never touches the live site.
import { onRequestPost as overpass } from '../../functions/api/overpass.ts'
import { onRequestPost as places } from '../../functions/api/places.ts'
import { reporter } from './lib.mjs'

const { ok, step, done } = reporter('api')
let sent = []
let answer = () => new Response('{}')
globalThis.fetch = async (url, init) => { sent.push({ url: String(url), headers: init.headers, body: init.body }); return answer(String(url)) }
const call = async (fn, body, env = { GOOGLE_PLACES_API_KEY: 'test-key' }) => {
  sent = []
  const r = await fn({ env, request: new Request('https://x/', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }) })
  return { s: r.status, d: await r.json() }
}
const good = { lat: 1.28, lon: 103.86, radiusMeters: 800, placeTypes: ['restaurant', 'pub', 'nonsense'], languageCode: 'zh-CN' }

await step('places: without a key it says so (the app then uses OpenStreetMap)', async () => (await call(places, good, {})).s === 501 && !sent.length)
await step('places: bad requests are refused and cost nothing', async () => {
  for (const b of ['not json', {}, { ...good, lat: '1' }, { ...good, placeTypes: 'all' }]) if ((await call(places, b)).s !== 400 || sent.length) return false
})
await step('places: no known place type costs nothing', async () => { const r = await call(places, { ...good, placeTypes: ['x'] }); return r.s === 200 && r.d.places.length === 0 && !sent.length })
answer = () => Response.json({ places: [{ id: 'a' }] })
await step('places: asks Google once, for the right types, area and language', async () => {
  const r = await call(places, good)
  const b = JSON.parse(sent[0].body)
  return r.s === 200 && r.d.places[0].id === 'a' && sent.length === 1 && b.includedTypes.join() === 'restaurant,bar' && b.languageCode === 'zh-CN' && b.locationRestriction.circle.radius === 800
})
// More fields can move every search into a dearer Google price group. Change this only on purpose.
ok('places: the paid field list has not grown', sent[0]?.headers['X-Goog-FieldMask'] === 'places.id,places.displayName,places.location,places.rating,places.formattedAddress,places.primaryType,places.regularOpeningHours', sent[0]?.headers['X-Goog-FieldMask'])
await step('places: huge radius is capped, odd language dropped', async () => { await call(places, { ...good, radiusMeters: 9e9, languageCode: '"; x' }); const b = JSON.parse(sent[0].body); return b.locationRestriction.circle.radius === 50000 && !('languageCode' in b) })
answer = () => new Response('quota exceeded', { status: 429 })
await step('places: Google refusing (trial over, limit reached) is an error the app can fall back from', async () => (await call(places, good)).s === 502)

await step('overpass: missing query is refused', async () => (await call(overpass, {})).s === 400 && !sent.length)
answer = (u) => (u.includes('kumi') ? Response.json({ elements: [] }) : new Response('', { status: 504 }))
await step('overpass: one working mirror is enough', async () => { const r = await call(overpass, { query: 'q' }); return r.s === 200 && Array.isArray(r.d.elements) })
answer = () => new Response('', { status: 504 })
await step('overpass: all mirrors down is an error', async () => (await call(overpass, { query: 'q' })).s === 502)
done()
