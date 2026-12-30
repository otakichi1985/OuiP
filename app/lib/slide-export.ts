'use strict';
export type {};
import type { Entry, Organization, World } from "../types/models.ts";
// 概要スライドの書き出し（本体側）。保存データから選んだ章を組み立て、オフスクリーン撮影してフォルダーへ連番 PNG で保存する。
const fs: typeof import('node:fs/promises') = require('node:fs/promises');
const path: typeof import('node:path') = require('node:path');
const crypto: typeof import('node:crypto') = require('node:crypto');
type SlideState = { world?: Partial<World>; entries?: Entry[]; stories?: unknown[] };
type SlideModel = {
  world: string; width: number; height: number; size: string;
  slides: { kind: string; chapKey: string; chapLabel: string; title: string; data: Record<string, unknown> }[];
  [key: string]: unknown;
};
const Slides = require('./slides.ts') as {
  SIZES: Record<string, { width: number; height: number; label: string }>;
  defaultOptions(state: SlideState): unknown;
  chapterMeta(state: SlideState): unknown;
  availableCharacterTags(state: SlideState): string[];
  availableStatusSets(state: SlideState): unknown;
  hasCharacterStats(state: SlideState): boolean;
  slideModel(state: SlideState, options: unknown): SlideModel;
  renderSlidesHTML(model: SlideModel, resolveAsset: (v: string) => string | null): string;
  PAGINATE: string;
};
const { SiteExport } = require('./site-export.ts') as { SiteExport: new (opts: { store: unknown; dir: string; nativeImage?: unknown }) => { sheetImage(rel: string, label: string): Promise<{ uri: string }> } };
const { X_LIMIT, capture } = require('./sheet-export.ts') as {
  X_LIMIT: number;
  capture(electron: unknown, html: string, size: { width: number; height: number }, opts: { paginate: string; onProgress?: (p: { phase: string; done: number; total: number }) => void }): Promise<{ pngs: Buffer[]; overflow?: number; info?: { slides?: SlideMeta[] } }>;
};

const fail = (message: string): never => { throw new Error('概要スライドの書き出し: ' + message); };
const RESERVED_WIN = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const CHAPTER_FILE_LABELS: Record<string, string> = Object.freeze({
  cover: '表紙',
  roster: '人物名鑑',
  pickup: '人物個別',
  organizations: '組織',
  graphs: '関係図',
  maps: '地図',
  timeline: '年表',
  terms: '用語場所',
  stories: '小説プロット',
});
type SlideMeta = { pageNo?: number; chapKey: string; chapLabel: string; title: string };

