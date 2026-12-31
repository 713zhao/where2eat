// Every feature, clicked through in a phone-size Chrome. The map services are pretend ones, so this costs nothing
// and can also try what happens when Google, or all of them, stop working.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import { OUT, ROOT, SITE, chrome, reporter, serveDist, wait } from './lib.mjs'

// Five groups of screens that don't depend on each other, each in its own Chrome, side by side.
const GROUPS = 5, group = Number(process.env.WEB_GROUP ?? 0)
if (!group) {
  const files = Array.from({ length: GROUPS }, (_, i) => `${OUT}/web-${i + 1}.json`)
  files.forEach((f) => fs.rmSync(f, { force: true }))
  const codes = await Promise.all(files.map((_, i) => new Promise((r) => spawn(process.execPath, [import.meta.filename], { stdio: 'inherit', env: { ...process.env, WEB_GROUP: String(i + 1) } }).on('exit', r))))
  const rows = files.flatMap((f, i) => {
    const list = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : []
    return codes[i] !== 0 && !list.some((c) => c.state === 'FAIL') ? [...list, { part: 'web', state: 'FAIL', name: `group ${i + 1} ran to the end`, detail: `exit ${codes[i]}` }] : list
  })
  fs.writeFileSync(`${OUT}/web.json`, JSON.stringify(rows, null, 1))
  const bad = rows.filter((c) => c.state === 'FAIL').length
  console.log(`web: ${rows.filter((c) => c.state === 'PASS').length} passed, ${bad} failed`)
  process.exit(bad ? 1 : 0)
}

