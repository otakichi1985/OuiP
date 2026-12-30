'use strict';
export type {};
import type { Diagram, Entry, Organization, Story, World } from "../types/models.ts";
// 概要紹介スライド（連番 PNG）の純粋ロジック。DOM・Electron 非依存で node:test から検証できる。
const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const CharacterStats = require('../renderer/character-stats.ts') as {
  blockList(input: unknown): unknown[];
  renderDetail(stats: unknown): string;
  renderCardColumn(stats: unknown, view: string, max?: number): string;
};
const ImageCrop = require('../renderer/image-crop.ts') as { get(entry: unknown, surface: string): { x: number; y: number; zoom: number }; style(crop: unknown): string };
const ImageSet = require('../renderer/image-set.ts') as { iconSource(entry: unknown): string | null };
const StatusModel = require('../renderer/status-model.ts') as {
  resolve(entry: unknown, world: unknown, opts?: { surface?: string }): { blocks: unknown[] };
};
const CharacterUnits = require('../renderer/character-units.ts') as { format(value: unknown, key: string, unit: unknown): string };
const TimelineModel = require('../renderer/timeline-model.ts') as {
  settings(input: unknown): { yearPosition: string; order: string[]; sortMode: string };
  groups(entries: Entry[], order: string[]): { entries: Entry[] }[];
  yearOrder(entries: Entry[], order: string[], sortMode: string): string[];
  yearNumber(entry: unknown): number | null;
  yearText(entry: unknown, calendar: string): string;
};
const DiagramModel = require('../renderer/diagram-model.ts') as {
  normalize(input: unknown): { items: { id: string; kind?: string; ref: string; text?: string }[]; links: { a: string; b: string; direction?: string; text?: string }[] };
  normalizeTemplates(input: unknown): unknown;
};
const { freeDiagram, canvasDiagram, legacyDiagram, mapDiagram } = require('./site-diagrams.ts') as {
  freeDiagram(graph: unknown): string;
  canvasDiagram(graph: unknown, refs: Record<string, unknown>, templates: unknown): string;
  legacyDiagram(graph: Diagram, entries: Entry[], organizations: Organization[]): string;
  mapDiagram(map: Diagram, entries: Entry[]): string;
};
type Rec = Record<string, unknown>;
type SlideState = { world?: Partial<World> & Rec; entries?: Entry[]; stories?: Story[] };
type Block = { setId: string | null; setName: string; block: Rec };
type Resolve = (value: string) => string | null;
type SlideOptions = ReturnType<typeof normalizeOptions>;

const SIZES = Object.freeze({
  portrait: Object.freeze({ width: 1080, height: 1350, label: '縦長（4:5）' }),
  square: Object.freeze({ width: 1080, height: 1080, label: '正方形（1:1）' }),
  landscape: Object.freeze({ width: 1600, height: 900, label: '横長（16:9）' }),
});

const CHAPTER_TYPES = Object.freeze([
  Object.freeze({ key: 'cover', label: '表紙・概要', defaultOn: true }),
  Object.freeze({ key: 'roster', label: '人物（名鑑）', defaultOn: true }),
  Object.freeze({ key: 'pickup', label: '人物（個別ピックアップ）', defaultOn: false }),
  Object.freeze({ key: 'organizations', label: '組織', defaultOn: true }),
  Object.freeze({ key: 'graphs', label: '関係図', defaultOn: true }),
  Object.freeze({ key: 'maps', label: '地図', defaultOn: true }),
  Object.freeze({ key: 'timeline', label: '年表', defaultOn: true }),
  Object.freeze({ key: 'terms', label: '用語・場所', defaultOn: true }),
  Object.freeze({ key: 'stories', label: '小説・プロット（あらすじのみ）', defaultOn: false }),
]);

const CHAPTER_KEYS = new Set<string>(CHAPTER_TYPES.map(c => c.key));
const GROUPING_MODES = new Set(['tag', 'organization', 'order']);
const HERO_STATS_FORMATS = new Set(['auto', 'bars', 'radar']);

function availableStatusSets(state: SlideState): { id: string; name: string }[] {
  if (state?.world?.statusEnabled === false) return [];
  return list<Rec>(state?.world?.statusConcepts)
    .filter(s => list(s?.items).length > 0 && nonblank(s?.id))
    .map(s => ({ id: String(s.id), name: String(s.name || 'ステータス') }));
}

function hasCharacterStats(state: SlideState): boolean {
  if (state?.world?.statusEnabled === false) return false;
  if (availableStatusSets(state).length > 0) return true;
  return orderedEntries(state, '人物').some(e => e?.statusHidden !== true && CharacterStats.blockList(e?.stats).length > 0);
}
const fieldNumber = (no: number): string => 'A' + no;
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, c => ESCAPES[c]!);
const list = <T = unknown>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];
const nonblank = (value: unknown): boolean => String(value ?? '').trim() !== '';
const fail = (message: string): never => { throw new Error('概要スライド: ' + message); };
const { fontFacesCSS } = require('./export-font.ts') as { fontFacesCSS(): string };
const styles = fontFacesCSS() + '\n' + fs.readFileSync(path.join(__dirname, 'slides.css'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, '../renderer/character-stats.css'), 'utf8');

function clipText(value: unknown, maxChars: number): string {
  const s = String(value ?? '').trim().replace(/\r\n?/g, '\n');
  const chars = [...s];
  if (chars.length <= maxChars) return s;
  return chars.slice(0, Math.max(1, maxChars - 1)).join('') + '…';
}

function orderedEntries(state: SlideState, kind?: string): Entry[] {
  const entries = list<Entry>(state?.entries).filter(e => !kind || e.kind === kind);
  const order = list<string>(state?.world?.order);
  if (!order.length) return entries;
  const pos = new Map(order.map((id, i) => [id, i]));
  return entries.slice().sort((a, b) => (pos.get(a.id) ?? 999999) - (pos.get(b.id) ?? 999999));
}

function availableCharacterTags(state: SlideState): string[] {
  const people = orderedEntries(state, '人物');
  const attrKeys = list<Rec>(state?.world?.attributes).map(a => String(a.id || '').trim()).filter(Boolean);
  const seen = new Set(attrKeys);
  const keys = [...attrKeys];
  for (const p of people) {
    for (const k of Object.keys(p.tags || {})) {
      if (k && !seen.has(k)) { seen.add(k); keys.push(k); }
    }
  }
  return keys;
}

function defaultRosterGrouping(state: SlideState): { grouping: string; tag: string } {
  const people = orderedEntries(state, '人物');
  const orgs = list<Rec>(state?.world?.organizations);
  const tagCounts = new Map<string, number>();
  for (const p of people) {
    for (const [k, vals] of Object.entries(p.tags || {})) {
      if (list(vals).some(nonblank)) tagCounts.set(k, (tagCounts.get(k) || 0) + 1);
    }
  }
  if ((tagCounts.get('所属') || 0) > 0) return { grouping: 'tag', tag: '所属' };
  const attrs = list<Rec>(state?.world?.attributes).map(a => String(a.id)).filter(k => (tagCounts.get(k) || 0) > 0);
  if (attrs.length) return { grouping: 'tag', tag: attrs[0]! };
  const anyTag = [...tagCounts.keys()][0];
  if (anyTag) return { grouping: 'tag', tag: anyTag };
  if (orgs.length) return { grouping: 'organization', tag: '' };
  return { grouping: 'order', tag: '' };
}