function safeName(raw: unknown, fallback = 'OuiP', maxLen = 40): string {
  let clean = String(raw ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').trim();
  if (!clean || RESERVED_WIN.test(clean)) clean = fallback;
  return [...clean].slice(0, maxLen).join('') || fallback;
}

function safeFolderName(worldTitle: unknown, date = new Date()): string {
  const stamp = date.toISOString().slice(0, 10).replace(/-/g, '');
  return `${safeName(worldTitle, 'OuiP', 40)}-slides-${stamp}`;
}

function safeSlideFileName(index: number, total: number, slide: SlideMeta = { chapKey: '', chapLabel: '', title: '' }): string {
  const pad = Math.max(2, String(total).length);
  const num = String(index + 1).padStart(pad, '0');
  const chap = CHAPTER_FILE_LABELS[slide.chapKey] || safeName(slide.chapLabel, 'スライド', 20);
  return `${num}_${chap}.png`;
}

type SlideStore = { dir: string; serial<T>(fn: () => Promise<T>): Promise<T>; load(): Promise<SlideState & { entries: Entry[]; world: World }> };
class SlideExport {
  store: SlideStore; dir: string; electron: unknown; images: InstanceType<typeof SiteExport>; busy: boolean;
  constructor({ store, dir = (store as SlideStore | undefined)?.dir, electron }: { store: SlideStore; dir?: string; electron: unknown }) {
    if (!store || !dir || path.resolve(dir) !== path.resolve(store.dir)) throw new Error('Storeの保存先が必要です');
    this.store = store;
    this.dir = path.resolve(dir);
    this.electron = electron;
    this.images = new SiteExport({ store, dir, nativeImage: (electron as { nativeImage?: unknown } | undefined)?.nativeImage });
    this.busy = false;
  }

  defaults(): Promise<Record<string, unknown>> {
    return this.store.serial(async () => {
      const state = await this.store.load();
      return {
        options: Slides.defaultOptions(state),
        sizes: Slides.SIZES,
        chapters: Slides.chapterMeta(state),
        worldTitle: String(state.world?.title || '無題の世界'),
        people: (state.entries || []).filter(e => e.kind === '人物').map(e => ({
          id: e.id,
          name: e.name || '名称未定',
          reading: e.reading || '',
        })),
        tags: Slides.availableCharacterTags(state),
        statusSets: Slides.availableStatusSets(state),
        hasHeroStats: Slides.hasCharacterStats(state),
        organizationsCount: (state.world?.organizations || []).length,
      };
    });
  }

  async checkDestination(parentDir: string): Promise<{ parent: string; root: string; inside: (p: string) => boolean }> {
    if (typeof parentDir !== 'string' || !parentDir.trim()) fail('保存先フォルダーを指定してください');
    const resolved = path.resolve(parentDir);
    const parent = await fs.realpath(resolved);
    const stat = await fs.lstat(parent);
    if (stat.isSymbolicLink() || !stat.isDirectory()) fail('保存先はフォルダーを指定してください');
    const root = await fs.realpath(this.dir);
    const inside = (p: string): boolean => {
      const rel = path.relative(root, p);
      return !rel || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
    };
    if (inside(parent)) fail('創作データのフォルダー外へ書き出してください');
    return { parent, root, inside };
  }

  model(options: unknown, onProgress: (p: { phase: string; done: number; total: number }) => void = () => {}): Promise<{ model: SlideModel; skipped: { label: string; reason: string }[]; resolveAsset: (rel: string) => string | null }> {
    return this.store.serial(async () => {
      const state = await this.store.load();
      const model = Slides.slideModel(state, options);
      const refs = new Map<string, string>();
      const addRef = (rel: unknown, label: unknown): void => {
        if (typeof rel === 'string' && rel && !refs.has(rel)) refs.set(rel, String(label || model.world));
      };
      for (const s of model.slides) {
        const data = s.data as Record<string, unknown>;
        if (s.kind === 'cover' && data.image) addRef(data.image, model.world);
        else if (s.kind === 'roster') for (const p of (data.people || []) as { image?: unknown; name?: unknown }[]) addRef(p.image, p.name);
        else if (s.kind === 'pickup') { addRef(data.image, data.name); addRef(data.icon, data.name); }
        else if (s.kind === 'organizations') for (const org of (data.organizations || []) as { members: { icon?: unknown; name?: unknown }[] }[]) for (const m of org.members) addRef(m.icon, m.name);
        else if (s.kind === 'graph') {
          const g = data.graph as Record<string, unknown>;
          if (g.format === 'canvas') {
            for (const it of (g.items || []) as { kind?: string; ref?: string }[]) if (it.kind === 'entry') {
              const e = (state.entries || []).find(x => x.id === it.ref);
              if (e) addRef(e.icon || e.image, e.name);
            }
          } else if (g.format !== 'free') {
            for (const id of (g.members || []) as string[]) {
              const e = (state.entries || []).find(x => x.id === id);
              if (e) addRef(e.icon || e.image, e.name);
            }
          }
        } else if (s.kind === 'map' && (data.map as Record<string, unknown>).image) {
          const map = data.map as Record<string, unknown>;
          addRef(map.image, map.name);
        } else if (s.kind === 'terms') for (const it of (data.items || []) as { image?: unknown; name?: unknown }[]) addRef(it.image, it.name);
      }

      const resolved = new Map<string, string | null>();
      const skipped: { label: string; reason: string }[] = [];
      let done = 0;
      const total = refs.size;
      for (const [rel, label] of refs.entries()) {
        try {
          const out = await this.images.sheetImage(rel, label);
          resolved.set(rel, out.uri);
        } catch (e) {
          skipped.push({ label: label || '画像', reason: String((e as Error).message || e) });
          resolved.set(rel, null);
        }
        done++;
        onProgress({ phase: 'images', done, total });
      }
      return { model, skipped, resolveAsset: (rel: string): string | null => resolved.get(rel) ?? null };
    });
  }

  async render(options: unknown, onProgress: (p: { phase: string; done: number; total: number }) => void = () => {}): Promise<{ model: SlideModel; skipped: { label: string; reason: string }[]; pngs: Buffer[]; slides: SlideMeta[]; sizes: number[]; overflow: number; over20: boolean; overX: number }> {
    if (this.busy) fail('作成中です。終わってからもう一度操作してください');
    this.busy = true;
    try {
      const { model, skipped, resolveAsset } = await this.model(options, onProgress);
      if (!model.slides.length) {
        return { model, skipped, pngs: [], slides: [], sizes: [], overflow: 0, over20: false, overX: 0 };
      }
      const html = Slides.renderSlidesHTML(model, resolveAsset);
      const { pngs, overflow, info } = await capture(this.electron, html, model, {
        paginate: Slides.PAGINATE,
        onProgress,
      });
      const sizes = pngs.map((png: Buffer) => png.length);
      return {
        model,
        skipped,
        pngs,
        slides: info?.slides || model.slides.map((s, i) => ({ pageNo: i + 1, chapKey: s.chapKey, chapLabel: s.chapLabel, title: s.title })),
        sizes,
        overflow: overflow || 0,
        over20: pngs.length > 20,
        overX: sizes.filter((size) => size > X_LIMIT).length,
      };
    } finally {
      this.busy = false;
    }
  }

  async save(parentDir: string, pngs: Buffer[], slideMeta: SlideMeta[] = [], worldTitle = 'OuiP', date = new Date()): Promise<Record<string, unknown>> {
    if (!Array.isArray(pngs) || !pngs.length) fail('保存する画像がありません');
    const { parent, inside } = await this.checkDestination(parentDir);
    const baseName = safeFolderName(worldTitle, date);

    let folder: string | null = null;
    for (let suffix = 1; suffix < 1000; suffix++) {
      const name = suffix === 1 ? baseName : `${baseName}-${suffix}`;
      const candidate = path.join(parent, name);
      try {
        await fs.lstat(candidate);
        continue;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
      try {
        await fs.mkdir(candidate, { recursive: false });
        folder = candidate;
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue;
        throw e;
      }
    }
    const created: string = folder ?? fail('保存先フォルダーを作れませんでした');
    if (inside(await fs.realpath(created))) fail('創作データのフォルダー外へ書き出してください');

    const targets = pngs.map((_png, i) => path.join(created, safeSlideFileName(i, pngs.length, slideMeta[i] || { chapKey: '', chapLabel: '', title: '' })));
    for (const target of targets) {
      try {
        const stat = await fs.lstat(target);
        if (stat.isSymbolicLink() || !stat.isFile()) fail('リンクや通常ファイル以外には保存できません');
        fail(`同じ名前のファイルがあります（${path.basename(target)}）`);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
    for (const [i, target] of targets.entries()) {
      const temp = target + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
      try {
        await fs.writeFile(temp, pngs[i]!, { flag: 'wx' });
        await fs.rename(temp, target);
      } finally {
        await fs.rm(temp, { force: true });
      }
    }
    const sizes = pngs.map((png) => png.length);
    return {
      saved: true,
      folder: created,
      folderName: path.basename(created),
      files: targets.map((t) => path.basename(t)),
      sizes,
      overX: sizes.filter((size) => size > X_LIMIT).length,
      over20: pngs.length > 20,
    };
  }
}
module.exports = { SlideExport, safeFolderName, safeSlideFileName, safeName, X_LIMIT }
export type SlideExportModuleApi = {
  SlideExport: typeof SlideExport;
  safeFolderName: typeof safeFolderName;
  safeSlideFileName: typeof safeSlideFileName;
  safeName: typeof safeName;
  X_LIMIT: typeof X_LIMIT;
};
;
