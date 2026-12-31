// Is App Store Connect ready for review? Read-only. BUILD=<number> to expect a certain build (default: the project's).
import fs from 'node:fs'
import { APP_ID, LIVE_BRANCH, ROOT, SITE, asc, git, reporter } from './lib.mjs'

const { ok, warn, step, done } = reporter('store')
const pbx = fs.readFileSync(`${ROOT}/ios/App/App.xcodeproj/project.pbxproj`, 'utf8')
const version = /MARKETING_VERSION = ([\d.]+)/.exec(pbx)[1]
const build = process.env.BUILD ?? /CURRENT_PROJECT_VERSION = (\d+)/.exec(pbx)[1]

ok('all changes committed and pushed', !git('status', '--porcelain') && git('rev-parse', 'HEAD') === git('ls-remote', 'origin', `refs/heads/${LIVE_BRANCH}`).split('\t')[0], 'commit and push first')

const versions = await asc(`/v1/apps/${APP_ID}/appStoreVersions?include=build&limit=10`)
const v = versions.data.find((x) => x.attributes.versionString === version)
if (!ok(`version ${version} exists in App Store Connect and can be submitted`, v && ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'].includes(v.attributes.appStoreState), v?.attributes.appStoreState ?? 'create the version')) done()
await step(`build ${build} is processed and usable`, async () => {
  const b = (await asc(`/v1/builds?filter[app]=${APP_ID}&filter[version]=${build}`)).data[0]
  if (!b || b.attributes.processingState !== 'VALID' || b.attributes.expired) throw new Error(b?.attributes.processingState ?? 'not uploaded')
  if (b.attributes.usesNonExemptEncryption !== false) throw new Error('export compliance not answered')
})
const chosen = versions.included?.find((x) => x.type === 'builds' && x.id === v.relationships.build?.data?.id)?.attributes.version
ok(`build ${build} is the one chosen for ${version}`, chosen === build, `chosen now: ${chosen ?? 'none'}`)
warn('after approval', v.attributes.releaseType === 'AFTER_APPROVAL' ? 'goes on sale AUTOMATICALLY' : `release: ${v.attributes.releaseType}`)

const firstRelease = !versions.data.some((x) => ['READY_FOR_SALE', 'REPLACED_WITH_NEW_VERSION'].includes(x.attributes.appStoreState))
const primary = (await asc(`/v1/apps/${APP_ID}`)).data.attributes.primaryLocale
for (const l of (await asc(`/v1/appStoreVersions/${v.id}/appStoreVersionLocalizations`)).data) {
  const a = l.attributes
  const missing = ['description', 'keywords', 'supportUrl', ...(firstRelease ? [] : ['whatsNew'])].filter((k) => !a[k])
  const sets = (await asc(`/v1/appStoreVersionLocalizations/${l.id}/appScreenshotSets?include=appScreenshots`)).data
  const phone = sets.find((s) => s.attributes.screenshotDisplayType === 'APP_IPHONE_67')?.relationships.appScreenshots.meta?.paging.total ?? 0
  ok(`${a.locale}: text and iPhone screenshots`, !missing.length && (phone > 0 || a.locale !== primary), { missing, phone })
  const art = (await asc(`/v1/appStoreVersionLocalizations/${l.id}/placements?limit=200`)).data.map((p) => p.attributes)
  for (const [type, name] of [['PRODUCT_PAGE_HEADER_ASSET', 'header picture'], ['APP_STORE_SEARCH_RESULTS_ASSET', 'search results picture']]) {
    const x = art.find((p) => p.placementType === type)
    ok(`${a.locale}: ${name}`, x && !/FAIL|REJECT/.test(x.state), x ?? 'none')
  }
  if (!phone && a.locale !== primary) warn(`${a.locale} has no screenshots of its own`, `the App Store shows the ${primary} ones`)
}
await step('review contact and notes', async () => { const r = (await asc(`/v1/appStoreVersions/${v.id}/appStoreReviewDetail`)).data.attributes; if (!r.contactPhone || !r.contactEmail || !r.notes) throw new Error('contact or notes missing') })
await step('age rating, category, privacy policy', async () => {
  const i = await asc(`/v1/apps/${APP_ID}/appInfos?include=appInfoLocalizations,primaryCategory`)
  const info = i.data.find((x) => x.attributes.state === 'PREPARE_FOR_SUBMISSION') ?? i.data[0]
  if (!info.attributes.appStoreAgeRating) throw new Error('no age rating')
  if (!info.relationships.primaryCategory.data) throw new Error('no category')
  const none = i.included.filter((x) => x.type === 'appInfoLocalizations' && !x.attributes.privacyPolicyUrl).map((x) => x.attributes.locale)
  if (none.length) throw new Error(`no privacy policy URL: ${none}`)
})
await step('the owner can test it in TestFlight', async () => {
  const groups = (await asc(`/v1/apps/${APP_ID}/betaGroups`)).data.filter((g) => g.attributes.hasAccessToAllBuilds)
  const people = await Promise.all(groups.map((g) => asc(`/v1/betaGroups/${g.id}/betaTesters`)))
  if (!people.some((x) => x.data.length)) throw new Error('no tester group with all builds: TestFlight shows nothing')
})
await step('free, and on sale in at least one country', async () => {
  const price = await asc(`/v1/appPriceSchedules/${APP_ID}/manualPrices?include=appPricePoint`)
  if (!price.included?.every((x) => Number(x.attributes.customerPrice) === 0)) throw new Error('price is not free')
  await asc(`/v1/apps/${APP_ID}/appAvailabilityV2`)
})
if (firstRelease) warn('first release', 'App Privacy answers can only be seen on the website: check they are published')
ok('website and privacy page open', (await Promise.all(['/', '/privacy'].map((p) => fetch(SITE + p)))).every((r) => r.ok))
done()