function chapterAvailability(state: SlideState): Record<string, number> {
  const entries = list<Entry>(state?.entries);
  const world: Rec = (state?.world || {}) as Rec;
  return {
    cover: 1,
    roster: entries.filter(e => e.kind === '人物').length,
    pickup: entries.filter(e => e.kind === '人物').length,
    organizations: list(world.organizations).length,
    graphs: list(world.graphs).length,
    maps: list(world.maps).length,
    timeline: entries.filter(e => e.kind === '出来事').length,
    terms: entries.filter(e => e.kind === '用語' || e.kind === '場所').length,
    stories: list(state?.stories).length,
  };
}

function chapterMeta(state: SlideState): { key: string; label: string; defaultOn: boolean; count: number }[] {
  const avail = chapterAvailability(state);
  return CHAPTER_TYPES.map(c => ({ key: c.key, label: c.label, defaultOn: c.defaultOn, count: avail[c.key] || 0 }));
}

function defaultOptions(state: SlideState = {}) {
  const avail = chapterAvailability(state);
  const rosterDef = defaultRosterGrouping(state);
  return {
    size: 'portrait',
    chapters: CHAPTER_TYPES.map(c => ({
      key: c.key,
      enabled: c.key === 'cover' ? true : (c.defaultOn && (avail[c.key] || 0) > 0),
    })),
    rosterGrouping: rosterDef.grouping,
    rosterTag: rosterDef.tag,
    rosterImage: true,
    rosterTags: true,
    rosterStats: true,
    pickupIds: [] as string[],
    pickupHeroStats: 'auto',
    pickupHeroStatsFormat: 'auto',
    author: String(state?.world?.author || '').trim(),
    showPageNumber: true,
    showOpenNumbers: true,
    credit: true,
  };
}

function normalizeOptions(state: SlideState = {}, input: Rec = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('選んだ内容が不正です');
  const def = defaultOptions(state);
  const size = String(input.size ?? def.size);
  if (!Object.hasOwn(SIZES, size)) fail('縦横比が不正です');

  let chapters: { key: string; enabled: boolean }[];
  if (input.chapters === undefined) {
    chapters = def.chapters.map(c => ({ ...c }));
  } else {
    if (!Array.isArray(input.chapters)) fail('章の指定が不正です');
    const seen = new Set<string>();
    chapters = [];
    for (const raw of input.chapters as unknown[]) {
      const item = raw as Rec;
      if (!item || typeof item !== 'object' || Array.isArray(item)) fail('章の指定が不正です');
      const key = String(item.key || '');
      if (!CHAPTER_KEYS.has(key)) fail('未対応の章です: ' + key);
      if (seen.has(key)) fail('章が重複しています: ' + key);
      seen.add(key);
      chapters.push({ key, enabled: !!item.enabled });
    }
    for (const c of CHAPTER_TYPES) {
      if (!seen.has(c.key)) chapters.push({ key: c.key, enabled: false });
    }
  }

  const rosterGrouping = String(input.rosterGrouping ?? def.rosterGrouping);
  if (!GROUPING_MODES.has(rosterGrouping)) fail('人物のまとめ方が不正です');

  const knownTags = new Set(availableCharacterTags(state));
  const rawTag = input.rosterTag === undefined ? def.rosterTag : input.rosterTag;
  if (typeof rawTag !== 'string' || rawTag.length > 200) fail('束ねるタグが不正です');
  const rosterTag = String(rawTag).trim();
  if (rosterGrouping === 'tag' && rosterTag && !knownTags.has(rosterTag)) fail('指定されたタグが見つかりません');

  const peopleIds = new Set(orderedEntries(state, '人物').map(e => e.id));
  const rawPickup = input.pickupIds === undefined ? def.pickupIds : input.pickupIds;
  if (!Array.isArray(rawPickup)) fail('個別ピックアップの人物指定が不正です');
  const pickupIds: string[] = [];
  const seenPickup = new Set<string>();
  for (const rawId of rawPickup as unknown[]) {
    const id = String(rawId || '');
    if (!peopleIds.has(id)) fail('個別ピックアップの人物が見つかりません');
    if (!seenPickup.has(id)) { seenPickup.add(id); pickupIds.push(id); }
  }

  const knownSetIds = new Set(availableStatusSets(state).map(s => s.id));
  const rawHeroStats = input.pickupHeroStats === undefined ? def.pickupHeroStats : input.pickupHeroStats;
  const pickupHeroStats = String(rawHeroStats || 'auto');
  if (pickupHeroStats !== 'auto' && pickupHeroStats !== 'none' && !knownSetIds.has(pickupHeroStats)) {
    fail('画像横に出すステータスが見つかりません');
  }
  const pickupHeroStatsFormat = input.pickupHeroStatsFormat === undefined ? def.pickupHeroStatsFormat : String(input.pickupHeroStatsFormat || 'auto');
  if (!HERO_STATS_FORMATS.has(pickupHeroStatsFormat)) fail('画像横ステータスの表示形式が不正です');

  const author = String(input.author === undefined ? def.author : input.author ?? '').trim();
  if (author.length > 200) fail('作者名は200文字以内にしてください');

  return {
    size,
    chapters,
    rosterGrouping,
    rosterTag,
    rosterImage: input.rosterImage === undefined ? def.rosterImage : !!input.rosterImage,
    rosterTags: input.rosterTags === undefined ? def.rosterTags : !!input.rosterTags,
    rosterStats: input.rosterStats === undefined ? def.rosterStats : !!input.rosterStats,
    pickupIds,
    pickupHeroStats,
    pickupHeroStatsFormat,
    author,
    showPageNumber: input.showPageNumber === undefined ? def.showPageNumber : !!input.showPageNumber,
    showOpenNumbers: input.showOpenNumbers === undefined ? def.showOpenNumbers : !!input.showOpenNumbers,
    credit: input.credit === undefined ? def.credit : !!input.credit,
  };
}

function collectOpenNumbers(entries: Entry[]): number[] {
  const nums: number[] = [];
  for (const e of entries) {
    for (const f of list<Entry['fields'][number]>(e.fields)) {
      if (f.open && Number.isFinite(f.no)) nums.push(Number(f.no));
    }
  }
  return [...new Set(nums)].sort((a, b) => a - b);
}

function formatOpenRange(nums: number[]): string {
  if (!nums.length) return '';
  if (nums.length === 1) return fieldNumber(nums[0]!);
  if (nums.length <= 3) return nums.map(fieldNumber).join('・');
  return `${fieldNumber(nums[0]!)}〜${fieldNumber(nums.at(-1)!)}（計${nums.length}件）`;
}

function entryOpenNumbers(entry: Entry): string[] {
  return list<Entry['fields'][number]>(entry.fields).filter(f => f.open && Number.isFinite(f.no)).map(f => fieldNumber(f.no!));
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function groupPeople(state: SlideState, people: Entry[], o: SlideOptions): { title: string; people: Entry[] }[] {
  if (!people.length) return [];
  if (o.rosterGrouping === 'order') return [{ title: '登場人物', people }];
  if (o.rosterGrouping === 'organization') {
    const orgs = list<Organization>(state.world?.organizations);
    const groups = orgs.map(org => ({
      title: `組織: ${org.name}`,
      people: people.filter(p => list(p.organizationIds).includes(org.id)),
    })).filter(g => g.people.length);
    const none = people.filter(p => !list(p.organizationIds).length);
    if (none.length) groups.push({ title: '無所属', people: none });
    return groups.length ? groups : [{ title: '登場人物', people }];
  }
  // 'tag'
  const tagKey = o.rosterTag;
  if (!tagKey) return [{ title: '登場人物', people }];
  const attr = list<Rec>(state.world?.attributes).find(a => a.id === tagKey);
  const buckets = new Map<string, Entry[]>();
  const unset: Entry[] = [];
  for (const p of people) {
    const vals = list(p.tags?.[tagKey]).map(v => String(v || '').trim()).filter(Boolean);
    if (!vals.length) { unset.push(p); continue; }
    const val = vals[0]!;
    if (!buckets.has(val)) buckets.set(val, []);
    buckets.get(val)!.push(p);
  }
  const attrOrder = list(attr?.options).map(String);
  const keys = [...buckets.keys()].sort((a, b) => {
    const ia = attrOrder.indexOf(a), ib = attrOrder.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 99999 : ia) - (ib < 0 ? 99999 : ib);
    return a.localeCompare(b, 'ja');
  });
  const groups = keys.map(k => ({ title: `${tagKey}: ${k}`, people: buckets.get(k)! }));
  if (unset.length) groups.push({ title: `${tagKey}: 未設定`, people: unset });
  return groups;
}

