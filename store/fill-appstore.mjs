// Fills in the App Store Connect record for NomSpin from listing.json + screenshots/. Safe to run again.
// Needs an app record for the bundle ID (Apple only lets you create that on the website). It never submits for review.
// Usage: ASC_KEY_ID=... ASC_ISSUER_ID=... node store/fill-appstore.mjs
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const BUNDLE_ID = 'com.where2eat.roulette';
// App whose App Review contact details are reused, so they stay out of this public repo.
const CONTACT_FROM_BUNDLE = 'com.giftcreator.app';
const { ASC_KEY_ID, ASC_ISSUER_ID } = process.env;
if (!ASC_KEY_ID || !ASC_ISSUER_ID) throw new Error('Set ASC_KEY_ID and ASC_ISSUER_ID');
const key = createPrivateKey(readFileSync(`${homedir()}/.appstoreconnect/private_keys/AuthKey_${ASC_KEY_ID}.p8`));
const L = JSON.parse(readFileSync(new URL('listing.json', import.meta.url)));
for (const [field, max] of Object.entries({ name: 30, subtitle: 30, keywords: 100, promotionalText: 170, description: 4000, reviewNotes: 4000 }))
  if (L[field].length > max) throw new Error(`${field} is ${L[field].length} characters, max ${max}`);
if (process.argv.includes('--check')) { console.log('listing.json fits all limits'); process.exit(); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
  return `${head}.${sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
async function api(method, path, data) {
  const res = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json.errors?.map((e) => e.detail))}`);
  return json;
}
const patch = (type, id, attributes, relationships) => api('PATCH', `/v1/${type}/${id}`, { data: { type, id, attributes, relationships } });
const ref = (type, id) => ({ data: { type, id } });
let failed = 0;
async function step(name, fn) {
  try { console.log('ok  ', name, (await fn()) ?? ''); } catch (e) { failed++; console.log('FAIL', name, '-', e.message); }
}
const findApp = async (bundle) => (await api('GET', `/v1/apps?filter[bundleId]=${bundle}`)).data.find((a) => a.attributes.bundleId === bundle);

const app = await findApp(BUNDLE_ID);
if (!app) throw new Error(`No app record for ${BUNDLE_ID} yet: create it in App Store Connect first`);
const version = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=1`)).data[0];
const info = (await api('GET', `/v1/apps/${app.id}/appInfos`)).data[0];
const infoLoc = (await api('GET', `/v1/appInfos/${info.id}/appInfoLocalizations`)).data.find((l) => l.attributes.locale === 'en-US');
const verLoc = (await api('GET', `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data.find((l) => l.attributes.locale === 'en-US');

