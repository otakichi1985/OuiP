"use strict";
// 概要スライド（連番 PNG）書き出しモーダル。左で縦横比と章を選び、右でプレビューと 20 枚目安を確認してフォルダーへまとめて保存する。
declare const $: (id: string) => HTMLElement;
declare const esc: (value: unknown) => string;
declare const toast: (message: string) => void;
declare const UIAccess: { reportError(message: string, form?: Element | null): void };
declare const S: { world: Record<string, unknown>; entries: unknown[] };
declare const ndrag: unknown;
declare const Icons: { icon(name: string): string; decorate(root: ParentNode): void };
declare const freeGraphDrag: unknown;
declare const timelineController: { waitForSave(): Promise<unknown> };
declare const storyUI: { waitForSave?(): Promise<unknown> } | undefined;

type SlideChapter = { key: string; enabled: boolean };
type SlideOptions = {
  size: string;
  chapters: SlideChapter[];
  rosterGrouping: string;
  rosterTag: string;
  rosterImage: boolean;
  rosterTags: boolean;
  rosterStats: boolean;
  pickupIds: string[];
  pickupHeroStats: string;
  pickupHeroStatsFormat: string;
  author: string;
  showPageNumber: boolean;
  showOpenNumbers: boolean;
  credit: boolean;
};
type SlideChapterMeta = { key: string; label?: string; count?: number };
type SlideDefaults = {
  worldTitle: string;
  sizes: Record<string, { label: string; width: number; height: number }>;
  options: SlideOptions;
  tags?: string[];
  organizationsCount?: number;
  people?: { id: string; name: string }[];
  statusSets?: { id: string; name: string }[];
  hasHeroStats?: boolean;
  chapters?: SlideChapterMeta[];
};
type SlidePreview = {
  pages: string[];
  sizes: number[];
  slides: { pageNo: number; chapLabel: string; title: string }[];
  chapterCounts: Record<string, number>;
  overflow: number;
  skipped?: { label: string }[];
  over20: boolean;
  overX: number;
};
type SlideCurrent = {
  defaults: SlideDefaults;
  options: SlideOptions | null;
  activeIndex: number;
  lastPreview: SlidePreview | null;
};
type SlideExportResult = {
  folderName: string;
  pages: number;
  over20?: boolean;
  overX?: number;
  skipped?: { label: string }[];
};
type SlideApi = {
  onExportProgress?: (cb: (p: { phase: string; done: number; total: number } | null) => void) => () => void;
  [key: string]: unknown;
};
type SlideDeps = {
  document: Document;
  $: (id: string) => HTMLElement;
  esc: (value: unknown) => string;
  api: SlideApi;
  toast: (message: string) => void;
  reportError: (message: string, form?: Element | null) => void;
  getState: () => typeof S;
  isEditing: () => boolean;
  waitForSaves: () => Promise<void>;
};
type SlideExportUI = { open(): Promise<void>; read(): SlideOptions | null };
export type SlideExportFactory = { createSlideExportUI(deps: SlideDeps): SlideExportUI };
(function (root: Record<string, unknown>, factory: () => SlideExportFactory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SlideExportUI = api.createSlideExportUI({
    document, $, esc, api: root.ouip as SlideApi, toast,
    reportError: (message, form) => UIAccess.reportError(message, form),
    getState: () => S,
    isEditing: () => !!(ndrag || freeGraphDrag),
    waitForSaves: async () => { await timelineController.waitForSave(); if (typeof storyUI !== 'undefined' && storyUI?.waitForSave) await storyUI.waitForSave(); },
  });
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function (): SlideExportFactory {
  const CHAPTER_LABELS: Record<string, string> = {
    cover: '表紙・概要',
    roster: '人物（名鑑）',
    pickup: '人物（個別ピックアップ）',
    organizations: '組織',
    graphs: '関係図',
    maps: '地図',
    timeline: '年表',
    terms: '用語・場所',
    stories: '小説・プロット（あらすじのみ）',
  };

  function createSlideExportUI({ document, $, esc, api, toast, reportError, getState, isEditing, waitForSaves }: SlideDeps): SlideExportUI {
    let current: SlideCurrent | null = null, timer: ReturnType<typeof setTimeout> | undefined, serial = 0, previewing: Promise<void> = Promise.resolve();
    const need = <T extends (...args: never[]) => unknown>(name: string): T => {
      if (typeof api[name] !== 'function') throw new Error('この機能を使うには本体の更新が必要です。編集を OK で終えて、閉じて開き直してください');
      return api[name] as T;
    };
    const cleanErr = (err: unknown): string => String((err as Error | null | undefined)?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

    function read(): SlideOptions | null {
      const form = $('slide-export-form');
      if (!form || !current || !current.options) return null;
      const opts = current.options;
      const chapters = [...form.querySelectorAll<HTMLInputElement>('[data-slide-chap]')].map(input => ({
        key: input.dataset.slideChap || '',
        enabled: !!input.checked && !input.disabled,
      }));
      const rosterGrouping = (form.querySelector<HTMLSelectElement>('[data-slide-roster="grouping"]')?.value) || opts.rosterGrouping;
      const rosterTag = form.querySelector<HTMLSelectElement>('[data-slide-roster="tag"]')?.value ?? opts.rosterTag;
      const checkedBool = (sel: string, fallback: boolean): boolean => {
        const el = form.querySelector<HTMLInputElement>(sel);
        return el ? !!el.checked : fallback;
      };
      const heroStats = form.querySelector<HTMLSelectElement>('[data-slide-pickup-opt="heroStats"]')?.value ?? opts.pickupHeroStats;
      const heroStatsFormat = form.querySelector<HTMLSelectElement>('[data-slide-pickup-opt="heroStatsFormat"]')?.value ?? opts.pickupHeroStatsFormat;
      return {
        size: form.querySelector<HTMLInputElement>('[name="slide-size"]:checked')?.value || 'portrait',
        chapters,
        rosterGrouping,
        rosterTag: rosterGrouping === 'tag' ? rosterTag : '',
        rosterImage: checkedBool('[data-slide-roster="image"]', opts.rosterImage),
        rosterTags: checkedBool('[data-slide-roster="tags"]', opts.rosterTags),
        rosterStats: checkedBool('[data-slide-roster="stats"]', opts.rosterStats),
        pickupIds: [...form.querySelectorAll<HTMLInputElement>('[data-slide-pickup]:checked')].map(el => el.dataset.slidePickup || ''),
        pickupHeroStats: heroStats || 'auto',
        pickupHeroStatsFormat: heroStatsFormat || 'auto',
        author: ($('slide-author') as HTMLInputElement | null)?.value ?? '',
        showPageNumber: checkedBool('[data-slide-meta="showPageNumber"]', true),
        showOpenNumbers: checkedBool('[data-slide-meta="showOpenNumbers"]', true),
        credit: checkedBool('[data-slide-meta="credit"]', true),
      };
    }

    function chapterSummary(key: string, count: number | undefined, o: SlideOptions, defaults: SlideDefaults): string {
      if (key === 'cover') return '世界の名前・メイン画像・作者コメント・未定の案内';
      if (key === 'roster') {
        const tagOpts = defaults.tags || [];
        const canTag = tagOpts.length > 0;
        const canOrg = (defaults.organizationsCount || 0) > 0;
        return `<label>まとめ方<select data-slide-roster="grouping">
          <option value="tag"${o.rosterGrouping === 'tag' ? ' selected' : ''}${canTag ? '' : ' disabled'}>タグごとに束ねる</option>
          <option value="organization"${o.rosterGrouping === 'organization' ? ' selected' : ''}${canOrg ? '' : ' disabled'}>組織ごとに束ねる</option>
          <option value="order"${o.rosterGrouping === 'order' ? ' selected' : ''}>一覧の並び順</option>
        </select></label>
        ${o.rosterGrouping === 'tag' && canTag ? `<label>束ねるタグ<select data-slide-roster="tag">${tagOpts.map(t => `<option value="${esc(t)}"${t === o.rosterTag ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : ''}
        <div class="slide-inline-checks">
          <label><input type="checkbox" data-slide-roster="image"${o.rosterImage ? ' checked' : ''}>イラスト</label>
          <label><input type="checkbox" data-slide-roster="tags"${o.rosterTags ? ' checked' : ''}>主要タグ</label>
          <label><input type="checkbox" data-slide-roster="stats"${o.rosterStats ? ' checked' : ''}>ミニステータス</label>
        </div>`;
      }
      if (key === 'pickup') {
        const people = defaults.people || [];
        if (!people.length) return '対象となる人物がいません';
        const picked = new Set(o.pickupIds || []);
        const statusSets = defaults.statusSets || [];
        const heroControls = o.size === 'landscape' && defaults.hasHeroStats
          ? `<div class="slide-pickup-stats-opts">
              <label>画像横のステータス（16:9）<select data-slide-pickup-opt="heroStats">
                <option value="auto"${o.pickupHeroStats === 'auto' ? ' selected' : ''}>先頭を自動</option>
                ${statusSets.map(s => `<option value="${esc(s.id)}"${o.pickupHeroStats === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
                <option value="none"${o.pickupHeroStats === 'none' ? ' selected' : ''}>置かない（本文に出す）</option>
              </select></label>
              ${o.pickupHeroStats !== 'none' ? `<label>表示の形<select data-slide-pickup-opt="heroStatsFormat">
                <option value="auto"${o.pickupHeroStatsFormat === 'auto' ? ' selected' : ''}>項目の設定どおり</option>
                <option value="radar"${o.pickupHeroStatsFormat === 'radar' ? ' selected' : ''}>レーダーグラフ</option>
                <option value="bars"${o.pickupHeroStatsFormat === 'bars' ? ' selected' : ''}>棒グラフ</option>
              </select></label>` : ''}
            </div>`
          : '';
        return `<span>選んだ主力キャラだけ 1人 1枚で詳しく載せます</span>
          ${heroControls}
          <div class="slide-pick-list">${people.map(p => `<label class="slide-pick-chip"><input type="checkbox" data-slide-pickup="${esc(p.id)}"${picked.has(p.id) ? ' checked' : ''}>${esc(p.name)}</label>`).join('')}</div>`;
      }
      if (key === 'organizations') return `2〜4 組織 / 枚（対象 ${count}件）`;
      if (key === 'graphs') return `1 図 / 枚（対象 ${count}件）`;
      if (key === 'maps') return `1 地図 / 枚（対象 ${count}件）`;
      if (key === 'timeline') return `時代区分ごとに自動分割（対象 ${count}件）`;
      if (key === 'terms') return `4〜6 項目 / 枚で要約（対象 ${count}件）`;
      if (key === 'stories') return `ネタバレ防止のため既定オフ。あらすじと章見出しまで（本文は載せません・対象 ${count}件）`;
      return '';
    }

    function renderChapters(): void {
      const host = $('slide-chapter-list');
      if (!host || !current || !current.options) return;
      const { options: o, defaults, lastPreview } = current;
      const metaMap = new Map<string, SlideChapterMeta>((defaults.chapters || []).map(c => [c.key, c]));
      const counts: Record<string, number> = lastPreview?.chapterCounts || {};
      host.innerHTML = o.chapters.map((c, idx) => {
        const meta = metaMap.get(c.key) || { key: c.key, label: CHAPTER_LABELS[c.key] || c.key, count: 0 };
        const unavailable = c.key !== 'cover' && meta.count === 0;
        const checked = !unavailable && !!c.enabled;
        const pageBadge = unavailable ? '0件' : (checked && Number.isInteger(counts[c.key]) ? `${counts[c.key]}枚` : (checked ? '…' : 'オフ'));
        return `<div class="slide-chapter-row${checked ? '' : ' is-off'}">
          <div class="slide-chapter-top">
            <label><input type="checkbox" data-slide-chap="${esc(c.key)}"${checked ? ' checked' : ''}${unavailable ? ' disabled' : ''}>${esc(meta.label)}</label>
            <span class="slide-chapter-pages" data-chap-pages="${esc(c.key)}">${esc(pageBadge)}</span>
            <span class="slide-chapter-move">
              <button type="button" class="b quiet sm slide-move-btn" data-slide-move="up" data-chap="${esc(c.key)}" aria-label="${esc(meta.label)}を上へ" title="上へ"${idx === 0 ? ' disabled' : ''}>↑</button>
              <button type="button" class="b quiet sm slide-move-btn" data-slide-move="down" data-chap="${esc(c.key)}" aria-label="${esc(meta.label)}を下へ" title="下へ"${idx === o.chapters.length - 1 ? ' disabled' : ''}>↓</button>
            </span>
          </div>
          <div class="slide-chapter-sub">${chapterSummary(c.key, meta.count, o, defaults)}</div>
        </div>`;
      }).join('');
    }

    function hasAnySelectedContent(o: SlideOptions, defaults: SlideDefaults): boolean {
      const metaMap = new Map<string, SlideChapterMeta>((defaults.chapters || []).map(c => [c.key, c]));
      return o.chapters.some(c => {
        if (!c.enabled) return false;
        if (c.key === 'cover') return true;
        if (c.key === 'pickup') return (o.pickupIds || []).length > 0;
        return (metaMap.get(c.key)?.count || 0) > 0;
      });
    }

    function renderPreviewState(): void {
      if (!current || !$('slide-export-form')) return;
      const bar = $('slide-status-bar');
      const pill = $('slide-count-pill');
      const text = $('slide-status-text');
      const stage = $('slide-stage');
      const thumbs = $('slide-thumbs');
      const submit = $('slide-export-submit') as HTMLButtonElement;
      const prev = current.lastPreview;

      bar.classList.remove('is-warn', 'is-error');
      if (!prev) return;
      const total = prev.pages.length;

      if (total === 0) {
        pill.textContent = '0 / 20 枚';
        text.textContent = '載せる章を 1 つ以上選ぶと、ここにスライドの仕上がりが表示されます。';
        stage.innerHTML = `<div class="slide-state-box"><h4>書き出す章が選ばれていません</h4><p>左の一覧から「表紙・概要」や「人物（名鑑）」にチェックを入れてください。</p></div>`;
        thumbs.innerHTML = '';
        submit.disabled = true;
        submit.textContent = '連番 PNG を書き出す（0枚）';
        return;
      }

      if (total > 20) {
        bar.classList.add('is-warn');
        pill.textContent = `${total} / 20 枚（超過）`;
        text.textContent = `X の 1 投稿上限（20枚）を ${total - 20} 枚超えています。書き出しはできますが、分けて投稿するかまとめ方を調整してください。`;
      } else {
        pill.textContent = `${total} / 20 枚`;
        text.textContent = 'X の 1 投稿（最大 20 枚）に収まります。1枚 5MB 以内の目安も確認しています。';
      }
      if (prev.overX) text.textContent += ` 注意: ${prev.overX} 枚が 5MB を超えています。`;
      if (prev.skipped?.length) text.textContent += ` 読めなかった画像 ${prev.skipped.length} 枚を除いています。`;
      if (prev.overflow) text.textContent += ' 枠に入りきらなかった箇所があります。';

      if (current.activeIndex >= total) current.activeIndex = 0;
      const activeSrc = prev.pages[current.activeIndex] || '';
      const activeMeta = prev.slides[current.activeIndex] || { pageNo: current.activeIndex + 1, chapLabel: '', title: '' };
      const sizeKB = Math.ceil((prev.sizes[current.activeIndex] || 0) / 1024);
      stage.innerHTML = `<img class="slide-preview-img" src="${esc(activeSrc)}" alt="${esc(activeMeta.chapLabel)} ${esc(activeMeta.title)}（${current.activeIndex + 1}/${total}枚目 ・ ${sizeKB}KB）">`;

      const pad = Math.max(2, String(total).length);
      const activeIndex = current.activeIndex;
      thumbs.innerHTML = prev.slides.map((s, i) => `
        <button type="button" class="b quiet sm slide-thumb-btn" data-slide-thumb="${i}" aria-current="${i === activeIndex ? 'true' : 'false'}">
          <span class="slide-thumb-no">${String(i + 1).padStart(pad, '0')} / ${String(total).padStart(pad, '0')}</span>
          <span class="slide-thumb-name">${esc(s.chapLabel)}: ${esc(s.title)}</span>
        </button>`).join('');

      submit.disabled = false;
      submit.textContent = `連番 PNG を書き出す（${total}枚）`;
    }

    function setBusyUI(on: boolean, label = 'スライドを作成しています…', percent = 0): void {
      const busyBar = $('slide-busy');
      const prog = $('slide-progress');
      const track = prog?.querySelector<HTMLElement>('.export-progress-track span');
      const progLabel = $('slide-progress-label');
      if (busyBar) busyBar.hidden = !on;
      if (prog) prog.hidden = !on;
      if (track?.style) track.style.setProperty('--p', String(Math.max(0, Math.min(100, percent)) / 100));
      if (progLabel) progLabel.textContent = on ? label : '';
    }

    function preview(delay = 250): void {
      clearTimeout(timer);
      if (!current || !$('slide-export-form')) return;
      current.options = read();
      if (!current.options || !hasAnySelectedContent(current.options, current.defaults)) {
        serial++;
        current.lastPreview = {
          pages: [], sizes: [], slides: [],
          chapterCounts: Object.fromEntries(Object.keys(CHAPTER_LABELS).map(k => [k, 0])) as Record<string, number>,
          overflow: 0, skipped: [], over20: false, overX: 0,
        };
        renderChapters();
        renderPreviewState();
        setBusyUI(false);
        return;
      }

      timer = setTimeout(() => {
        if (!current || !$('slide-export-form')) return;
        const mine = ++serial;
        const opts = current.options!;
        $('slide-status-text').textContent = 'スライドの仕上がりを作成しています…';
        if ($('slide-busy')) $('slide-busy').hidden = false;
        previewing = previewing.catch(() => {}).then(async () => {
          try {
            const result = await need<(opts: SlideOptions) => Promise<SlidePreview>>('previewSlides')(opts);
            if (mine !== serial || !$('slide-export-form') || !current) return;
            current.lastPreview = result;
            renderChapters();
            renderPreviewState();
          } catch (error) {
            if (mine !== serial || !$('slide-status-bar')) return;
            $('slide-status-bar').classList.add('is-error');
            $('slide-count-pill').textContent = '作成失敗';
            $('slide-status-text').textContent = '仕上がりを作れませんでした: ' + cleanErr(error);
          } finally {
            if (mine === serial && $('slide-busy')) $('slide-busy').hidden = true;
          }
        });
      }, delay);
    }

    async function open(): Promise<void> {
      if (document.querySelector('#drawer:not([hidden]) form, #veil:not([hidden]) form, #veil:not([hidden]) #memo-ed, [data-ui-keep][data-dirty]') || isEditing()) {
        reportError('編集を OK かキャンセルで終えてから、概要スライドを書き出してください。');
        return;
      }
      try {
        const defaults = await need<() => Promise<SlideDefaults>>('slideDefaults')();
        current = {
          defaults,
          options: structuredClone(defaults.options),
          activeIndex: 0,
          lastPreview: null,
        };
        const viewer = $('viewer');
        viewer.classList.remove('image-editor', 'site-export-viewer', 'bs-incoming-viewer', 'sheet-export-viewer', 'share-picker-viewer', 'settings-viewer', 'attributes-viewer');
        viewer.classList.add('slide-export-viewer');
        const ratioClass: Record<string, string> = { portrait: 'r-portrait', square: 'r-square', landscape: 'r-landscape' };
        const o = current.options!;
        viewer.innerHTML = `<div class="vh"><h3 id="vt">概要スライドを書き出す</h3><span class="small muted slide-world-sub">世界: ${esc(defaults.worldTitle)}</span><button class="b quiet icon-btn" type="button" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div>
          <form id="slide-export-form">
            <div class="slide-export-body">
              <div class="slide-options">
                <fieldset><legend>スライドの縦横比</legend><div class="slide-ratio-group">${Object.entries(defaults.sizes).map(([key, sz]) => `
                  <label class="slide-ratio-opt"><input type="radio" name="slide-size" value="${esc(key)}"${o.size === key ? ' checked' : ''}><span class="slide-ratio-box ${ratioClass[key] || ''}" aria-hidden="true"></span><span class="slide-ratio-title">${esc(sz.label)}</span><span class="slide-ratio-dim">${sz.width}×${sz.height}</span></label>`).join('')}</div></fieldset>
                <fieldset><legend>載せる章と並び順</legend><div class="slide-chapter-list" id="slide-chapter-list"></div></fieldset>
                <fieldset><legend>共通の記載</legend>
                  <div class="slide-meta-fields">
                    <label class="slide-meta-author">作者名<input id="slide-author" class="inp" maxlength="200" autocomplete="off" value="${esc(o.author)}"></label>
                    <label><input type="checkbox" data-slide-meta="showPageNumber"${o.showPageNumber ? ' checked' : ''}>全スライド右上にページ番号（03 / 12）を入れる</label>
                    <label><input type="checkbox" data-slide-meta="showOpenNumbers"${o.showOpenNumbers ? ' checked' : ''}>未定の項目に短い番号（A3 など）と案内を入れる</label>
                    <label><input type="checkbox" data-slide-meta="credit"${o.credit ? ' checked' : ''}>脚注に「OuiPで作成」を入れる</label>
                  </div>
                </fieldset>
              </div>
              <div class="slide-preview-pane">
                <div class="slide-status-bar" id="slide-status-bar" role="status">
                  <span class="slide-count-pill" id="slide-count-pill">作成中</span>
                  <span id="slide-status-text">スライドの仕上がりを作成しています…</span>
                </div>
                <div class="busy-bar" id="slide-busy" hidden><span></span></div>
                <div class="export-progress" id="slide-progress" hidden><div class="export-progress-track"><span></span></div><span class="small muted" id="slide-progress-label" role="status"></span></div>
                <div class="slide-preview-stage" id="slide-stage"><div class="slide-state-box"><h4>仕上がりを作成しています</h4><p>各章のページを割り付けています。</p></div></div>
                <div class="slide-thumb-strip" id="slide-thumbs" aria-label="スライド一覧"></div>
              </div>
            </div>
            <div class="modal-actions row slide-modal-foot">
              <span class="slide-foot-summary" id="slide-foot-summary">保存形式: 選んだフォルダー内に連番 PNG をまとめて保存</span>
              <button class="b quiet" type="button" data-vclose>キャンセル</button>
              <button class="b primary" type="submit" id="slide-export-submit" disabled>連番 PNG を書き出す</button>
            </div>
          </form>`;
        if (typeof Icons !== "undefined" && Icons && Icons.decorate) Icons.decorate(viewer);
        renderChapters();
        $('veil').hidden = false;
        viewer.querySelector<HTMLElement>('[name="slide-size"]:checked')?.focus();
        preview(0);
      } catch (error) {
        reportError(cleanErr(error));
      }
    }

    document.addEventListener('click', ev => {
      const form = $('slide-export-form');
      if (!form || !current) return;
      const target = ev.target as Element;
      const move = target.closest?.('[data-slide-move]') as HTMLElement | null;
      if (move && form.contains(move) && !form.dataset.submitting) {
        current.options = read();
        const key = move.dataset.chap;
        const dir = move.dataset.slideMove === 'up' ? -1 : 1;
        const list = current.options!.chapters;
        const idx = list.findIndex(c => c.key === key);
        const nextIdx = idx + dir;
        if (idx >= 0 && nextIdx >= 0 && nextIdx < list.length) {
          const [item] = list.splice(idx, 1);
          list.splice(nextIdx, 0, item!);
          renderChapters();
          form.querySelector<HTMLElement>(`[data-slide-move="${move.dataset.slideMove}"][data-chap="${key}"]`)?.focus();
          preview(0);
        }
        return;
      }
      const thumb = target.closest?.('[data-slide-thumb]') as HTMLElement | null;
      if (thumb && $('slide-thumbs')?.contains(thumb)) {
        current.activeIndex = Number(thumb.dataset.slideThumb) || 0;
        renderPreviewState();
      }
    });

    for (const type of ['change', 'input'] as const) {
      document.addEventListener(type, ev => {
        const target = ev.target as HTMLInputElement;
        const form = target.closest?.('#slide-export-form');
        if (!form || !current) return;
        if (type === 'change' && target.matches?.('[data-slide-pickup]:checked')) {
          const pickupToggle = form.querySelector<HTMLInputElement>('[data-slide-chap="pickup"]');
          if (pickupToggle && !pickupToggle.disabled) pickupToggle.checked = true;
        }
        if (type === 'change' && target.matches?.('[data-slide-roster="grouping"]')) {
          current.options = read();
          if (current.options!.rosterGrouping === 'tag' && !current.options!.rosterTag && current.defaults.tags?.length) {
            current.options!.rosterTag = current.defaults.tags[0]!;
          }
          renderChapters();
        } else if (type === 'change' && target.matches?.('[name="slide-size"]')) {
          current.options = read();
          renderChapters();
        } else if (type === 'change' && target.matches?.('[data-slide-pickup-opt="heroStats"]')) {
          current.options = read();
          renderChapters();
          form.querySelector<HTMLElement>('[data-slide-pickup-opt="heroStats"]')?.focus();
        }
        preview(type === 'input' ? 300 : 120);
      });
    }

    document.addEventListener('submit', async ev => {
      const form0 = ev.target as HTMLFormElement;
      if (form0.id !== 'slide-export-form') return;
      ev.preventDefault();
      const form = form0;
      if (form.dataset.submitting || !current) return;
      const options = read();
      if (!options || !hasAnySelectedContent(options, current.defaults)) return;

      const controls = [...$('viewer').querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('button,input,select')].map(el => [el, el.disabled] as const);
      form.dataset.submitting = '1';
      controls.forEach(([el]) => { el.disabled = true; });
      $('slide-status-bar').classList.remove('is-error');
      $('slide-status-text').textContent = '保存先フォルダーを選んでいます…';
      setBusyUI(true, '連番 PNG の書き出しを準備しています…', 5);

      let unsubscribe: (() => void) | null = null;
      if (typeof api.onExportProgress === 'function') {
        unsubscribe = api.onExportProgress(p => {
          if (!p) return;
          if (p.phase === 'images') {
            const pct = p.total ? Math.round((p.done / p.total) * 35) : 20;
            setBusyUI(true, `画像を準備しています（${p.done}/${p.total}）`, pct);
          } else if (p.phase === 'capture') {
            const pct = 35 + (p.total ? Math.round((p.done / p.total) * 60) : 50);
            setBusyUI(true, `スライドを書き出しています（${p.done}/${p.total} 枚）`, pct);
            $('slide-status-text').textContent = `スライド画像を作成しています（${p.done} / ${p.total} 枚目）… 終わるまで閉じられません。`;
          }
        });
      }

      try {
        clearTimeout(timer);
        serial++;
        await previewing.catch(() => {});
        await waitForSaves();
        const result = await need<(opts: SlideOptions) => Promise<SlideExportResult | null>>('exportSlides')(options);
        if (!result) {
          $('slide-status-text').textContent = '書き出しをやめました。選んだ内容は残っています。';
          return;
        }
        $('veil').hidden = true;
        $('viewer').classList.remove('slide-export-viewer');
        current = null;
        $('share-menu')?.querySelector<HTMLElement>('summary')?.focus();
        const skipped = result.skipped || [];
        toast(`${result.folderName} に ${result.pages}枚の連番 PNG を書き出しました`
          + (result.over20 ? `（X の 1 投稿上限 20 枚を超えています）` : '')
          + (result.overX ? `。うち ${result.overX} 枚は 5MB を超えるため X へ貼れません` : '')
          + (skipped.length ? `。読めなかった画像 ${skipped.length} 枚を除きました` : ''));
      } catch (error) {
        const msg = cleanErr(error);
        reportError(msg + '。選んだ内容は残っています。', form);
        $('slide-status-bar')?.classList.add('is-error');
        $('slide-count-pill').textContent = '書き出し失敗';
        $('slide-status-text').textContent = '保存できませんでした: ' + msg;
      } finally {
        unsubscribe?.();
        setBusyUI(false);
        delete form.dataset.submitting;
        controls.forEach(([el, disabled]) => { if (el.isConnected) el.disabled = disabled; });
      }
    });

    // 作成中の Escape・背景クリック・閉じる操作を抑止し、選択を取り残さない。
    for (const type of ['keydown', 'click'] as const) {
      document.addEventListener(type, ev => {
        if (!$('slide-export-form')?.dataset.submitting) return;
        if (type === 'keydown' && (ev as KeyboardEvent).key !== 'Escape') return;
        const target = ev.target as Element;
        if (type === 'click' && target.id !== 'veil' && !target.closest('[data-vclose]')) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }, true);
    }

    return { open, read };
  }

  return { createSlideExportUI };
});