function cropAttr(entry: Entry, surface: string): string {
  const crop = ImageCrop.get(entry, surface);
  if (crop.x === 50 && crop.y === 50 && crop.zoom === 1) return '';
  return ImageCrop.style(crop);
}

function cardPersonModel(state: SlideState, entry: Entry, o: SlideOptions) {
  const tags: [string, string][] = [];
  if (o.rosterTags) {
    for (const [key, vals] of Object.entries(entry.tags || {})) {
      if ((entry.tagPositions?.[key] ?? 'below') === 'hidden') continue;
      if (o.rosterGrouping === 'tag' && key === o.rosterTag) continue;
      const formatted = list(vals).filter(nonblank).map(v => CharacterUnits.format(v, key, entry.tagUnits?.[key]));
      if (formatted.length) tags.push([key, formatted.join('、')]);
      if (tags.length >= 3) break;
    }
  }
  const stats = o.rosterStats ? StatusModel.resolve(entry, state.world || {}, { surface: 'card' }) : null;
  const statsHTML = stats ? CharacterStats.renderCardColumn(stats, entry.statusCardView || 'lines', 3) : '';
  const rosterSrc = o.rosterImage ? (entry.image || entry.icon || null) : null;
  const rosterCrop = rosterSrc ? cropAttr(entry, entry.image ? 'small' : 'icon') : '';
  return {
    id: entry.id,
    name: String(entry.name || '名称未定'),
    reading: String(entry.reading || ''),
    hue: Number.isFinite(entry.hue) ? entry.hue : 170,
    image: rosterSrc,
    cropStyle: rosterCrop,
    tags,
    statsHTML,
    openNumbers: o.showOpenNumbers ? entryOpenNumbers(entry) : [],
  };
}

function resolveLabeledStatBlocks(entry: Entry, world: Rec): Block[] {
  if (!entry || world?.statusEnabled === false || entry.statusHidden === true) return [];
  const concepts = new Map(list<Rec>(world?.statusConcepts).map(s => [s.id, s]));
  const out: Block[] = [];
  for (const assign of list<Rec>(entry.statusSets)) {
    const set = concepts.get(assign.set as string);
    if (!set) continue;
    const res = StatusModel.resolve({ ...entry, statusSets: [assign], stats: undefined }, world);
    for (const block of res.blocks) {
      out.push({ setId: String(set.id), setName: String(set.name || 'ステータス'), block: block as Rec });
    }
  }
  for (const block of CharacterStats.blockList(entry.stats)) {
    out.push({ setId: null, setName: 'ステータス', block: block as Rec });
  }
  return out;
}

function buildHeroStats(labeled: Block, formatMode: string) {
  const { setName, block } = labeled;
  const items = list<Rec>(block.items);
  const normalized = formatMode === 'bars' || formatMode === 'radar'
    ? { ...block, detail: formatMode, items: items.map(it => it.mode === 'text' ? it : { ...it, show: undefined }) }
    : block;
  const shown = list<Rec>(normalized.items).map(s => ({
    s,
    f: s.mode === 'text' ? (s.show === 'hidden' ? 'hidden' : 'text') : (s.show || normalized.detail),
  }));
  const radarCandidates = shown.filter(x => x.f === 'radar').map(x => x.s);
  const willUseRadar = radarCandidates.length >= 3 && radarCandidates.length <= 12;

  if (willUseRadar) {
    const radarOnlyBlock = { ...normalized, detail: 'radar', items: radarCandidates.map(it => ({ ...it, show: 'radar' })) };
    const html = CharacterStats.renderDetail({ version: 1, blocks: [radarOnlyBlock] });
    const textLeftovers = shown.filter(x => x.f !== 'hidden' && x.f !== 'radar').map(x => x.s);
    const bodyLeftover = textLeftovers.length ? { ...block, detail: 'text', items: textLeftovers } : null;
    if (html) return { heroStats: { title: setName, html, isRadar: true, itemCount: radarCandidates.length }, bodyLeftover };
  }

  const visibleItems = shown.filter(x => x.f !== 'hidden').map(x => x.s);
  const HERO_MAX = 10;
  const shownItems = visibleItems.slice(0, HERO_MAX);
  const overflowItems = visibleItems.slice(HERO_MAX);
  const listBlock = { ...normalized, items: shownItems };
  const html = CharacterStats.renderDetail({ version: 1, blocks: [listBlock] });
  if (!html) return { heroStats: null, bodyLeftover: block };
  const bodyLeftover = overflowItems.length ? { ...block, items: overflowItems } : null;
  return { heroStats: { title: setName, html, isRadar: false, itemCount: shownItems.length }, bodyLeftover };
}

function pickupPersonModel(state: SlideState, entry: Entry, o: SlideOptions) {
  const cropStyle = entry.image ? cropAttr(entry, 'small') : '';
  const nameIcon = ImageSet.iconSource(entry);
  const nameIconCropStyle = nameIcon ? cropAttr(entry, 'icon') : '';
  const tags: [string, string[]][] = Object.keys(entry.tags || {})
    .filter(k => (entry.tagPositions?.[k] ?? 'below') !== 'hidden')
    .map(k => [k, list(entry.tags[k]).map(v => CharacterUnits.format(v, k, entry.tagUnits?.[k]))]);
  const fields = list<Entry['fields'][number]>(entry.fields).filter(f => nonblank(f.key)).map(f => ({
    key: String(f.key),
    open: !!f.open,
    value: f.open ? '' : String(f.value ?? ''),
    number: o.showOpenNumbers && f.open && Number.isFinite(f.no) ? fieldNumber(f.no!) : '',
  }));
  const sections = list<{ title?: string; text?: string }>(entry.sections)
    .filter(s => nonblank(s.title) || nonblank(s.text))
    .map(s => ({ title: String(s.title || ''), text: String(s.text || '') }));
  const allBlocks = resolveLabeledStatBlocks(entry, (state.world || {}) as Rec);
  let heroStats: { title: string; html: string; isRadar: boolean; itemCount: number } | null = null;
  let bodyBlocks = allBlocks.map(b => b.block);
  if (o.size === 'landscape' && o.pickupHeroStats !== 'none' && allBlocks.length) {
    const pickIdx = o.pickupHeroStats === 'auto' ? 0 : allBlocks.findIndex(b => b.setId === o.pickupHeroStats);
    if (pickIdx >= 0) {
      const built = buildHeroStats(allBlocks[pickIdx]!, o.pickupHeroStatsFormat);
      if (built.heroStats) {
        heroStats = built.heroStats;
        bodyBlocks = allBlocks.flatMap((b, i) => i === pickIdx ? (built.bodyLeftover ? [built.bodyLeftover] : []) : [b.block]);
      }
    }
  }
  const rawDesc = String(entry.desc || '');
  const trimmedDesc = rawDesc.trim();
  const descLines = trimmedDesc ? trimmedDesc.split(/\n/) : [];
  let heroDesc = '';
  let bodyDesc = rawDesc;
  let heroTags: [string, string[]][] = [];
  let bodyTags: [string, string[]][] = tags;
  if (heroStats) {
    if (trimmedDesc && descLines.length <= 5 && [...trimmedDesc].length <= 160) {
      heroDesc = trimmedDesc;
      bodyDesc = '';
    } else if (tags.length) {
      heroTags = tags.slice(0, 3);
      bodyTags = tags.slice(3);
    }
  }
  return {
    id: entry.id,
    name: String(entry.name || '名称未定'),
    reading: String(entry.reading || ''),
    desc: bodyDesc,
    heroDesc,
    heroTags,
    image: entry.image || null,
    icon: entry.icon || null,
    nameIcon,
    nameIconCropStyle,
    cropStyle,
    hue: Number.isFinite(entry.hue) ? entry.hue : 170,
    tags: bodyTags,
    heroStats,
    stats: bodyBlocks.length ? { version: 1, blocks: bodyBlocks } : null,
    sections,
    fields,
  };
}