await step('name, subtitle, privacy URL', async () => { await patch('appInfoLocalizations', infoLoc.id, { name: L.name, subtitle: L.subtitle, privacyPolicyUrl: L.privacyPolicyUrl }); });
await step('description, keywords, URLs', async () => { await patch('appStoreVersionLocalizations', verLoc.id, { description: L.description, keywords: L.keywords, promotionalText: L.promotionalText, supportUrl: L.supportUrl, marketingUrl: L.marketingUrl }); });
await step('categories', async () => { await patch('appInfos', info.id, undefined, { primaryCategory: ref('appCategories', L.primaryCategory), secondaryCategory: ref('appCategories', L.secondaryCategory) }); });
await step('copyright, manual release', async () => { await patch('appStoreVersions', version.id, { copyright: L.copyright, releaseType: 'MANUAL' }); });
await step('content rights', async () => { await patch('apps', app.id, { contentRightsDeclaration: 'USES_THIRD_PARTY_CONTENT' }); });
await step('age rating', async () => {
  const none = ['sexualContentGraphicAndNudity', 'horrorOrFearThemes', 'violenceRealisticProlongedGraphicOrSadistic', 'matureOrSuggestiveThemes', 'violenceCartoonOrFantasy', 'medicalOrTreatmentInformation', 'alcoholTobaccoOrDrugUseOrReferences', 'gamblingSimulated', 'violenceRealistic', 'profanityOrCrudeHumor', 'contests', 'gunsOrOtherWeapons', 'sexualContentOrNudity'];
  const no = ['messagingAndChat', 'gambling', 'parentalControls', 'advertising', 'healthOrWellnessTopics', 'unrestrictedWebAccess', 'lootBox', 'ageAssurance', 'userGeneratedContent', 'socialMedia', 'socialMediaAgeRestricted', 'datingAndRelationships', 'sharedLocation'];
  await patch('ageRatingDeclarations', info.id, { ...Object.fromEntries(none.map((k) => [k, 'NONE'])), ...Object.fromEntries(no.map((k) => [k, false])) });
});
await step('App Review contact and notes', async () => {
  const source = await findApp(CONTACT_FROM_BUNDLE);
  const v = (await api('GET', `/v1/apps/${source.id}/appStoreVersions?limit=1`)).data[0];
  const { contactFirstName, contactLastName, contactPhone, contactEmail } = (await api('GET', `/v1/appStoreVersions/${v.id}/appStoreReviewDetail`)).data.attributes;
  const attributes = { contactFirstName, contactLastName, contactPhone, contactEmail, demoAccountRequired: false, notes: L.reviewNotes };
  const current = await api('GET', `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`).catch(() => null);
  if (current?.data) await patch('appStoreReviewDetails', current.data.id, attributes);
  else await api('POST', '/v1/appStoreReviewDetails', { data: { type: 'appStoreReviewDetails', attributes, relationships: { appStoreVersion: ref('appStoreVersions', version.id) } } });
});
await step('price: free', async () => {
  const points = await api('GET', `/v1/apps/${app.id}/appPricePoints?filter[territory]=USA&limit=200`);
  const free = points.data.find((p) => Number(p.attributes.customerPrice) === 0);
  await api('POST', '/v1/appPriceSchedules', {
    data: { type: 'appPriceSchedules', relationships: { app: ref('apps', app.id), baseTerritory: ref('territories', 'USA'), manualPrices: { data: [{ type: 'appPrices', id: '${free}' }] } } },
    included: [{ type: 'appPrices', id: '${free}', attributes: { startDate: null }, relationships: { appPricePoint: ref('appPricePoints', free.id) } }],
  });
});
await step('availability', async () => {
  const existing = await api('GET', `/v1/apps/${app.id}/appAvailabilityV2`).catch(() => null);
  if (existing?.data) return '(already set, left as is)';
  const all = (await api('GET', '/v1/territories?limit=200')).data.map((t) => t.id);
  // Mainland China needs an ICP filing, and Google services don't work there.
  const item = (t) => ({ type: 'territoryAvailabilities', id: `\${${t}}` });
  await api('POST', '/v2/appAvailabilities', {
    data: { type: 'appAvailabilities', attributes: { availableInNewTerritories: true }, relationships: { app: ref('apps', app.id), territoryAvailabilities: { data: all.map(item) } } },
    included: all.map((t) => ({ ...item(t), attributes: { available: t !== 'CHN' }, relationships: { territory: ref('territories', t) } })),
  });
  return `(${all.length - 1} countries and regions, not mainland China)`;
});
await step('screenshots', async () => {
  const dir = new URL('screenshots/', import.meta.url);
  const sets = (await api('GET', `/v1/appStoreVersionLocalizations/${verLoc.id}/appScreenshotSets`)).data;
  const set = sets.find((s) => s.attributes.screenshotDisplayType === 'APP_IPHONE_67')
    ?? (await api('POST', '/v1/appScreenshotSets', { data: { type: 'appScreenshotSets', attributes: { screenshotDisplayType: 'APP_IPHONE_67' }, relationships: { appStoreVersionLocalization: ref('appStoreVersionLocalizations', verLoc.id) } } })).data;
  const files = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  const md5 = (f) => createHash('md5').update(readFileSync(new URL(f, dir))).digest('hex');
  const live = (await api('GET', `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data;
  if (live.length === files.length && live.every((s, i) => s.attributes.sourceFileChecksum === md5(files[i]))) return '(unchanged)';
  for (const old of live) await api('DELETE', `/v1/appScreenshots/${old.id}`);
  for (const fileName of files) {
    const bytes = readFileSync(new URL(fileName, dir));
    const shot = (await api('POST', '/v1/appScreenshots', { data: { type: 'appScreenshots', attributes: { fileName, fileSize: bytes.length }, relationships: { appScreenshotSet: ref('appScreenshotSets', set.id) } } })).data;
    for (const op of shot.attributes.uploadOperations) {
      const res = await fetch(op.url, { method: op.method, headers: Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value])), body: bytes.subarray(op.offset, op.offset + op.length) });
      if (!res.ok) throw new Error(`${fileName}: upload ${res.status}`);
    }
    await patch('appScreenshots', shot.id, { uploaded: true, sourceFileChecksum: md5(fileName) });
  }
});
// iOS 27: the wide picture on top of the product page, and the one in the search results. Apple reviews them with the version.
for (const [type, fileName] of [['PRODUCT_PAGE_HEADER_ASSET', 'header.png'], ['APP_STORE_SEARCH_RESULTS_ASSET', 'search-results.png']])
  await step(`picture: ${fileName}`, async () => {
    const bytes = readFileSync(new URL(`creative/${fileName}`, import.meta.url));
    // The name carries the content, so a changed picture is uploaded again and an unchanged one isn't.
    const name = `${createHash('md5').update(bytes).digest('hex').slice(0, 8)}-${fileName}`;
    const placed = (await api('GET', `/v1/appStoreVersionLocalizations/${verLoc.id}/placements?limit=200&include=image`));
    const old = placed.data.filter((p) => p.attributes.placementType === type);
    if (old.some((p) => placed.included?.some((i) => i.id === p.relationships?.image?.data?.id && i.attributes.fileName === name))) return '(unchanged)';
    const library = (await api('GET', `/v1/apps/${app.id}/assetLibrary`)).data.id;
    const image = (await api('POST', '/v1/appAssetLibraryImages', { data: { type: 'appAssetLibraryImages', attributes: { category: 'CREATIVE_ASSETS', fileName: name, fileSize: bytes.length }, relationships: { assetLibrary: ref('appAssetLibraries', library) } } })).data;
    for (const op of image.attributes.uploadOperations) {
      const res = await fetch(op.url, { method: op.method, headers: Object.fromEntries((op.requestHeaders ?? []).map((h) => [h.name, h.value])), body: bytes.subarray(op.offset, op.offset + op.length) });
      if (!res.ok) throw new Error(`upload ${res.status}`);
    }
    await patch('appAssetLibraryImages', image.id, { uploaded: true });
    let state;
    for (let i = 0; i < 30; i++) {
      state = (await api('GET', `/v1/appAssetLibraryImages/${image.id}`)).data.attributes.state;
      if (!['AWAITING_UPLOAD', 'UPLOAD_COMPLETE'].includes(state)) break;
      await new Promise((r) => setTimeout(r, 3000));
    }
    for (const p of old) await api('DELETE', `/v1/appAssetLibraryPlacements/${p.id}`);
    await api('POST', '/v1/appAssetLibraryPlacements', { data: { type: 'appAssetLibraryPlacements', attributes: { placementType: type }, relationships: { appStoreVersionLocalization: ref('appStoreVersionLocalizations', verLoc.id), image: ref('appAssetLibraryImages', image.id) } } });
    return `(${state})`;
  });
await step('attach newest build', async () => {
  const build = (await api('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=1`)).data[0];
  if (!build) throw new Error('no build uploaded yet');
  if (build.attributes.processingState !== 'VALID') throw new Error(`build ${build.attributes.version} is ${build.attributes.processingState}; run again in a few minutes`);
  await api('PATCH', `/v1/appStoreVersions/${version.id}/relationships/build`, ref('builds', build.id));
  return `(build ${build.attributes.version})`;
});
console.log(failed ? `${failed} step(s) failed` : 'All done');
process.exitCode = failed ? 1 : 0;
