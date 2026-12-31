import { createContext, useContext } from 'react';
import type { Language, PlaceType, Restaurant, SortMode } from './types';

export const LANGUAGE_LABELS: Record<Language, string> = {
  en: 'English',
  zh: '中文',
};

/** BCP 47 tags sent to Google / OSM / the <html lang> attribute. */
export const LANGUAGE_TAGS: Record<Language, string> = {
  en: 'en',
  zh: 'zh-CN',
};

/** Picks Chinese for visitors whose browser prefers it, English otherwise. */
export function detectLanguage(): Language {
  try {
    const prefs = navigator.languages?.length ? navigator.languages : [navigator.language];
    return prefs.some((l) => l?.toLowerCase().startsWith('zh')) ? 'zh' : 'en';
  } catch {
    return 'en';
  }
}

const en = {
  tagline: (radius: number, group: number, budget: number) =>
    `Spin to pick where your group eats — within ${radius}m, for ${group} people, ~$${budget}/person.`,
  refreshList: 'Refresh list',
  savedList: (date: string) => `List saved ${date}.`,
  placesFound: (n: number) => `${n} ${n === 1 ? 'place matches' : 'places match'} your settings.`,
  placesOnWheel: 'Places on the wheel',
  fewerPlaces: 'Fewer places',
  morePlaces: 'More places',
  settings: 'Settings',
  lastKnown: 'Last known:',
  findingLocation: 'Finding your location…',
  tryAgain: 'Try again',
  geo: {
    unsupported: 'Geolocation is not supported by this browser.',
    denied: 'Location permission was denied.',
    unavailable: 'Unable to get your location.',
    timeout: 'Finding your location took too long.',
  },
  usingSavedLocation: "Using your last known location since a fresh fix isn't available.",
  usingDemoLocation: "Using a demo location since yours isn't available.",
  findingPlaces: 'Finding nearby places…',
  viaApple: "Google isn't working right now, so these places come from Apple Maps, without ratings or opening hours.",
  viaProxy: "Fetched live data via a backup connection (your network couldn't reach it directly).",
  viaBackup:
    'The main map data source was unreachable — showing real nearby places from a backup source instead (results may be less complete).',
  usingMock: "Couldn't reach live map data right now — showing demo restaurants so you can still try the spin.",
  noneFound: (radius: number) => `No restaurants found on the map within ${radius}m.`,
  tryBiggerRadius: 'Try a bigger radius',

  spin: 'SPIN',
  spinning: 'Spinning…',

  legendEmpty: 'No places found in range yet.',
  removeFromWheel: 'Remove from wheel',
  removeNamed: (name: string) => `Remove ${name} from the wheel`,

  notIncluded: (n: number) => `Not included in this spin (${n})`,
  include: 'Include',
  addBack: 'Add back to the wheel',

  winnerKicker: "🎉 Tonight's pick",
  away: (distance: string) => `${distance} away`,
  demoData: 'demo data',
  forGroup: (group: number, budget: number) =>
    `For ${group} ${group === 1 ? 'person' : 'people'} · ~$${budget}/person`,
  openInGoogleMaps: 'Open in Google Maps',
  openInAppleMaps: 'Open in Apple Maps',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  respinExcluding: '🔁 Respin (exclude this)',
  spinAgain: '🔄 Spin again',
  share: '📤 Share',
  shareText: (name: string) => `Tonight we're eating at ${name}! 🎡`,
  privacy: 'Privacy',

  wheelSource: "What to spin",
  nearby: "Nearby",
  favorites: "Favorites",
  favoritesEmpty: "No favorites yet. Tap ☆ next to a place to save it, or add your own below.",
  addedByYou: "Added by you",
  saveFavorite: "Save",
  saved: "Saved",
  addPlace: "Add a place",
  addPlaceHint: "Missing from the list? Add it here and it's saved to your favorites.",
  placeName: "Name",
  placeNameExample: "e.g. Auntie May's Noodles",
  placeAddress: "Address or note (optional)",
  nearMeNow: "It's near me now, so add it to the Nearby wheel too",
  add: "Add",
  close: "Close",
  shareTitle: "Share your pick",
  sendPicture: "Send picture with QR code",
  sendText: "Send as text with link",
  shareInvite: "Picked with NomSpin. Can't decide where to eat? Spin here:",
  shareCardKicker: "WE'RE EATING AT",
  shareCardInvite: "Can't decide where to eat? Scan and spin!",
  shareFailed: "Sharing didn't work. Please try again.",
  copied: "Copied. Paste it into any app.",
  confirmDelete: (name: string) => `Delete "${name}"?`,
  favoriteNamed: (name: string) => `Favorite: ${name}`,

  mapLabel: 'Map of nearby places',
  youAreHere: 'You are here',
  searchCenter: 'Search center',
  mapKeyRejected:
    'Google Maps rejected the API key (check its HTTP referrer restrictions and that billing is enabled).',

  settingsTitle: 'Spin Settings',
  language: 'Language',
  searchRadius: 'Search radius:',
  budgetPerPerson: 'Budget per person ($)',
  groupSize: 'Group size',
  budgetHint:
    "Budget and group size are shown alongside your results as a reminder for the group — most map data doesn't reliably expose price levels, so this doesn't filter results yet.",
  placeTypes: 'Place types',
  wheelPicks: 'Wheel picks',
  sortModes: { mix: 'Surprise mix', nearest: 'Nearest', rating: 'Highest rated' } as Record<SortMode, string>,
  wheelPicksHint: 'When more places match than fit on the wheel, these go on first. Surprise mix picks from the whole radius and changes each time you open the app.',
  ratingHint: ' Places without a rating just fall back to nearest.',
  cuisineFilter: 'Cuisine filter (optional)',
  cancel: 'Cancel',
  save: 'Save',

  placeTypeLabels: {
    restaurant: 'Restaurant',
    fast_food: 'Fast Food',
    cafe: 'Cafe',
    pub: 'Bar / Pub',
    food_court: 'Food Court',
  } as Record<PlaceType, string>,
  foodCourtStalls: (n: number) => `${n} stalls`,

  leaveOut: 'Leave out',
  openNow: 'Places that are closed now',
  hideVenues: 'Hotels, malls and other venues',
  openNowHint: 'Goes by usual opening hours, so check on public holidays. Places with unknown hours stay on the wheel.',
  skipRecent: 'Skip recent winners',
  skipDays: (days: number) => (days === 0 ? 'Off' : `${days} days`),
  skipped: (n: number) => `Picked recently, so skipped (${n})`,
  groupVeto: '🙅 Group veto',
  vetoNeeds: (places: number) => `Group veto needs ${places} places`,
  vetoTurn: (turn: number, people: number) => `Person ${turn} of ${people}: take one off`,
  vetoPass: 'Pass',
  vetoStop: 'Stop',
  vetoUndo: 'Undo',
  vetoDone: (n: number) => `${n} vetoed. Ready to spin!`,
  veto: 'Veto',
  vetoNamed: (name: string) => `Veto ${name}`,
  favoritesOnWheel: (n: number, all: number) => `${n} of your ${all} ${all === 1 ? 'favorite' : 'favorites'} ${n === 1 ? 'is' : 'are'} on the wheel.`,
  favoritesNoneMatch: 'None of your favorites match your settings here. See below why, or change the settings.',
  leftOutTitle: (n: number) => `Favorites left out by your settings (${n})`,
  furtherThan: (radius: number) => `more than ${radius} m away`,
  leftOutReasons: {
    type: 'place type is off',
    cuisine: 'other cuisine',
    venue: 'hotel, mall or venue',
    closed: 'closed now',
  },
  shareList: '📤 Share this list',
  shareListTitle: (n: number) => `Share ${n} ${n === 1 ? 'favorite' : 'favorites'}`,
  shareListHint: 'Let others scan this with their phone camera, or send the link. Then you all have the same list.',
  shareListTooLong: 'This list is too long for a QR code. Send the link instead.',
  sendLink: 'Send link',
  shareListText: (n: number) => `My ${n} ${n === 1 ? 'place' : 'places'} to eat on NomSpin. Open to add and spin:`,
  receivedTitle: (n: number) => `${n} ${n === 1 ? 'place' : 'places'} shared with you`,
  receivedAdd: 'Add to my favorites',
  openInApp: 'Open in the NomSpin app',
};