function buildGraphSlide(state: SlideState, g: Rec, resolveAsset: Resolve): { name: string; svg: string; legend: string } {
  const entries = list<Entry>(state.entries);
  const orgs = list<Organization>(state.world?.organizations);
  let html = '', legend = '';
  if (g.format === 'free') {
    html = freeDiagram(g);
    const names = new Map(list<Rec>(g.nodes).map(n => [n.id, n.text]));
    const items = list<Rec>(g.nodes).map(n => n.text).filter(Boolean);
    const links = list<Rec>(g.edges).map(e => `${names.get(e.a) || ''}→${names.get(e.b) || ''}${e.text ? `（${e.text}）` : ''}`);
    legend = [items.length ? `登場: ${items.slice(0, 8).join(' / ')}${items.length > 8 ? ` ほか${items.length - 8}件` : ''}` : '', links.length ? `関係: ${links.slice(0, 5).join(' ・ ')}` : ''].filter(Boolean).join(' ／ ');
  } else if (g.format === 'canvas') {
    const kindLabel: Record<string, string> = { 人物: 'キャラ', 用語: '用語', 場所: '場所', 出来事: '出来事' };
    const all = new Map<string, { name: string; kind: string; image: string | null; crop: string }>([
      ...entries.map((e): [string, { name: string; kind: string; image: string | null; crop: string }] => {
        const src = e.icon || e.image;
        const resolved = src ? resolveAsset(src) : null;
        return [e.id, { name: e.name, kind: kindLabel[e.kind] || e.kind, image: resolved, crop: resolved ? ImageCrop.style(ImageCrop.get(e, 'icon')) : '' }];
      }),
      ...orgs.map((o): [string, { name: string; kind: string; image: string | null; crop: string }] => [o.id, { name: o.name, kind: '組織', image: null, crop: '' }]),
    ]);
    const norm = DiagramModel.normalize(g);
    const refs: Record<string, unknown> = {};
    for (const it of norm.items) if (it.kind === 'entry') refs[it.ref] = all.get(it.ref) || null;
    const templates = DiagramModel.normalizeTemplates(state.world?.linkTemplates);
    html = canvasDiagram({ id: g.id, name: g.name, ...norm }, refs, templates);
    const itemName = (id: string): string => { const it = norm.items.find(x => x.id === id); return it?.kind === 'entry' ? ((refs[it.ref] as { name?: string } | null)?.name || '削除された項目') : (it?.text || ''); };
    const names = [...new Set(norm.items.map(it => itemName(it.id)).filter(Boolean))];
    const links = norm.links.map(l => `${itemName(l.a)}${l.direction === 'both' ? '↔' : l.direction === 'none' ? '―' : '→'}${itemName(l.b)}${l.text ? `（${l.text}）` : ''}`);
    legend = [names.length ? `登場: ${names.slice(0, 8).join(' / ')}${names.length > 8 ? ` ほか${names.length - 8}件` : ''}` : '', links.length ? `関係: ${links.slice(0, 5).join(' ・ ')}` : ''].filter(Boolean).join(' ／ ');
  } else {
    const resolvedEntries = entries.map(e => ({
      ...e,
      icon: e.icon ? resolveAsset(e.icon) : null,
      image: e.image ? resolveAsset(e.image) : null,
    }));
    html = legacyDiagram(g as unknown as Diagram, resolvedEntries, orgs);
    const byId = new Map([...entries, ...orgs].map(x => [x.id, x.name]));
    const names = [...((g.members as string[] | undefined) || []), ...((g.organizationIds as string[] | undefined) || [])].map(id => byId.get(id)).filter(Boolean);
    const rels = list<Rec>(g.relations).map(r => `${byId.get(r.a as string) || ''}―${byId.get(r.b as string) || ''}${r.label ? `（${r.label}）` : ''}`);
    legend = [names.length ? `登場: ${names.slice(0, 8).join(' / ')}${names.length > 8 ? ` ほか${names.length - 8}件` : ''}` : '', rels.length ? `関係: ${rels.slice(0, 5).join(' ・ ')}` : ''].filter(Boolean).join(' ／ ');
  }
  const svgOnly = (html.match(/<svg[\s\S]*?<\/svg>/) || [''])[0]!.replace('<svg ', '<svg preserveAspectRatio="xMidYMid meet" ');
  return { name: String(g.name || '関係図'), svg: svgOnly, legend: clipText(legend, 220) };
}

function buildMapSlide(state: SlideState, m: Rec, resolveAsset: Resolve): { name: string; svg: string; legend: string } {
  const entries = list<Entry>(state.entries);
  const resolvedMap = { ...m, image: m.image ? resolveAsset(m.image as string) : null };
  const html = mapDiagram(resolvedMap as unknown as Diagram, entries);
  const svgOnly = (html.match(/<svg[\s\S]*?<\/svg>/) || [''])[0]!.replace('<svg ', '<svg preserveAspectRatio="xMidYMid meet" ');
  const positions = (m.positions || {}) as Record<string, unknown>;
  const places = entries.filter(e => positions[e.id]).map(e => e.name).filter(Boolean);
  const legend = places.length ? `配置された場所（${places.length}件）: ${places.slice(0, 12).join(' / ')}${places.length > 12 ? ` ほか${places.length - 12}件` : ''}` : '地図上に配置された場所はありません';
  return { name: String(m.name || '地図'), svg: svgOnly, legend: clipText(legend, 220) };
}