const { ok, step, done } = reporter('web', `web-${group}`)
const site = await serveDist()
const p = await chrome()
const { click, see, ev, type, poll } = p
await p.cmd('Network.enable')
await p.cmd('Network.setBlockedURLs', { urls: ['*maps.googleapis.com*'] }) // the real map is checked by live.mjs
await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  if (location.protocol !== 'http:') return
  const q = new URLSearchParams(location.search), up = (q.get('up') ?? 'google').split(','), LAT = 1.2834 + Number(q.get('moved') ?? 0) / 111195, LON = 103.8607 // moved: metres north
  if (q.has('fresh')) localStorage.clear()
  if (!localStorage.getItem('where2eat.config.v1') && q.get('lang')) localStorage.setItem('where2eat.config.v1', JSON.stringify({ language: q.get('lang') }))
  navigator.geolocation.getCurrentPosition = (good, bad) => setTimeout(() => q.has('denied') ? bad({ code: 1, PERMISSION_DENIED: 1, TIMEOUT: 3 }) : good({ coords: { latitude: LAT, longitude: LON } }), Number(q.get('slow') ?? 50))
  window.__calls = []; window.__shared = []
  navigator.canShare = () => true
  navigator.share = async (d) => { window.__shared.push(d) }
  const N = 15, json = (d, status = 200) => new Response(JSON.stringify(d), { status })
  const osm = (name) => ({ elements: Array.from({ length: N }, (_, i) => ({ type: 'node', id: i, lat: LAT + (i + 1) * 1e-4, lon: LON, tags: { name: name + ' ' + (i + 1), 'name:zh': '餐厅 ' + (i + 1), amenity: 'restaurant', cuisine: i % 2 ? 'thai' : 'pizza' } })) })
  // Like Google: only places inside the circle that was asked for.
  const around = (init, places) => { const { lat, lon, radiusMeters } = JSON.parse(init.body); return places.filter((p) => Math.hypot(p.location.latitude - lat, p.location.longitude - lon) * 111195 <= radiusMeters) }
  // Google's opening hours for place i: 0 open now, 1 opens in two hours, 2 never open, 3 always open, the rest open now.
  const opening = (i) => {
    const point = (h) => { const m = (new Date().getDay() * 1440 + new Date().getHours() * 60 + new Date().getMinutes() + h * 60 + 10080) % 10080; return { day: Math.floor(m / 1440), hour: Math.floor(m / 60) % 24, minute: m % 60 } }
    return i === 1 ? [{ open: point(2), close: point(5) }] : i === 2 ? [] : i === 3 ? [{ open: { day: 0, hour: 0, minute: 0 } }] : [{ open: point(-2), close: point(2) }]
  }
  const real = window.fetch
  window.fetch = async (url, init) => {
    const u = String(url), is = (s) => up.includes(s)
    if (u.startsWith('blob:') || u.startsWith('data:')) return real(url, init)
    window.__calls.push({ u, body: init?.body })
    if (u.endsWith('/api/places') && is('dense')) { // a busy city: every search is full (20), each with other places
      const { radiusMeters: r, placeTypes: k } = JSON.parse(init.body), type = k.length > 2 ? 'chinese_restaurant' : { restaurant: 'hotel', cafe: 'coffee_shop', fast_food: 'fast_food_restaurant', pub: 'bar' }[k[0]]
      if (is('partial') && k[0] === 'cafe') return json({ error: 'status 429' }, 502)
      return json({ places: Array.from({ length: 20 }, (_, i) => ({ id: r + k[0] + i, displayName: { text: type + ' ' + r + ' ' + i }, location: { latitude: LAT + (i + 1) / 21 * r / 111195, longitude: LON + k.length * 1e-4 }, rating: 4, primaryType: type })) })
    }
    if (u.endsWith('/api/places')) return is('google') ? json({ places: around(init, Array.from({ length: is('empty') ? 0 : N }, (_, i) => ({ id: 'g' + i, displayName: { text: 'Google Place ' + (i + 1) }, location: { latitude: LAT + (i + 1) * 1e-4, longitude: LON }, rating: 3 + i / 10, formattedAddress: i + ' Test Street', primaryType: 'restaurant', ...(is('hours') ? { regularOpeningHours: { periods: opening(i) } } : {}) }))) }) : json({ error: 'status 429' }, 502)
    if (u.endsWith('/api/overpass')) return is('proxy') ? json(osm('Proxy Place')) : json({ error: 'down' }, 502)
    if (u.includes('/api/interpreter')) { if (is('direct')) return json(is('empty') ? { elements: [] } : osm('Osm Place')); throw new TypeError('blocked') }
    if (u.includes('/reverse')) return json({ address: { road: 'Bayfront Ave', city: 'Singapore' } })
    if (u.includes('/search')) return is('nominatim') ? json(Array.from({ length: 5 }, (_, i) => ({ place_id: i, lat: String(LAT + (i + 1) * 1e-4), lon: String(LON), name: 'Backup Place ' + (i + 1), display_name: 'x' }))) : json([], 503)
    throw new TypeError('unexpected request ' + u)
  }
})()` })
const open = async (q, ready = `document.querySelectorAll('.legend-item').length>3`) => { await p.go(`${site.url}?${q}`); if (ready) await poll(ready, 15000) }
const rows = () => ev(`document.querySelectorAll('.legend-item').length`)
const names = () => ev(`[...document.querySelectorAll('.legend-name')].map(e=>e.textContent)`)
const saved = () => ev(`JSON.parse(localStorage.getItem('where2eat.favorites.v1')??'[]')`)
const star = (i) => click(`.legend-item:nth-child(${i}) .legend-star`)
const spin = async () => { await click('.spin-button'); await see('.result-card', undefined, 15000); return ev(`document.querySelector('.result-name').textContent`) }
const mode = (t) => click('.wheel-source button', t)
const searches = () => ev(`__calls.filter(c=>c.u.endsWith('/api/places')).length`)
const setRadius = async (m, close = '.modal-actions .btn-primary') => { await click('.icon-button'); await type('.modal-card input[max="3000"]', String(m)); if (close) await click(close) }
const matching = () => ev(`Number(document.querySelector('.tagline').textContent.match(/(\\d+) places? match/)?.[1] ?? 0)`)

if (group === 1) {
// Wheel
await open('fresh&lang=en')
await step('opens with real places, address and the wheel', async () => { await see('.address-line', 'Bayfront Ave'); await p.shot('web-1-home'); return (await names())[0] === 'Google Place 1' })
ok('few places around: one paid Google search', (await ev(`__calls.filter(c=>c.u.endsWith('/api/places')).length`)) === 1, await ev('__calls.map(c=>c.u)'))
await step('spin: the pointer stops on the announced winner', async () => {
  const n = await rows(), w = await spin()
  const deg = await ev(`(()=>{const m=new DOMMatrix(getComputedStyle(document.querySelector('.wheel')).transform);return (Math.atan2(m.b,m.a)*180/Math.PI+360)%360})()`)
  const at = Math.floor(((360 - deg) % 360) / (360 / n))
  if ((await names())[at] !== w) throw new Error(`pointer on ${(await names())[at]}, announced ${w}`)
})
await step('winner pops up in a window over the wheel, with a Google Maps link', async () => { await wait(400); await p.shot('web-2-winner'); return ev(`(()=>{const c=document.querySelector('[role=dialog]'),r=c.getBoundingClientRect(),b=document.querySelector('.modal-backdrop').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&b.height>=innerHeight&&c.scrollHeight<=c.clientHeight&&document.querySelector('.result-actions a').href.includes('query_place_id=g')})()`) })
await step('the window closes and the winner stays marked in the list', async () => { await click('.result-close'); return ev(`!document.querySelector('.result-card')&&!!document.querySelector('.legend-item.is-winner')`) })
await step('the spin also ends when the animation does not run', async () => { await ev(`document.head.insertAdjacentHTML('beforeend','<style id=still>.wheel{transition:none!important}</style>')`); await spin(); await click('.result-close'); await ev(`document.getElementById('still').remove()`) })
await step('spin without this one leaves it out', async () => { const w = await spin(); await click('.result-actions button', 'exclude this'); return !(await names()).includes(w) })
await step('spin again keeps the whole wheel', async () => { const n = await rows(); await spin(); await click('.result-actions button', 'Spin again'); return (await rows()) === n })
await step('remove a place from the wheel, then put it back', async () => {
  const [n] = await names()
  await click('.legend-exclude-btn'); if ((await names()).includes(n)) return false
  await click('.not-included summary'); await click('.not-included-btn'); return (await names()).includes(n)
})

// Settings
await step('number of places: − and + above the wheel, and it is remembered', async () => {
  const n = await rows(), size = (t) => click(`.wheel-size [aria-label="${t}"]`)
  await size('Fewer places'); await size('Fewer places'); if ((await rows()) !== n - 2) throw new Error(`${await rows()} after − − from ${n}`)
  await size('More places'); if ((await rows()) !== n - 1) return false
  const top = await ev(`document.querySelector('.wheel-size').getBoundingClientRect().bottom<=document.querySelector('.wheel-container').getBoundingClientRect().top`)
  await open('up=google'); if ((await rows()) !== n - 1) throw new Error('forgotten after closing')
  for (let i = 0; i < 40 && (await ev(`!document.querySelector('.wheel-size [aria-label="Fewer places"]').disabled`)); i++) await size('Fewer places')
  if ((await rows()) !== 2) throw new Error(`smallest is ${await rows()}`)
  for (let i = 2; i < 6; i++) await size('More places')
  return top && (await rows()) === 6
})
await step('settings: radius and highest rated are saved and used', async () => {
  await click('.icon-button')
  await type('.modal-card input[max="3000"]', '1500')
  await click('.chip', 'Highest rated'); await p.shot('web-3-settings'); await click('.modal-actions .btn-primary')
  await poll(`document.querySelectorAll('.legend-item').length===6`)
  return (await names())[0] === 'Google Place 15' && ev(`JSON.parse(localStorage.getItem('where2eat.config.v1')).radiusMeters===1500`)
})
await step('settings are remembered', async () => { await open('up=google'); return (await rows()) === 6 })
}

if (group === 2) {
// Favorites and own places
await open('fresh&lang=en')
await step('no favorites yet: explains what to do', async () => { await mode('Favorites'); await see('.legend-empty', 'No favorites yet'); if (!(await ev(`document.querySelector('.spin-button').disabled`))) return false; await mode('Nearby') })
await step('star saves places, star again removes', async () => { await star(1); await star(2); await star(3); await star(3); await see('.wheel-source button', 'Favorites (2)'); return (await saved()).length === 2 })
await step('add a missing place near me: on the wheel and in favorites', async () => {
  await click('.add-place-button')
  if (!(await ev(`document.querySelector('.modal-card [type=submit]').disabled`))) throw new Error('an empty name can be added')
  await type('.modal-card input[type=text]', "Auntie May's Noodles"); await p.shot('web-4-add'); await click('.modal-card [type=submit]')
  return (await names())[0] === "Auntie May's Noodles" && (await saved()).length === 3
})
await step('add a place somewhere else: only in favorites', async () => {
  await click('.add-place-button'); await type('.modal-card input[type=text]', 'Far Cafe'); await click('.check-row input'); await click('.modal-card [type=submit]')
  await p.shot('web-5-favorites'); return (await names()).join() === "Google Place 1,Google Place 2,Auntie May's Noodles,Far Cafe" && (await saved()).at(-1).lat === undefined
})
await step('favorites are still there after closing', async () => { await open('up=google'); await mode('Favorites'); return (await rows()) === 4 })
await step('spinning favorites picks a favorite; skipping all starts over', async () => {
  for (let i = 0; i < 4; i++) { const list = await names(); if (!list.includes(await spin())) return false; await click('.result-actions button', 'exclude this') }
  return (await rows()) === 4
})
await step('deleting an own place asks first', async () => { p.dialogs.length = 0; await star(4); return p.dialogs[0]?.includes('Far Cafe') && (await saved()).length === 3 })
await step('Google details are dropped after 30 days (Google terms)', async () => {
  const f = (id, days) => ({ id, name: id, amenity: 'restaurant', googlePlaceId: id, lat: 1.29, lon: 103.86, address: 'x', savedAt: Date.now() - days * 864e5 })
  await ev(`localStorage.setItem('where2eat.favorites.v1', '${JSON.stringify([f('old', 31), f('new', 1)])}')`)
  await open('up=google'); await mode('Favorites')
  const [old, fresh] = await ev(`[...document.querySelectorAll('.legend-distance')].map(e=>e.textContent)`)
  if (old !== '' || !fresh) throw new Error(`distances shown: old "${old}", new "${fresh}"`)
})
// The settings count for favorites too
const fav = (id, m, more) => ({ id, name: id, amenity: 'restaurant', ...(m === null ? {} : { lat: 1.2834 + m / 111195, lon: 103.8607 }), savedAt: Date.now(), ...more })
const setFavs = async (q, ...list) => { await open('fresh&lang=en'); await ev(`localStorage.setItem('where2eat.favorites.v1',${JSON.stringify(JSON.stringify(list))})`); await open(q); await mode('Favorites'); await wait(150) }
const want = async (list) => { const got = (await names()).join(); if (got !== list) throw new Error(`on the wheel: ${got}, expected ${list}`) }
const change = async (sel, text) => { await click('.icon-button'); await click(sel, text); await click('.modal-actions .btn-primary'); await wait(150) }
const leftOut = () => ev(`document.querySelector('.left-out')?.textContent ?? ''`)
await step('favorites follow the distance setting at once; unknown distances stay', async () => {
  await setFavs('up=google', fav('Near', 300), fav('Middle', 1500), fav('Far', 9000), fav('Unknown', null), fav('Own far', 9000, { id: 'custom-1', isCustom: true }))
  await want('Near,Unknown'); await see('.tagline', '2 of your 5 favorites are on the wheel'); const n = await searches()
  await click('.left-out summary', '(3)'); await ev(`document.querySelector('.left-out').scrollIntoView({block:'center'})`); await wait(200); await p.shot('web-19-left-out'); const why = await leftOut()
  if (!why.includes('1.5 km away') || !why.includes('9.0 km away') || !why.includes('Own far more than 1000 m away')) throw new Error(why)
  await setRadius(2000); await wait(150); await want('Near,Middle,Unknown'); await setRadius(200); await wait(150); await want('Unknown'); return (await searches()) === n
})
await step('the number on the Favorites button is what is on the wheel: distance, recent winner, exclude', async () => {
  const count = async (n, line) => { await see('.wheel-source button', `Favorites (${n})`); if ((await rows()) !== n) throw new Error(`${await rows()} on the wheel, ${n} on the button`); if (line) await see('.tagline', line); else if (await ev(`document.querySelector('.tagline').textContent.includes('of your')`)) throw new Error('says some are missing') }
  await setFavs('up=google', fav('A', 100), fav('B', 200), fav('C', 300), fav('D', 900)); await count(4)
  await setRadius(600); await wait(150); await count(3, '3 of your 4 favorites are on the wheel')
  await mode('Nearby'); await see('.wheel-source button', 'Favorites (3)')
  await ev(`localStorage.setItem('where2eat.winners.v1',JSON.stringify([{id:'A',name:'A',at:Date.now()-864e5}]))`); await open('up=google'); await see('.wheel-source button', 'Favorites (2)'); await mode('Favorites'); await count(2, '2 of your 4')
  await spin(); await click('.result-actions button', 'exclude this'); await count(1, '1 of your 4 favorites is on the wheel')
})
await step('favorites follow me to another place, and back', async () => {
  const list = [fav('Office noodles', 300), fav('Home noodles', 5300)]
  await setFavs('moved=0', ...list); await want('Office noodles'); if ((await names()).includes(await spin()) === false) return false
  await open('moved=5000'); await mode('Favorites'); await wait(300); await want('Home noodles'); await open('moved=0'); await mode('Favorites'); await wait(300); await want('Office noodles')
})
await step('back in the app somewhere else after a while: the location is checked again', async () => {
  const back = (minutes, m) => ev(`(()=>{const n=Date.now.bind(Date);Date.now=()=>n()+${minutes}*6e4;navigator.geolocation.getCurrentPosition=(f)=>setTimeout(()=>f({coords:{latitude:1.2834+${m}/111195,longitude:103.8607}}),20);document.dispatchEvent(new Event('visibilitychange'))})()`)
  await back(1, 5000); await wait(400); await want('Office noodles') // only just checked
  await back(11, 5000); await poll(`document.querySelector('.legend-name')?.textContent==='Home noodles'`); const n = await searches()
  await click('.icon-button'); await click('.modal-actions .btn-secondary')
  await back(11, 5100); await wait(400); await want('Home noodles'); return (await searches()) === n // a few steps: nothing changes
})
await step('favorites follow place types, hotels and malls; own and shared places have no known type', async () => {
  await setFavs('up=google', fav('Rice'), fav('Coffee', 100, { amenity: 'cafe' }), fav('Grand Hotel', 100, { isVenue: true }), fav('Own', null, { id: 'custom-1', isCustom: true }), fav('From a friend', null, { typeUnknown: true }))
  await want('Rice,Coffee,Own,From a friend'); if (!(await leftOut()).includes('hotel, mall or venue')) return false
  await change('.chip', 'Restaurant'); await want('Coffee,Own,From a friend'); if (!(await leftOut()).includes('place type is off')) return false
  await change('.chip', 'Restaurant'); await change('.check-row', 'Hotels, malls'); await want('Rice,Coffee,Grand Hotel,Own,From a friend')
})
await step('favorites follow the cuisine filter', async () => {
  await setFavs('up=direct', fav('Pad thai', 100, { cuisine: 'thai' }), fav('Margherita', 100, { cuisine: 'pizza' })); await ev(`localStorage.removeItem('where2eat.places.v3')`); await open('up=direct'); await mode('Favorites'); await want('Pad thai,Margherita')
  await change('.chip', 'thai'); await want('Pad thai'); return (await leftOut()).includes('other cuisine')
})
await step('no favorite fits: says so instead of "no favorites yet", and a left-out one can be removed', async () => {
  await setFavs('up=google', fav('Far', 9000)); await see('.legend-empty', 'None of your favorites match'); if (!(await ev(`document.querySelector('.spin-button').disabled`))) return false
  await click('.left-out summary'); await click('.left-out .legend-star'); await see('.legend-empty', 'No favorites yet'); return (await saved()).length === 0
})
await step('location refused: distances are unknown, so all favorites stay', async () => { await setFavs('denied', fav('Near', 300), fav('Far', 9000)); await ev(`localStorage.removeItem('where2eat.lastLocation.v1')`); await open('denied'); await mode('Favorites'); await see('.banner-warn', 'demo location'); await want('Near,Far') })
}

if (group === 3) {
// Saved lists
const age = (days) => ev(`localStorage.setItem('where2eat.places.v3',JSON.stringify(JSON.parse(localStorage.getItem('where2eat.places.v3')).map(s=>({...s,savedAt:Date.now()-${days}*864e5}))))`)
await open('fresh&lang=en')
await wait(300)
await step('same spot again: list is there at once, before the location, without a new search', async () => {
  await p.go(`${site.url}?slow=4000`); await poll(`document.querySelectorAll('.legend-item').length>3`, 2000); await see('.address-line', 'Bayfront Ave')
  if (!(await spin())) return false
  await wait(1000); await see('.result-card'); await see('.tagline', 'List saved'); await p.shot('web-11-saved'); return (await searches()) === 0
})
await step('a short walk away (180 m): same list, new distances, no search', async () => { await open('moved=180'); await wait(500); const d = await ev(`document.querySelector('.legend-distance').textContent`); if (await searches()) throw new Error('searched'); return parseInt(d) < 30 && (await names())[0] !== 'Google Place 1' })
await step('somewhere else: searches there, and both spots are remembered', async () => {
  await open('moved=5000'); await poll(`__calls.some(c=>c.u.endsWith('/api/places'))`); await wait(500); if ((await searches()) !== 1) return false
  await open('moved=0'); await wait(400); if (await searches()) return false
  await open('moved=5000'); await wait(400); return (await searches()) === 0 && (await names())[0] === 'Google Place 1'
})
await step('refresh button searches again, once', async () => { await open('moved=0'); await wait(400); await click('.tagline button', 'Refresh list'); await poll(`__calls.some(c=>c.u.endsWith('/api/places'))`); await wait(600); return (await searches()) === 1 && !(await ev(`document.querySelector('.tagline').textContent.includes('List saved')`)) })
await step('refresh after moving also searches only once', async () => { await open('moved=0'); await wait(400); await ev(`navigator.geolocation.getCurrentPosition=(f)=>setTimeout(()=>f({coords:{latitude:1.5,longitude:103.8607}}),50)`); await click('.tagline button', 'Refresh list'); await poll(`__calls.some(c=>c.u.endsWith('/api/places'))`); await wait(800); return (await searches()) === 1 })
await step('after 29 days still saved; after a month it searches again by itself', async () => {
  await age(29); await open('moved=0'); await wait(400); if (await searches()) return false
  await age(31); await open('moved=0'); await wait(400); return (await searches()) === 1
})
await step('beyond 200 m is a new spot: searches there', async () => { await open('moved=-230'); await poll(`__calls.some(c=>c.u.endsWith('/api/places'))`); await wait(400); return (await searches()) === 1 })
await step('new list during a favorites spin leaves the spin alone', async () => {
  await star(1); await mode('Favorites'); await click('.tagline button', 'Refresh list'); await click('.spin-button'); await see('.result-card', undefined, 15000); await wait(300); return (await ev(`!!document.querySelector('.result-card')`)) && (await searches()) === 2
})
}

if (group === 4) {
// A busy city: one thorough search, and after that the settings only filter it
await open('fresh&lang=en&up=dense')
await step('busy area: six searches, always the widest one, whatever the settings', async () => { await poll(`document.querySelector('.tagline').textContent.includes('places match')`); const r = await ev(`__calls.filter(c=>c.u.endsWith('/api/places')).map(c=>JSON.parse(c.body).radiusMeters).join()`); if (r !== '3000,300,1000,1000,1000,1000') throw new Error(r); return (await rows()) === 16 })
await step('radius shows at once: more places when bigger, fewer when smaller, no search', async () => {
  const at = {}; for (const m of [3000, 1000, 300]) { await setRadius(m); await wait(150); at[m] = await matching() }
  if (at[3000] !== 100 || !(at[300] < at[1000] && at[1000] < at[3000])) throw new Error(JSON.stringify(at))
  await setRadius(3000); await wait(150); return (await matching()) === 100 && (await searches()) === 6
})
await step('surprise mix reaches the whole radius; nearest stays close', async () => {
  const far = () => ev(`(()=>{const d=[...document.querySelectorAll('.legend-distance')].map(e=>e.textContent);return d.some(x=>x.includes('km')||parseInt(x)>700)})()`)
  if (!(await far())) return false
  await click('.icon-button'); await click('.chip', 'Nearest'); await click('.modal-actions .btn-primary'); await wait(150); return !(await far())
})
await step('place types filter at once, by what a place really is', async () => {
  await click('.icon-button'); for (const c of ['Restaurant', 'Fast Food', 'Bar / Pub', 'Food Court']) await click('.chip', c)
  await click('.modal-actions .btn-primary'); await wait(150)
  if (!(await names()).every((n) => n.startsWith('coffee_shop'))) throw new Error((await names()).join())
  return (await matching()) === 20 && (await searches()) === 6
})
await step('tapping outside the settings keeps the changes; Cancel drops them', async () => {
  const radius = () => ev(`JSON.parse(localStorage.getItem('where2eat.config.v1')).radiusMeters`)
  await setRadius(500, null); await ev(`document.querySelector('.modal-backdrop').click()`); await wait(150); if ((await radius()) !== 500) return false
  await setRadius(900, '.modal-actions .btn-secondary'); await wait(150); return (await radius()) === 500
})
await step('up to 30 places on the wheel, and the busy area is remembered', async () => {
  await open('fresh&lang=en&up=dense'); for (let i = 0; i < 14; i++) await click('.wheel-size [aria-label="More places"]')
  if ((await rows()) !== 30) throw new Error(`${await rows()}`)
  await p.shot('web-12-thirty'); await open('up=dense'); await wait(400); return (await rows()) === 30 && (await searches()) === 0
})
await step('part of the search failed: shown, but not kept for a month', async () => { await open('fresh&lang=en&up=dense,partial'); await wait(300); return (await rows()) === 16 && !(await ev(`(localStorage.getItem('where2eat.places.v3')??'[]').length>2`)) })
await step('settings saved by an older version: nearest becomes surprise mix, the rest stays', async () => {
  await ev(`localStorage.setItem('where2eat.config.v1',JSON.stringify({language:'en',sortMode:'nearest',radiusMeters:700,maxWheelItems:9}))`); await open('up=google'); if ((await rows()) !== 9) return false
  await click('.icon-button'); return ev(`(()=>{const a=[...document.querySelectorAll('.chip-active')].map(e=>e.textContent);return a.includes('Surprise mix')&&!a.includes('Nearest')&&document.querySelector('.modal-card input[max="3000"]').value==='700'})()`)
})

}

if (group === 2) {
// Share
await open('fresh&lang=en')
await step('share: picture is made and its QR code opens NomSpin', async () => {
  await spin(); await click('.btn-share'); await see('.share-preview'); await wait(400); await p.shot('web-6-share')
  await click('.share-actions .btn-primary'); await poll('__shared.length===1')
  const b64 = await ev(`new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(__shared[0].files[0])})`)
  fs.writeFileSync(`${OUT}/shots/web-7-card.png`, Buffer.from(b64, 'base64'))
  const qr = execFileSync('swift', [`${ROOT}/scripts/release/qr.swift`, `${OUT}/shots/web-7-card.png`], { encoding: 'utf8' })
  if (!qr.includes(SITE)) throw new Error(`QR says ${qr}`)
  return !(await ev(`'text' in __shared[0]`)) // WeChat refuses a picture mixed with text
})
await step('share as text: place, map link and NomSpin link', async () => { const w = await ev(`document.querySelector('.result-name').textContent`); await click('.share-actions .btn-secondary'); const { text } = await ev('({text:__shared[1].text})'); return text.includes(w) && text.includes('google.com/maps') && text.includes(SITE) })
await step('sharing an own place does not give away my position', async () => {
  await open('fresh&lang=en'); await click('.add-place-button'); await type('.modal-card input[type=text]', 'My Place'); await click('.modal-card [type=submit]'); await mode('Favorites')
  await spin(); await click('.btn-share'); await see('.share-preview'); await click('.share-actions .btn-secondary'); await poll('__shared.length===1')
  const text = await ev('__shared[0].text'); return text.includes('My Place') && !text.includes('1.28') && !text.includes('103.86')
})
}

if (group === 3) {
// When services stop working
await step('Google stopped (trial over): OpenStreetMap is used', async () => { await open('fresh&lang=en&up=direct,proxy,nominatim'); return (await names())[0] === 'Osm Place 1' && !!(await spin()) })
await step('Google finds nothing: OpenStreetMap is used', async () => { await open('fresh&lang=en&up=google,empty,proxy'); return (await names())[0] === 'Proxy Place 1' })
await step('OpenStreetMap blocked too: our own server fetches it', async () => { await open('fresh&lang=en&up=proxy,nominatim'); await see('.banner', 'backup connection'); return (await names())[0] === 'Proxy Place 1' })
await step('last backup works', async () => { await open('fresh&lang=en&up=nominatim'); return (await names())[0] === 'Backup Place 1' })
await step('everything down: demo places, clearly labelled, cannot be shared or saved', async () => { await open('fresh&lang=en&up=none'); await see('.banner-warn', 'demo restaurants'); await spin(); await p.shot('web-8-demo'); return ev(`!document.querySelector('.btn-share')&&!document.querySelector('.legend-star')`) })
await step('nothing nearby: says so and offers a bigger radius', async () => { await open('fresh&lang=en&up=direct,empty', `!!document.querySelector('.legend-empty')`); await see('.banner-warn', 'No restaurants found') })
await step('location refused: demo location, clearly labelled, and works', async () => { await open('fresh&lang=en&denied'); await see('.banner-warn', 'demo location'); return !!(await spin()) })
await step('location refused later: last known place is used', async () => { await open('fresh&lang=en'); await wait(300); await open('denied'); await see('.banner-warn', 'last known location') })
}

if (group === 1) {
// Chinese
await step('Chinese: screens, search language and share picture', async () => {
  await open('fresh&lang=zh'); await see('.wheel-source button', '收藏')
  if (!(await ev(`__calls.some(c=>c.body?.includes('zh-CN'))&&document.documentElement.lang==='zh-CN'`))) return false
  await spin(); await click('.btn-share'); await see('.share-preview'); await wait(400); await p.shot('web-9-chinese')
})
await step('switching language in settings', async () => { await open('fresh&lang=en'); await click('.icon-button'); await click('.chip', '中文'); await click('.modal-actions .btn-primary'); await see('.wheel-source button', '收藏'); await open('up=google'); await see('.wheel-source button', '收藏') })
for (const width of [320, 390]) await step(`page never slides sideways, also while the wheel turns (${width} wide)`, async () => {
  await p.cmd('Emulation.setDeviceMetricsOverride', { width, height: 700, deviceScaleFactor: 1, mobile: true })
  await open('fresh&lang=en')
  await ev(`window.__widest=0;setInterval(()=>{__widest=Math.max(__widest,document.documentElement.scrollWidth)},30)`)
  await spin(); await p.shot(`web-10-${width}`)
  const widest = await ev('__widest'); if (widest > width) throw new Error(`${widest} wide`)
})
}

if (group === 5) {
// Apple Maps, the iPhone app's backup for Google (the app itself is tested by ios.sh)
const { fromApplePlaces } = await import('../../src/utils/appleTypes.ts')
await step('places from Apple Maps get the right type, once, and only within reach', async () => {
  const at = (name, foundAs, category, m = 100) => ({ name, foundAs, category, lat: 1.2834 + m / 111195, lon: 103.8607 })
  const got = fromApplePlaces([at('Burger Hut', 'restaurant', 'restaurant'), at('Burger Hut', 'fast_food', 'restaurant'), at('Maxwell Food Centre', 'food_court', 'restaurant', 200), at('Maxwell Food Centre', 'restaurant', 'restaurant', 200), at('Lau Pa Sat', 'food_court', undefined, 300),
    at('Beans', 'cafe', 'cafe', 400), at('Beans', 'fast_food', 'cafe', 400), at('Roof Bar', 'pub', 'pub', 500), at('Rice House', 'food_court', 'restaurant', 600), at('City Park', 'food_court', undefined, 700), at('Team Dining Room', 'cafe', 'cafe'), at('Far Away', 'restaurant', 'restaurant', 3500)], { lat: 1.2834, lon: 103.8607 }, 3000)
  const line = got.map((r) => `${r.name}=${r.amenity}`).join()
  if (line !== 'Burger Hut=fast_food,Maxwell Food Centre=food_court,Lau Pa Sat=food_court,Beans=cafe,Roof Bar=pub,Rice House=restaurant') throw new Error(line)
  return got.every((r) => /^[\w:-]{3,300}$/.test(r.id)) && new Set(got.map((r) => r.id)).size === 6 // ids that also fit in a shared list
})
// Leave out: closed now, hotels and malls, recent winners
const { hoursFromGoogle, isOpenAt } = await import('../../src/utils/hours.ts')
await step('opening hours: late nights, over the weekend, lunch breaks, always, never, unknown', async () => {
  const at = (day, hour, minute = 0) => new Date(2026, 7, 2 + day, hour, minute).getTime() // 2 August 2026 is a Sunday
  const p = (d1, h1, d2, h2) => ({ open: { day: d1, hour: h1, minute: 0 }, close: { day: d2, hour: h2, minute: 0 } })
  const cases = [
    [[p(5, 18, 6, 2)], [[at(5, 17, 59), false], [at(5, 18), true], [at(6, 1, 59), true], [at(6, 2), false]]],
    [[p(6, 20, 0, 3)], [[at(6, 23), true], [at(0, 2), true], [at(0, 3), false]]],
    [[p(1, 11, 1, 14), p(1, 17, 1, 22)], [[at(1, 12), true], [at(1, 15), false], [at(1, 18), true], [at(2, 12), false]]],
    [[{ open: { day: 0, hour: 0, minute: 0 } }], [[at(3, 4), true], [at(6, 23, 59), true]]],
    [[], [[at(3, 12), false]]],
    [undefined, [[at(3, 12), null]]],
  ]
  for (const [periods, checks] of cases) for (const [time, want] of checks) { const got = isOpenAt(hoursFromGoogle(periods), time); if (got !== want) throw new Error(`${JSON.stringify(periods)} at ${new Date(time)}: ${got}`) }
})
const setting = async (...clicks) => { await click('.icon-button'); for (const [sel, text] of clicks) await click(sel, text); await click('.modal-actions .btn-primary'); await wait(100) }
const has = async (...n) => { const all = await names(); return n.every((x) => all.includes('Google Place ' + x)) }
await open('fresh&lang=en&up=google,hours')
await step('closed places: on the wheel by default, left out when chosen, without a new search', async () => {
  if ((await rows()) !== 15 || !(await has(2, 3))) return false
  await setting(['.check-row', 'closed now']); await p.shot('web-13-open-now')
  if ((await rows()) !== 13 || (await has(2)) || (await has(3)) || !(await has(1, 4))) throw new Error((await names()).join())
  return (await searches()) === 1
})
await step('closed places are left out of the favorites wheel too', async () => {
  await setting(['.check-row', 'closed now']); for (const i of [1, 2, 4]) await star(i)
  await mode('Favorites'); if ((await rows()) !== 3) return false
  await setting(['.check-row', 'closed now']); return (await rows()) === 2 && !(await has(2))
})
await step('unknown opening hours: places stay', async () => { await open('fresh&lang=en'); await setting(['.check-row', 'closed now']); return (await rows()) === 15 })
await step('hotels and malls are left out by default, and can be put back', async () => {
  await open('fresh&lang=en&up=dense'); await setting(['.chip', 'Highest rated']); await setRadius(3000); const without = await matching()
  await setting(['.check-row', 'Hotels, malls']); return without === 100 && (await matching()) === 120 && (await searches()) === 6
})
await step('Save is always in sight in the settings window', async () => { await click('.icon-button'); const ok = await ev(`(()=>{const b=document.querySelector('.modal-actions .btn-primary').getBoundingClientRect();return document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.classList.contains('btn-primary')&&document.querySelector('.modal-card').scrollTop===0})()`); await p.shot('web-14-settings'); return ok })
const won = (id, name, hours) => ({ id, name, at: Date.now() - hours * 36e5 })
const winners = (...list) => ev(`localStorage.setItem('where2eat.winners.v1',${JSON.stringify(JSON.stringify(list))})`)
await open('fresh&lang=en')
await step('recent winners are skipped, said so, and can be put back', async () => {
  await winners(won('google-g0', 'Google Place 1', 25), won('google-g1', 'Google Place 2', 24 * 5)); await open('up=google')
  if ((await rows()) !== 14 || (await has(1)) || !(await has(2))) throw new Error((await names()).join())
  await click('.not-included summary', 'Picked recently'); await click('.not-included-btn'); return (await rows()) === 15 && has(1)
})
await step('skip recent winners: 7 days and off', async () => {
  await setting(['.chip', '7 days']); if (await has(2)) return false
  await setting(['.chip', 'Off']); return has(2)
})
await step('a win counts from the next meal, not during this one', async () => {
  await open('fresh&lang=en'); const w = await spin(); await click('.result-close'); if (!(await names()).includes(w)) return false
  await ev(`localStorage.setItem('where2eat.winners.v1',JSON.stringify(JSON.parse(localStorage.getItem('where2eat.winners.v1')).map(p=>({...p,at:p.at-4*36e5}))))`)
  await open('up=google'); return !(await names()).includes(w) && (await rows()) === 14
})
await step('a winner the group turned down is not remembered as eaten', async () => { await open('fresh&lang=en'); await spin(); await click('.result-actions button', 'exclude this'); return (await ev(`localStorage.getItem('where2eat.winners.v1')`)) === '[]' })
await step('skipping never leaves fewer than two places', async () => {
  await open('fresh&lang=en'); await star(1); await star(2); await winners(won('google-g0', 'Google Place 1', 24)); await open('up=google'); await mode('Favorites'); return (await rows()) === 2
})

// Group veto
const veto = (i) => click(`.legend-item:nth-child(${i}) .legend-veto`)
await open('fresh&lang=en&up=dense')
await step('group veto: everyone takes one off, nothing takes its place, then the wheel spins', async () => {
  const before = await names(); await click('.veto-button', 'Group veto'); await see('.veto-bar', 'Person 1 of 4'); await wait(600); await p.shot('web-15-veto')
  if (!(await ev(`document.querySelector('.spin-button').disabled&&document.querySelector('.icon-button').disabled`))) throw new Error('can spin or change settings halfway')
  await veto(1); await see('.veto-bar', 'Person 2 of 4'); await veto(3); await click('.veto-bar button', 'Pass'); await see('.veto-bar', 'Person 4 of 4'); await veto(1)
  await see('.veto-bar', '3 vetoed'); const after = await names()
  if (after.join() !== before.filter((_, i) => ![0, 1, 3].includes(i)).join()) throw new Error(after.join())
  return after.includes(await spin())
})
await step('veto can be undone, and stopped halfway', async () => {
  await click('.result-close'); await click('.veto-bar button', 'Undo'); if ((await rows()) !== 16) return false
  await click('.veto-button'); await veto(1); await click('.veto-bar button', 'Stop'); return (await rows()) === 15 && ev(`!document.querySelector('.spin-button').disabled`)
})
await step('too few places for a veto: says how many are needed', async () => { await open('fresh&lang=en'); for (const i of [1, 2, 3]) await star(i); await mode('Favorites'); return ev(`(()=>{const b=document.querySelector('.veto-button');return b.disabled&&b.textContent.includes('needs 6 places')})()`) })

// Sharing the favorites list
let link = ''
await step('share the list: QR code on the screen and the link hold the same list', async () => {
  await click('.add-place-button', 'Add a place'); await type('.modal-card input[type=text]', '阿姨面馆 & Co'); await click('.modal-card [type=submit]')
  await click('.add-place-button', 'Share this list'); await see('.list-qr'); await click('.share-actions .btn-primary'); await poll('__shared.length===1')
  link = (await ev('__shared[0].text')).split('\n')[1]
  await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }); await wait(200); await p.shot('web-16-share-list')
  const qr = execFileSync('swift', [`${ROOT}/scripts/release/qr.swift`, `${OUT}/shots/web-16-share-list.png`], { encoding: 'utf8' }).trim()
  if (!link.startsWith(SITE + '/#list=') || !qr.includes(link)) throw new Error(`link ${link.slice(0, 60)}, QR ${qr.slice(0, 60)}`)
})
await step('the link does not give away my position', async () => { const text = Buffer.from(link.split('#list=')[1], 'base64url').toString(); if (/1\.28|103\.86/.test(text)) throw new Error(text); return text.includes('阿姨面馆 & Co') })
const openLink = async (code) => { await p.go(`${site.url}?fresh&lang=en#list=${code}`); await poll(`document.querySelectorAll('.legend-item').length>3`) }
await step('a friend opens the link: sees the places first, adds them, and spins the same list', async () => {
  await openLink(link.split('#list=')[1]); await see('.modal-card h2', '4 places shared with you'); await p.shot('web-17-received'); if ((await saved()).length) return false
  await click('.share-actions .btn-primary', 'Add to my favorites')
  if ((await names()).join() !== 'Google Place 1,Google Place 2,Google Place 3,阿姨面馆 & Co') throw new Error((await names()).join())
  return (await ev('location.hash')) === '' && !!(await spin())
})
await step('opening it again adds nothing twice; Cancel adds nothing', async () => {
  await p.go(`${site.url}?up=google#list=${link.split('#list=')[1]}`); await click('.share-actions .btn-primary'); if ((await saved()).length !== 4) return false
  await openLink(link.split('#list=')[1]); await click('.share-actions .link-button', 'Cancel'); return (await saved()).length === 0
})
await step('damaged or hostile links do nothing bad', async () => {
  const code = (rows) => Buffer.from(JSON.stringify(rows)).toString('base64url')
  for (const bad of ['x', '%%%', code({}), code([[1, 2]]), code([['a b', 'Bad id']])]) { await openLink(bad); if (await ev(`!!document.querySelector('.received-list')`)) throw new Error(`accepted ${bad}`) }
  await openLink(code([['g:abc', '<img src=x onerror=window.__hacked=1>'], ...Array.from({ length: 80 }, (_, i) => ['g:p' + i, 'P' + i])])); await see('.modal-card h2', '50 places')
  await click('.share-actions .btn-primary'); await wait(200); return !(await ev('window.__hacked')) && (await saved()).length === 50
})
await step('the largest QR code still scans; a longer list says to send the link', async () => {
  const list = (n) => ev(`localStorage.setItem('where2eat.favorites.v1',JSON.stringify(Array.from({length:${n}},(_,i)=>({id:'google-ChIJ'+String(i).padStart(23,'x'),googlePlaceId:'ChIJ'+String(i).padStart(23,'x'),name:'Restaurant number '+i,amenity:'restaurant',savedAt:Date.now()}))))`)
  await open('fresh&lang=en'); await list(15); await open('up=google'); await mode('Favorites'); await click('.add-place-button', 'Share this list'); await see('.list-qr'); await wait(200); await p.shot('web-18-big-qr')
  const qr = execFileSync('swift', [`${ROOT}/scripts/release/qr.swift`, `${OUT}/shots/web-18-big-qr.png`], { encoding: 'utf8' }); if (!qr.includes('#list=') || qr.length < 1000) throw new Error(`QR ${qr.length} long`)
  await list(40); await open('up=google'); await mode('Favorites'); await click('.add-place-button', 'Share this list'); await see('.modal-card', 'too long for a QR code'); return !(await ev(`!!document.querySelector('.list-qr')`))
})
}

ok(`no script errors on any screen (group ${group})`, !p.errors.length, p.errors)
p.close(); site.stop(); done()