export type Translations = typeof en;

const zh: Translations = {
  tagline: (radius, group, budget) => `转动转盘，决定大家去哪吃 — ${radius} 米内，${group} 人，每人约 $${budget}。`,
  refreshList: '刷新列表',
  savedList: (date) => `列表保存于 ${date}。`,
  placesFound: (n) => `符合设置的地点：${n} 个。`,
  placesOnWheel: '转盘地点数',
  fewerPlaces: '减少地点',
  morePlaces: '增加地点',
  settings: '设置',
  lastKnown: '上次位置：',
  findingLocation: '正在获取你的位置…',
  tryAgain: '重试',
  geo: {
    unsupported: '此浏览器不支持定位。',
    denied: '位置权限被拒绝。',
    unavailable: '无法获取你的位置。',
    timeout: '获取位置超时。',
  },
  usingSavedLocation: '暂时无法获取最新位置，正在使用你上次的位置。',
  usingDemoLocation: '无法获取你的位置，正在使用演示位置。',
  findingPlaces: '正在查找附近的餐厅…',
  viaApple: 'Google 暂时无法使用，这些地点来自 Apple 地图，没有评分和营业时间。',
  viaProxy: '已通过备用连接获取实时数据（你的网络无法直接访问）。',
  viaBackup: '主要地图数据源无法访问 — 正在显示备用数据源中的附近餐厅（结果可能不完整）。',
  usingMock: '暂时无法获取实时地图数据 — 正在显示演示餐厅，你仍然可以试转一下。',
  noneFound: (radius) => `${radius} 米内没有找到餐厅。`,
  tryBiggerRadius: '扩大搜索范围',

  spin: '开转',
  spinning: '转动中…',

  legendEmpty: '范围内暂时没有找到地点。',
  removeFromWheel: '从转盘移除',
  removeNamed: (name) => `将 ${name} 从转盘移除`,

  notIncluded: (n) => `未加入本次转盘（${n}）`,
  include: '加回',
  addBack: '重新加入转盘',

  winnerKicker: '🎉 今晚就吃这家',
  away: (distance) => `距离 ${distance}`,
  demoData: '演示数据',
  forGroup: (group, budget) => `${group} 人 · 每人约 $${budget}`,
  openInGoogleMaps: '在 Google 地图中打开',
  openInAppleMaps: '在 Apple 地图中打开',
  zoomIn: '放大',
  zoomOut: '缩小',
  respinExcluding: '🔁 换一家（排除这家）',
  spinAgain: '🔄 再转一次',
  share: '📤 分享',
  shareText: (name) => `今晚就吃 ${name}！🎡`,
  privacy: '隐私政策',

  wheelSource: "转盘内容",
  nearby: "附近",
  favorites: "收藏",
  favoritesEmpty: "还没有收藏。点地点旁边的 ☆ 即可收藏，或在下方自己添加。",
  addedByYou: "自己添加",
  saveFavorite: "收藏",
  saved: "已收藏",
  addPlace: "添加地点",
  addPlaceHint: "列表里没有？在这里添加，会自动加入收藏。",
  placeName: "名称",
  placeNameExample: "例如：阿姨面馆",
  placeAddress: "地址或备注（可选）",
  nearMeNow: "就在我附近，同时加入“附近”转盘",
  add: "添加",
  close: "关闭",
  shareTitle: "分享你的选择",
  sendPicture: "发送带二维码的图片",
  sendText: "发送文字和链接",
  shareInvite: "由 NomSpin 选出。不知道吃什么？来转一转：",
  shareCardKicker: "我们去吃",
  shareCardInvite: "不知道吃什么？扫码转一转！",
  shareFailed: "分享失败，请重试。",
  copied: "已复制，可粘贴到任意应用。",
  confirmDelete: (name) => `删除“${name}”？`,
  favoriteNamed: (name) => `收藏 ${name}`,

  mapLabel: '附近地点地图',
  youAreHere: '你在这里',
  searchCenter: '搜索中心',
  mapKeyRejected: 'Google 地图拒绝了 API 密钥（请检查 HTTP 引荐来源限制及是否已启用结算）。',

  settingsTitle: '转盘设置',
  language: '语言',
  searchRadius: '搜索范围：',
  budgetPerPerson: '每人预算 ($)',
  groupSize: '人数',
  budgetHint: '预算和人数会和结果一起显示，方便大家参考 — 大多数地图数据没有可靠的价格信息，所以暂时不会按此筛选。',
  placeTypes: '地点类型',
  wheelPicks: '转盘优先',
  sortModes: { mix: '随机搭配', nearest: '最近', rating: '评分最高' },
  wheelPicksHint: '符合条件的地点多于转盘数量时，优先显示这些。“随机搭配”会从整个范围内挑选，每次打开应用都不同。',
  ratingHint: '没有评分的地点会按距离排序。',
  cuisineFilter: '菜系筛选（可选）',
  cancel: '取消',
  save: '保存',

  placeTypeLabels: {
    restaurant: '餐厅',
    fast_food: '快餐',
    cafe: '咖啡馆',
    pub: '酒吧',
    food_court: '美食广场',
  },
  foodCourtStalls: (n) => `${n} 个摊位`,

  leaveOut: '不显示',
  openNow: '现在不营业的地点',
  hideVenues: '酒店、商场等场所',
  openNowHint: '按平时营业时间判断，节假日请先确认。营业时间未知的地点会保留。',
  skipRecent: '跳过最近选中的',
  skipDays: (days) => (days === 0 ? '关闭' : `${days} 天`),
  skipped: (n) => `最近选过，已跳过（${n}）`,
  groupVeto: '🙅 集体否决',
  vetoNeeds: (places) => `集体否决需要 ${places} 个地点`,
  vetoTurn: (turn, people) => `第 ${turn} 人（共 ${people} 人）：去掉一个`,
  vetoPass: '跳过',
  vetoStop: '结束',
  vetoUndo: '撤销',
  vetoDone: (n) => `已否决 ${n} 个，可以开转！`,
  veto: '否决',
  vetoNamed: (name) => `否决 ${name}`,
  favoritesOnWheel: (n, all) => `${all} 个收藏中有 ${n} 个在转盘上。`,
  favoritesNoneMatch: '这里没有符合设置的收藏。原因见下方，也可以更改设置。',
  leftOutTitle: (n) => `因设置未加入的收藏（${n}）`,
  furtherThan: (radius) => `超过 ${radius} 米`,
  leftOutReasons: {
    type: '此地点类型已关闭',
    cuisine: '其他菜系',
    venue: '酒店、商场等场所',
    closed: '现在已打烊',
  },
  shareList: '📤 分享这个列表',
  shareListTitle: (n) => `分享 ${n} 个收藏`,
  shareListHint: '让朋友用手机相机扫码，或发送链接，大家就有同样的列表。',
  shareListTooLong: '列表太长，无法生成二维码，请发送链接。',
  sendLink: '发送链接',
  shareListText: (n) => `我在 NomSpin 收藏的 ${n} 个吃饭地点，打开即可添加并开转：`,
  receivedTitle: (n) => `收到 ${n} 个分享的地点`,
  receivedAdd: '加入我的收藏',
  openInApp: '在 NomSpin 应用中打开',
};

export const TRANSLATIONS: Record<Language, Translations> = { en, zh };

/** A place's name as shown in the UI (adds the stall count to merged food courts). */
export function placeName(r: Restaurant, t: Translations): string {
  return r.stallCount ? `${r.name} (${t.foodCourtStalls(r.stallCount)})` : r.name;
}

const I18nContext = createContext<Translations>(en);
export const I18nProvider = I18nContext.Provider;

export function useT(): Translations {
  return useContext(I18nContext);
}