function slideModel(state: SlideState = {}, input: Rec = {}) {
  const o = normalizeOptions(state, input);
  const world: Rec = (state.world || {}) as Rec;
  const entries = orderedEntries(state);
  const people = entries.filter(e => e.kind === '人物');
  const openNums = collectOpenNumbers(entries);
  const slides: { chapKey: string; chapLabel: string; title: string; kind: string; data: Rec }[] = [];
  const chapterCounts: Record<string, number> = Object.fromEntries(CHAPTER_TYPES.map(c => [c.key, 0]));
  const rosterPerPage = o.size === 'square' ? 4 : 6;
  const orgPerPage = o.size === 'landscape' ? 4 : 3;
  const tlPerPage = o.size === 'portrait' ? 7 : 6;
  const termPerPage = o.size === 'portrait' ? 5 : 4;

  const pushSlide = (slide: { chapKey: string; chapLabel: string; title: string; kind: string; data: Rec }): void => {
    slides.push(slide);
    chapterCounts[slide.chapKey] = (chapterCounts[slide.chapKey] || 0) + 1;
  };

  for (const chap of o.chapters) {
    if (!chap.enabled) continue;

    if (chap.key === 'cover') {
      const avail = chapterAvailability(state);
      pushSlide({
        chapKey: 'cover',
        chapLabel: '表紙・概要',
        title: String(world.title || '無題の世界'),
        kind: 'cover',
        data: {
          image: world.image || null,
          author: o.author,
          note: clipText(world.note || '', world.image ? (o.size === 'square' ? 140 : 220) : 420),
          counts: [
            { label: '人物', count: avail.roster },
            { label: '組織', count: avail.organizations },
            { label: '関係図', count: avail.graphs },
            { label: '出来事', count: avail.timeline },
            { label: '用語・場所', count: avail.terms },
          ],
          openRange: o.showOpenNumbers ? formatOpenRange(openNums) : '',
        },
      });
    } else if (chap.key === 'roster') {
      const groups = groupPeople(state, people, o);
      const chunks: { groupTitle: string; people: ReturnType<typeof cardPersonModel>[] }[] = [];
      for (const g of groups) {
        const parts = chunk(g.people, rosterPerPage);
        parts.forEach((groupSlice, idx) => chunks.push({
          groupTitle: parts.length > 1 ? `${g.title}（${idx + 1}/${parts.length}）` : g.title,
          people: groupSlice.map(p => cardPersonModel(state, p, o)),
        }));
      }
      chunks.forEach((c, idx) => {
        pushSlide({
          chapKey: 'roster',
          chapLabel: chunks.length > 1 ? `人物名鑑 ${idx + 1}/${chunks.length}` : '人物名鑑',
          title: c.groupTitle,
          kind: 'roster',
          data: { people: c.people },
        });
      });
    } else if (chap.key === 'pickup') {
      const byId = new Map(people.map(p => [p.id, p]));
      const picked = o.pickupIds.map(id => byId.get(id)).filter((p): p is Entry => Boolean(p));
      picked.forEach((p, idx) => {
        pushSlide({
          chapKey: 'pickup',
          chapLabel: picked.length > 1 ? `人物・個別 ${idx + 1}/${picked.length}` : '人物・個別',
          title: p.reading ? `${p.name || '名称未定'}（${p.reading}）` : String(p.name || '名称未定'),
          kind: 'pickup',
          data: pickupPersonModel(state, p, o),
        });
      });
    } else if (chap.key === 'organizations') {
      const orgs = list<Organization>(world.organizations);
      const orgById = new Map(orgs.map(org => [org.id, org]));
      const orgCards = orgs.map(org => ({
        id: org.id,
        name: String(org.name || '名称未定'),
        parentName: org.parentId && orgById.get(org.parentId) ? orgById.get(org.parentId)!.name : '',
        desc: clipText(org.desc || '', 130),
        members: people.filter(p => list(p.organizationIds).includes(org.id)).slice(0, 12).map(p => ({
          id: p.id,
          name: String(p.name || '名称未定'),
          hue: Number.isFinite(p.hue) ? p.hue : 170,
          icon: ImageSet.iconSource(p),
          cropStyle: ImageSet.iconSource(p) ? cropAttr(p, 'icon') : '',
        })),
      }));
      const pages = chunk(orgCards, orgPerPage);
      pages.forEach((items, idx) => {
        pushSlide({
          chapKey: 'organizations',
          chapLabel: pages.length > 1 ? `組織 ${idx + 1}/${pages.length}` : '組織',
          title: pages.length > 1 ? `組織一覧（${idx + 1}/${pages.length}）` : '組織一覧',
          kind: 'organizations',
          data: { organizations: items },
        });
      });
    } else if (chap.key === 'graphs') {
      const graphs = list<Diagram>(world.graphs);
      graphs.forEach((g, idx) => {
        pushSlide({
          chapKey: 'graphs',
          chapLabel: graphs.length > 1 ? `関係図 ${idx + 1}/${graphs.length}` : '関係図',
          title: String(g.name || '関係図'),
          kind: 'graph',
          data: { graph: g as unknown as Rec },
        });
      });
    } else if (chap.key === 'maps') {
      const maps = list<Diagram>(world.maps);
      maps.forEach((m, idx) => {
        pushSlide({
          chapKey: 'maps',
          chapLabel: maps.length > 1 ? `地図 ${idx + 1}/${maps.length}` : '地図',
          title: String(m.name || '地図'),
          kind: 'map',
          data: { map: m as unknown as Rec },
        });
      });
    } else if (chap.key === 'timeline') {
      const events = entries.filter(e => e.kind === '出来事');
      const settings = TimelineModel.settings(world.timeline);
      const groups = TimelineModel.groups(events, TimelineModel.yearOrder(events, settings.order, settings.sortMode));
      const eras = list<{ from: number; label: string }>(world.eras).filter(era => Number.isFinite(Number(era.from))).slice().sort((a, b) => Number(a.from) - Number(b.from));
      const eraSections: { key: string; label: string; rows: { year: string; name: string; desc: string; refs: string[]; openNumbers: string[] }[] }[] = [];
      const entryById = new Map(entries.map(e => [e.id, e]));
      for (const group of groups) {
        const n = TimelineModel.yearNumber(group.entries[0]);
        let eraIndex = -1;
        if (n != null) eras.forEach((era, idx) => { if (n >= Number(era.from)) eraIndex = idx; });
        const eraKey = n == null ? 'unknown' : `era-${eraIndex}`;
        const eraLabel = n == null ? '時期未定' : eraIndex >= 0 ? String(eras[eraIndex]!.label || '') : String(world.calendar || '年表');
        let sec = eraSections.at(-1);
        if (!sec || sec.key !== eraKey) { sec = { key: eraKey, label: eraLabel, rows: [] }; eraSections.push(sec); }
        for (const ev of group.entries) {
          sec.rows.push({
            year: TimelineModel.yearText(ev, String(world.calendar || '')),
            name: String(ev.name || '名称未定'),
            desc: clipText(ev.desc || '', 72),
            refs: list<string>(ev.refs).map(id => entryById.get(id)?.name || '').filter(Boolean).slice(0, 4),
            openNumbers: o.showOpenNumbers ? entryOpenNumbers(ev) : [],
          });
        }
      }
      const tlSlides: { title: string; eraLabel: string; rows: { year: string; name: string; desc: string; refs: string[]; openNumbers: string[] }[] }[] = [];
      for (const sec of eraSections) {
        const parts = chunk(sec.rows, tlPerPage);
        parts.forEach((rows, idx) => tlSlides.push({
          title: parts.length > 1 ? `${sec.label || '年表'}（${idx + 1}/${parts.length}）` : (sec.label || '年表'),
          eraLabel: sec.label,
          rows,
        }));
      }
      tlSlides.forEach((ts, idx) => {
        pushSlide({
          chapKey: 'timeline',
          chapLabel: tlSlides.length > 1 ? `年表 ${idx + 1}/${tlSlides.length}` : '年表',
          title: ts.title,
          kind: 'timeline',
          data: { eraLabel: ts.eraLabel, rows: ts.rows },
        });
      });
    } else if (chap.key === 'terms') {
      const items = entries.filter(e => e.kind === '用語' || e.kind === '場所').map(e => ({
        id: e.id,
        kind: e.kind,
        name: String(e.name || '名称未定'),
        desc: clipText(e.desc || '', 110),
        image: e.image || null,
        cropStyle: e.image ? cropAttr(e, e.kind === '場所' ? 'place' : 'card') : '',
        openNumbers: o.showOpenNumbers ? entryOpenNumbers(e) : [],
      }));
      const pages = chunk(items, termPerPage);
      pages.forEach((pageItems, idx) => {
        pushSlide({
          chapKey: 'terms',
          chapLabel: pages.length > 1 ? `用語・場所 ${idx + 1}/${pages.length}` : '用語・場所',
          title: pages.length > 1 ? `用語・場所（${idx + 1}/${pages.length}）` : '用語・場所',
          kind: 'terms',
          data: { items: pageItems },
        });
      });
    } else if (chap.key === 'stories') {
      const stories = list<Story>(state.stories);
      stories.forEach((st, idx) => {
        // ネタバレ防止: あらすじ（summary）と章・場面の見出し一覧のみを出し、本文（body）は一切載せない。
        const headings: string[] = [];
        for (const b of list<Rec>(st.beats)) {
          const title = String(b.title || '').trim();
          const act = String(b.act || '').trim();
          if (title || act) headings.push(act ? `${act}: ${title}` : title);
        }
        for (const sc of list<Rec>(st.scenes)) {
          const title = String(sc.title || '').trim();
          if (title) headings.push(title);
        }
        pushSlide({
          chapKey: 'stories',
          chapLabel: stories.length > 1 ? `小説・プロット ${idx + 1}/${stories.length}` : '小説・プロット',
          title: String(st.title || '無題'),
          kind: 'story',
          data: {
            kind: st.kind === '小説' ? '小説' : 'プロット',
            status: ['構想', '執筆中', '完成'].includes(String(st.status)) ? st.status : '構想',
            summary: clipText(st.summary || '', 360),
            headings: headings.slice(0, 12),
            extraHeadings: Math.max(0, headings.length - 12),
          },
        });
      });
    }
  }

  return {
    options: o,
    size: o.size,
    ...SIZES[o.size as keyof typeof SIZES],
    world: String(world.title || '無題の世界'),
    author: o.author,
    showPageNumber: o.showPageNumber,
    showOpenNumbers: o.showOpenNumbers,
    credit: o.credit,
    hasOpenNumbers: openNums.length > 0,
    openRange: formatOpenRange(openNums),
    chapterCounts,
    slides,
    stateSnapshot: state,
  };
}

function renderPickupBlocks(d: Rec): string {
  const out: string[] = [];
  const text = (className: string, value: string): string => value.split(/\n/).map(line => `<p class="b-text ${className}" data-block data-split>${esc(line) || '&nbsp;'}</p>`).join('');
  const desc = String(d.desc ?? '');
  if (nonblank(desc)) out.push(text('desc', desc));
  const tags = list<[string, string[]]>(d.tags);
  if (tags.length) {
    out.push('<h3 class="b-head" data-block data-keep>基本情報</h3>');
    for (const [key, values] of tags) {
      out.push(`<div class="b-row" data-block><span class="k">${esc(key)}</span><span class="v">${values.filter(nonblank).length ? values.filter(nonblank).map(esc).join('、') : '<span class="unset">未定</span>'}</span></div>`);
    }
  }
  if (d.stats) {
    const stats = CharacterStats.renderDetail(d.stats);
    if (stats) out.push(`<div class="b-stats" data-block>${stats}</div>`);
  }
  for (const section of list<{ title?: string; text?: string }>(d.sections)) {
    out.push(`<h3 class="b-head" data-block data-keep>${esc(section.title || '文章')}</h3>`);
    if (nonblank(section.text)) out.push(text('section', String(section.text)));
  }
  const fields = list<{ key?: string; open?: boolean; value?: string; number?: string }>(d.fields);
  if (fields.length) {
    out.push('<h3 class="b-head" data-block data-keep>設定項目</h3>');
    for (const f of fields) {
      out.push(f.open
        ? `<div class="b-row b-open" data-block><span class="k">${esc(f.key)}</span><span class="v">${f.number ? `<b class="sl-open-no">${esc(f.number)}</b>` : ''}<span class="blank" aria-label="未定"></span></span></div>`
        : `<div class="b-row" data-block><span class="k">${esc(f.key)}</span><span class="v">${nonblank(f.value) ? esc(f.value) : '<span class="unset">未定</span>'}</span></div>`);
    }
  }
  return out.join('');
}

type SlideModel = ReturnType<typeof slideModel>;
function renderSlideBody(model: SlideModel, slide: SlideModel['slides'][number], resolveAsset: Resolve): string {
  const data = slide.data;
  if (slide.kind === 'cover') {
    const imgSrc = data.image ? resolveAsset(String(data.image)) : null;
    const counts = list<{ label: string; count: number }>(data.counts);
    return `<div class="sl-cover${imgSrc ? ' has-hero' : ''}">
      ${imgSrc ? `<div class="sl-cover-hero"><img src="${esc(imgSrc)}" alt=""></div>` : ''}
      <div class="sl-cover-main">
        ${data.author ? `<p class="sl-cover-author">作者: ${esc(data.author)}</p>` : ''}
        ${data.note ? `<p class="sl-cover-note">${esc(data.note)}</p>` : ''}
        <div class="sl-counts">${counts.map(c => `<div class="sl-count-card"><strong>${c.count}</strong><span>${esc(c.label)}</span></div>`).join('')}</div>
        ${data.openRange ? `<div class="sl-open-banner">未定の項目には <strong>${esc(data.openRange)}</strong> の番号があります。案をお待ちしています。</div>` : ''}
      </div>
    </div>`;
  }
  if (slide.kind === 'roster') {
    const people = list<{ name: string; reading: string; hue: number; image: string | null; cropStyle: string; tags: [string, string][]; statsHTML: string; openNumbers: string[] }>(data.people);
    return `<div class="sl-roster-grid">${people.map(p => {
      const src = p.image ? resolveAsset(p.image) : null;
      const initial = esc([...p.name][0] || '？');
      const avatar = model.options.rosterImage
        ? (src
          ? `<div class="sl-avatar"><img src="${esc(src)}" alt=""${p.cropStyle ? ` style="${esc(p.cropStyle)}"` : ''}></div>`
          : `<div class="sl-avatar sl-avatar-initial" style="background:hsl(${Number(p.hue)} 45% 62%)">${initial}</div>`)
        : '';
      const openMark = p.openNumbers.length ? `<span class="sl-open-no">${esc(p.openNumbers[0])}${p.openNumbers.length > 1 ? `ほか${p.openNumbers.length}` : ''}</span>` : '';
      return `<article class="sl-person-card">
        <div class="sl-person-top">
          ${avatar}
          <div class="sl-person-head">
            <h3 class="sl-pname">${openMark}${esc(p.name)}</h3>
            ${p.reading ? `<p class="sl-preading">${esc(p.reading)}</p>` : ''}
            ${p.tags.length ? `<div class="sl-ptags">${p.tags.map(([k, v]) => `<span class="sl-tag-chip"><span class="sl-tag-k">${esc(k)}</span><span>${esc(v)}</span></span>`).join('')}</div>` : ''}
          </div>
        </div>
        ${p.statsHTML ? `<div class="sl-mini-stats">${p.statsHTML}</div>` : ''}
      </article>`;
    }).join('')}</div>`;
  }
  if (slide.kind === 'organizations') {
    const orgs = list<{ name: string; parentName: string; desc: string; members: { name: string; hue: number; icon: string | null; cropStyle: string }[] }>(data.organizations);
    return `<div class="sl-org-list">${orgs.map(org => `
      <article class="sl-org-card">
        <div class="sl-org-head">
          <h3 class="sl-org-name">${esc(org.name)}</h3>
          ${org.parentName ? `<span class="sl-org-parent">上位組織: ${esc(org.parentName)}</span>` : ''}
        </div>
        ${org.desc ? `<p class="sl-org-desc">${esc(org.desc)}</p>` : ''}
        ${org.members.length ? `<div class="sl-org-members">${org.members.map(m => {
          const src = m.icon ? resolveAsset(m.icon) : null;
          const ic = src
            ? `<span class="sl-member-icon"><img src="${esc(src)}" alt=""${m.cropStyle ? ` style="${esc(m.cropStyle)}"` : ''}></span>`
            : `<span class="sl-member-icon" style="background:hsl(${Number(m.hue)} 45% 62%)">${esc([...m.name][0] || '？')}</span>`;
          return `<span class="sl-member-pill">${ic}<span>${esc(m.name)}</span></span>`;
        }).join('')}</div>` : '<p class="sl-org-desc">所属人物はまだいません</p>'}
      </article>`).join('')}</div>`;
  }
  if (slide.kind === 'graph') {
    const built = buildGraphSlide(model.stateSnapshot || {}, data.graph as Rec, resolveAsset);
    return `<div class="sl-diagram-box">${built.svg || '<p>図を表示できません</p>'}</div>${built.legend ? `<div class="sl-legend">${esc(built.legend)}</div>` : ''}`;
  }
  if (slide.kind === 'map') {
    const built = buildMapSlide(model.stateSnapshot || {}, data.map as Rec, resolveAsset);
    return `<div class="sl-diagram-box">${built.svg || '<p>地図を表示できません</p>'}</div>${built.legend ? `<div class="sl-legend">${esc(built.legend)}</div>` : ''}`;
  }
  if (slide.kind === 'timeline') {
    const rows = list<{ year: string; name: string; desc: string; refs: string[]; openNumbers: string[] }>(data.rows);
    return `<div class="sl-list">${rows.map(r => `
      <div class="sl-tl-row">
        <div class="sl-tl-year">${esc(r.year)}</div>
        <div class="sl-tl-main">
          <div class="sl-tl-name">${r.openNumbers.map(no => `<span class="sl-open-no">${esc(no)}</span>`).join('')}${esc(r.name)}</div>
          ${r.desc ? `<div class="sl-tl-sub">${esc(r.desc)}</div>` : ''}
          ${r.refs.length ? `<div class="sl-tl-sub">関わる設定: ${esc(r.refs.join('・'))}</div>` : ''}
        </div>
      </div>`).join('')}</div>`;
  }
  if (slide.kind === 'terms') {
    const items = list<{ kind: string; name: string; desc: string; image: string | null; cropStyle: string; openNumbers: string[] }>(data.items);
    return `<div class="sl-list">${items.map(it => {
      const src = it.image ? resolveAsset(it.image) : null;
      return `<div class="sl-term-row">
        ${src ? `<div class="sl-term-thumb${it.kind === '場所' ? ' is-place' : ''}"><img src="${esc(src)}" alt=""${it.cropStyle ? ` style="${esc(it.cropStyle)}"` : ''}></div>` : ''}
        <div class="sl-term-main">
          <div class="sl-term-head"><span class="sl-kind-tag">${esc(it.kind)}</span><span class="sl-term-name">${it.openNumbers.map(no => `<span class="sl-open-no">${esc(no)}</span>`).join('')}${esc(it.name)}</span></div>
          ${it.desc ? `<div class="sl-term-desc">${esc(it.desc)}</div>` : ''}
        </div>
      </div>`;
    }).join('')}</div>`;
  }
  if (slide.kind === 'story') {
    const headings = list<string>(data.headings);
    return `<div class="sl-story-card">
      <div class="sl-story-meta"><span class="sl-kind-tag">${esc(data.kind)}</span><span class="sl-kind-tag">${esc(data.status)}</span></div>
      ${data.summary ? `<div class="sl-story-summary">${esc(data.summary)}</div>` : '<div class="sl-story-summary">あらすじはまだ記入されていません。</div>'}
      ${headings.length ? `<div class="sl-story-headings"><h4>章・場面の見出し</h4><ol>${headings.map(h => `<li>${esc(h)}</li>`).join('')}</ol>${data.extraHeadings ? `<p class="sl-tl-sub">ほか ${data.extraHeadings} 項目</p>` : ''}</div>` : ''}
    </div>`;
  }
  return '';
}

function renderSlidesHTML(model: SlideModel, resolveAsset: Resolve = v => v): string {
  const total = model.slides.length;
  const pad = Math.max(2, String(total).length);
  const footLeft = [model.world, model.author ? `作者 ${model.author}` : ''].filter(Boolean).map(esc).join(' ・ ');
  const footHint = model.showOpenNumbers && model.hasOpenNumbers ? ` ／ 未定は番号（${esc(model.openRange)}）でお知らせください` : '';
  const footRight = model.credit ? 'OuiPで作成' : '';
  const footHTML = `<footer class="sl-foot"><span class="sl-foot-left">${footLeft}${footHint}</span>${footRight ? `<span class="sl-foot-right">${footRight}</span>` : ''}</footer>`;
  const csp = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'";

  const markup = model.slides.map((s, idx) => {
    const pageNoText = model.showPageNumber ? `${String(idx + 1).padStart(pad, '0')} / ${String(total).padStart(pad, '0')}` : '';
    const d = s.kind === 'pickup' ? s.data as Rec : null;
    const nameIconSrc = d && d.nameIcon ? resolveAsset(String(d.nameIcon)) : null;
    const charIcon = (cls: string, hiddenAttr = ''): string => nameIconSrc
      ? `<span class="sl-char-icon ${cls}"${hiddenAttr}><img src="${esc(nameIconSrc)}" alt=""${d!.nameIconCropStyle ? ` style="${esc(d!.nameIconCropStyle)}"` : ''}></span>`
      : '';
    const headHTML = `<header class="sl-head"><div class="sl-head-text"><div class="sl-chap">${esc(s.chapLabel)}</div>${d && nameIconSrc ? `<div class="sl-title-row">${charIcon('sl-char-icon-head', ' hidden')}<h2 class="sl-title">${esc(s.title)}</h2></div>` : `<h2 class="sl-title">${esc(s.title)}</h2>`}</div>${model.showPageNumber ? `<span class="sl-page-big">${esc(pageNoText)}</span>` : ''}</header>`;
    if (d) {
      const src = d.image ? resolveAsset(String(d.image)) : null;
      const iconSrc = !src && d.icon ? resolveAsset(String(d.icon)) : null;
      const initial = esc([...String(d.name)][0] || '？');
      const pic = src
        ? `<div class="sl-pickup-img-frame"><img class="${d.cropStyle ? 'is-crop' : ''}" src="${esc(src)}" alt=""${d.cropStyle ? ` style="${esc(d.cropStyle)}"` : ''}></div>`
        : `<div class="sl-pickup-img-frame sl-pickup-placeholder" style="background:hsl(${Number(d.hue)} 45% 62%)">${iconSrc ? `<img src="${esc(iconSrc)}" alt="">` : initial}</div>`;
      const nameBlock = `<div class="sl-pickup-title-row">${charIcon('sl-char-icon-hero')}<h3 class="sl-pickup-name">${esc(d.name)}</h3></div>`;
      const identityBlock = `<div class="sl-pickup-identity">${nameBlock}${d.reading ? `<p class="sl-pickup-reading">${esc(d.reading)}</p>` : ''}</div>`;
      const heroStats = d.heroStats as { title: string; html: string; isRadar: boolean; itemCount: number } | null;
      const heroStatsHTML = heroStats
        ? `<aside class="sl-pickup-hero-stats${heroStats.isRadar ? ' is-radar' : ''}${!heroStats.isRadar && heroStats.itemCount > 6 ? ' is-two-col' : ''}"><div class="sl-hero-stats-title">${esc(heroStats.title)}</div><div class="sl-hero-stats-body">${heroStats.html}</div></aside>`
        : '';
      let hero: string;
      if (heroStatsHTML) {
        const descHTML = d.heroDesc ? `<p class="sl-pickup-hero-desc">${esc(d.heroDesc)}</p>` : '';
        const heroTags = list<[string, string[]]>(d.heroTags);
        const tagsHTML = heroTags.length
          ? `<div class="sl-pickup-hero-tags">${heroTags.map(([k, vals]) => `<div class="sl-hero-tag-row"><span class="k">${esc(k)}</span><span class="v">${vals.filter(nonblank).length ? vals.filter(nonblank).map(esc).join('、') : '<span class="unset">未定</span>'}</span></div>`).join('')}</div>`
          : '';
        hero = `<div class="sl-pickup-hero has-stats"><div class="sl-pickup-main"><div class="sl-pickup-top">${pic}${identityBlock}</div>${descHTML}${tagsHTML}</div>${heroStatsHTML}</div>`;
      } else {
        hero = `<div class="sl-pickup-hero">${pic}${identityBlock}</div>`;
      }
      return `<section class="slide slide-pickup-host" data-chap-key="${esc(s.chapKey)}" data-chap-label="${esc(s.chapLabel)}" data-slide-title="${esc(s.title)}">${headHTML}<div class="sl-body"></div><div class="pickup-source" hidden>${hero}${renderPickupBlocks(d)}</div>${footHTML}</section>`;
    }
    return `<section class="slide" data-chap-key="${esc(s.chapKey)}" data-chap-label="${esc(s.chapLabel)}" data-slide-title="${esc(s.title)}">${headHTML}<div class="sl-body">${renderSlideBody(model, s, resolveAsset)}</div>${footHTML}</section>`;
  }).join('');

  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${styles}</style></head>
<body class="size-${esc(model.size)}" style="--w:${model.width}px;--h:${model.height}px" data-show-pageno="${model.showPageNumber ? '1' : '0'}">
<div id="slides">${markup}</div>
</body></html>`;
}

// 隠れた画面で実行。個別ピックアップなど長い文字を含むスライドが枠を超える場合は、自動で次スライドへ送り、全ページ番号を振り直す。
const PAGINATE = `(() => {
  const container = document.getElementById('slides');
  if (!container) return { pages: 0, overflow: 0, slides: [] };
  const showPageNo = document.body.dataset.showPageno !== '0';
  const hosts = [...container.querySelectorAll('.slide-pickup-host')];
  for (const host of hosts) {
    const src = host.querySelector('.pickup-source');
    const items = src ? [...src.children] : [];
    const baseChap = host.dataset.chapLabel || '人物・個別';
    const baseTitle = host.dataset.slideTitle || '';
    const headTemplate = host.querySelector('.sl-head').cloneNode(true);
    const footTemplate = host.querySelector('.sl-foot').cloneNode(true);
    const makePage = (isCont) => {
      const sec = document.createElement('section');
      sec.className = 'slide';
      sec.dataset.chapKey = host.dataset.chapKey || 'pickup';
      sec.dataset.chapLabel = isCont ? baseChap + '（続き）' : baseChap;
      sec.dataset.slideTitle = baseTitle;
      const head = headTemplate.cloneNode(true);
      head.querySelector('.sl-chap').textContent = sec.dataset.chapLabel;
      const headIcon = head.querySelector('.sl-char-icon-head');
      if (headIcon) headIcon.hidden = !isCont;
      const body = document.createElement('div');
      body.className = 'sl-body';
      sec.append(head, body, footTemplate.cloneNode(true));
      container.insertBefore(sec, host);
      return { sec, body };
    };
    const over = body => body.scrollHeight > body.clientHeight + 1;
    let current = makePage(false);
    const madeForHost = [current];
    for (let i = 0; i < items.length; i++) {
      const block = items[i];
      current.body.append(block);
      if (!over(current.body)) {
        if (block.hasAttribute('data-keep') && items[i + 1]) {
          const probe = items[i + 1].cloneNode(true);
          if (probe.hasAttribute('data-split')) probe.textContent = probe.textContent.slice(0, 1);
          current.body.append(probe);
          const fits = !over(current.body);
          probe.remove();
          if (!fits && current.body.children.length > 1) {
            block.remove();
            current = makePage(true);
            madeForHost.push(current);
            current.body.append(block);
          }
        }
        continue;
      }
      block.remove();
      if (current.body.children.length) {
        current = makePage(true);
        madeForHost.push(current);
        i--;
        continue;
      }
      if (block.hasAttribute('data-split')) {
        const full = block.textContent;
        let lo = 0, hi = full.length;
        current.body.append(block);
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          block.textContent = full.slice(0, mid);
          if (over(current.body)) hi = mid - 1; else lo = mid;
        }
        if (lo > 0) {
          block.textContent = full.slice(0, lo);
          const rest = block.cloneNode(false);
          rest.textContent = full.slice(lo);
          items.splice(i + 1, 0, rest);
          current = makePage(true);
          madeForHost.push(current);
          continue;
        }
        block.remove();
        block.textContent = full;
      }
      current.body.append(block);
      block.dataset.overflow = '';
    }
    for (let i = madeForHost.length - 1; i >= 0; i--) {
      if (!madeForHost[i].body.children.length) madeForHost[i].sec.remove();
    }
    host.remove();
  }
  const allSlides = [...container.querySelectorAll('.slide')];
  const total = allSlides.length;
  const pad = Math.max(2, String(total).length);
  const slides = allSlides.map((el, idx) => {
    const noText = String(idx + 1).padStart(pad, '0') + ' / ' + String(total).padStart(pad, '0');
    const p = el.querySelector('.sl-page-big');
    if (p) {
      if (showPageNo) p.textContent = noText;
      else p.remove();
    }
    return {
      pageNo: idx + 1,
      chapKey: el.dataset.chapKey || '',
      chapLabel: el.dataset.chapLabel || '',
      title: el.dataset.slideTitle || '',
    };
  });
  return { pages: total, overflow: document.querySelectorAll('[data-overflow]').length, slides };
})()`;

module.exports = {
  SIZES,
  CHAPTER_TYPES,
  fieldNumber,
  availableCharacterTags,
  availableStatusSets,
  hasCharacterStats,
  chapterMeta,
  defaultOptions,
  normalizeOptions,
  slideModel,
  renderSlidesHTML,
  PAGINATE,
}
export type SlidesModuleApi = {
  SIZES: typeof SIZES;
  CHAPTER_TYPES: typeof CHAPTER_TYPES;
  fieldNumber: typeof fieldNumber;
  availableCharacterTags: typeof availableCharacterTags;
  availableStatusSets: typeof availableStatusSets;
  hasCharacterStats: typeof hasCharacterStats;
  chapterMeta: typeof chapterMeta;
  defaultOptions: typeof defaultOptions;
  normalizeOptions: typeof normalizeOptions;
  slideModel: typeof slideModel;
  renderSlidesHTML: typeof renderSlidesHTML;
  PAGINATE: typeof PAGINATE;
};
;
