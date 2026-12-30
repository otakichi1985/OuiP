"use strict";
// キャラの画像の書き出し画面。載せるものを選び、仕上がりを見てから保存する。
// 選択はこのフォームだけが持つ。本体へはキャラのIDと選んだ項目だけを渡し、本体が保存データから組み立てる。
declare const $: (id: string) => HTMLElement;
declare const esc: (value: unknown) => string;
declare const toast: (message: string) => void;
declare const UIAccess: { reportError(message: string, form?: Element | null): void };
declare const S: { world: Record<string, unknown>; entries: SheetEntry[] };
declare const ImageSet: { list(entry: unknown): { image: string; caption?: string }[] } | undefined;
declare const Icons: { icon(name: string): string; decorate(root: ParentNode): void };
type SheetEntry = {
  id: string; name?: string; desc?: string; image?: string | null; icon?: string | null;
  tags?: Record<string, string[]>; tagPositions?: Record<string, string>;
  sections?: { title?: string; text?: string }[]; fields?: unknown[];
};
type SheetOptions = {
  size: string; author: string; image: boolean; imagePath: string; desc: boolean; stats: boolean; fields: boolean; credit: boolean;
  tags: string[]; sections: number[];
};
type SheetDefaults = { options: SheetOptions; sizes: Record<string, { width: number; height: number; label: string }> };
type SheetPreview = { pages: string[]; sizes: number[]; skipped?: { label: string }[]; overflow?: boolean };
type SheetExportResult = { files: string[]; overX?: number; skipped?: { label: string }[] };
type SheetApi = {
  sheetDefaults(id: string): Promise<SheetDefaults>;
  previewSheet(id: string, options: SheetOptions): Promise<SheetPreview>;
  exportSheet(id: string, options: SheetOptions): Promise<SheetExportResult | null>;
  [key: string]: unknown;
};
type SheetDeps = {
  document: Document;
  $: (id: string) => HTMLElement;
  esc: (value: unknown) => string;
  api: SheetApi;
  toast: (message: string) => void;
  reportError: (message: string, form?: Element | null) => void;
  getState: () => typeof S;
};
type SheetExportUI = { open(id: string): Promise<void>; read(): SheetOptions };
export type SheetExportFactory = { createSheetExportUI(deps: SheetDeps): SheetExportUI };
(function (root: Record<string, unknown>, factory: () => SheetExportFactory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SheetExportUI = api.createSheetExportUI({
    document, $, esc, api: root.ouip as SheetApi, toast,
    reportError: (message, form) => UIAccess.reportError(message, form),
    getState: () => S,
  });
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function (): SheetExportFactory {
  const X_LIMIT = 5 * 1024 * 1024;
  type StatsApi = { itemsOf(stats: unknown): unknown[] };
  type StatusApi = { resolve(entry: unknown, world: unknown): unknown };
  // Node（試験・書き出し本体）ではrequire、画面では大域のCharacterStatsを使う。
  const CharacterStats: StatsApi = typeof module === 'object' && module.exports ? require('./character-stats.ts') as StatsApi : (globalThis as unknown as { CharacterStats: StatsApi }).CharacterStats;
  const StatusModel: StatusApi = typeof module === 'object' && module.exports ? require('./status-model.ts') as StatusApi : (globalThis as unknown as { StatusModel: StatusApi }).StatusModel;
  function createSheetExportUI({ document, $, esc, api, toast, reportError, getState }: SheetDeps): SheetExportUI {
    let current: { id: string } | null = null, timer: ReturnType<typeof setTimeout> | undefined, serial = 0, previewing: Promise<void> = Promise.resolve();
    const need = <T extends (...args: never[]) => unknown>(name: string): T => { if (typeof api[name] !== 'function') throw new Error('この機能を使うには本体の更新が必要です。編集を OK で終えて、閉じて開き直してください'); return api[name] as T; };
    function read(): SheetOptions {
      const form = $('sheet-form'), checked = (key: string): boolean => !!(form.querySelector(`[data-sheet="${key}"]`) as HTMLInputElement | null)?.checked;
      return {
        size: (form.querySelector('[name="sheet-size"]:checked') as HTMLInputElement | null)?.value || 'square',
        author: ($('sheet-author') as HTMLInputElement).value,
        image: checked('image'), imagePath: ($('sheet-image') as HTMLInputElement | null)?.value || '', desc: checked('desc'), stats: checked('stats'), fields: checked('fields'), credit: checked('credit'),
        tags: [...form.querySelectorAll<HTMLInputElement>('[data-sheet-tag]:checked')].map((input) => input.value),
        sections: [...form.querySelectorAll<HTMLInputElement>('[data-sheet-section]:checked')].map((input) => Number(input.value)),
      };
    }
    async function open(id: string): Promise<void> {
      try {
        const entry = getState().entries.find((e) => e.id === id); if (!entry) return;
        const { options, sizes } = await need<(id: string) => Promise<SheetDefaults>>('sheetDefaults')(id);
        current = { id };
        const box = (key: string, label: string, on: boolean, disabled = false, note = ''): string => `<label><input type="checkbox" data-sheet="${key}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}>${esc(label)}${note ? `<span class="small muted">${esc(note)}</span>` : ''}</label>`;
        const tags = Object.keys(entry.tags || {}), sections = entry.sections || [];
        const imageItems = typeof ImageSet !== 'undefined' ? ImageSet.list(entry) : [];
        const viewer = $('viewer');
        viewer.classList.remove('image-editor', 'site-export-viewer', 'bs-incoming-viewer', 'slide-export-viewer'); viewer.classList.add('sheet-export-viewer');
        viewer.innerHTML = `<div class="vh"><h3 id="vt">${esc(entry.name || 'キャラ')}の人物シートを書き出す</h3><button class="b quiet icon-btn" type="button" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div>
          <form id="sheet-form"><div class="sheet-body"><div class="sheet-options">
            <fieldset><legend>大きさ</legend>${Object.entries(sizes).map(([key, size]) => `<label><input type="radio" name="sheet-size" value="${esc(key)}" ${options.size === key ? 'checked' : ''}>${esc(size.label)}<span class="small muted">${size.width}×${size.height}</span></label>`).join('')}</fieldset>
            <label class="sheet-author" for="sheet-author">作者名</label><input id="sheet-author" class="inp" maxlength="200" autocomplete="off" value="${esc(options.author)}">
            <p class="small muted">${options.author ? '概要の作者名が入っています。ここで変えても概要は変わりません。' : '概要に作者名がありません。ここに入れると、この書き出しにだけ載ります。'}</p>
            <fieldset><legend>載せるもの</legend>
              ${box('image', 'イラスト', options.image, !entry.image, entry.image ? '' : '（イラストがありません）')}
              ${imageItems.length > 1 ? `<label class="sheet-image-pick">使うイラスト<select id="sheet-image">${imageItems.map((item, i) => `<option value="${esc(item.image)}" ${(options.imagePath || entry.image) === item.image ? 'selected' : ''}>${esc(item.caption || `イラスト${i + 1}`)}</option>`).join('')}</select></label>` : ''}
              ${box('desc', '説明', options.desc, !String(entry.desc || '').trim())}
              ${tags.length ? `<div class="sheet-group"><span class="small muted">基本情報・タグ</span>${tags.map((key) => `<label><input type="checkbox" data-sheet-tag value="${esc(key)}" ${options.tags.includes(key) ? 'checked' : ''}>${esc(key)}${(entry.tagPositions?.[key] ?? 'below') === 'hidden' ? '<span class="small muted">（カードで非表示）</span>' : ''}</label>`).join('')}</div>` : ''}
              ${box('stats', 'ステータス', options.stats, !CharacterStats.itemsOf(StatusModel.resolve(entry, getState().world)).length)}
              ${sections.length ? `<div class="sheet-group"><span class="small muted">文章</span>${sections.map((s, i) => `<label><input type="checkbox" data-sheet-section value="${i}" ${options.sections.includes(i) ? 'checked' : ''}>${esc(s.title || '（見出しなし）')}</label>`).join('')}</div>` : ''}
              ${box('fields', '設定項目（未定は空欄と番号）', options.fields, !(entry.fields || []).length)}
              ${box('credit', '「OuiPで作成」を入れる', options.credit)}
            </fieldset>
          </div><div class="sheet-preview"><p class="small muted" id="sheet-status" role="status">仕上がりを作成しています…</p><div class="busy-bar" id="sheet-busy" hidden><span></span></div><div id="sheet-pages"></div></div></div>
          <div class="modal-actions row"><button class="b quiet" type="button" data-vclose>キャンセル</button><button class="b primary" type="submit">人物シートを書き出す</button></div></form>`;
        if (typeof Icons !== "undefined" && Icons && Icons.decorate) Icons.decorate(viewer);
        $('veil').hidden = false;
        viewer.querySelector<HTMLElement>('[name="sheet-size"]:checked')?.focus();
        preview();
      } catch (error) { reportError(String((error as Error).message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    }
    // 選択を変えるたびに作り直す。古い結果が後から届いても、最新の選択の分だけを表示する。
    function preview(): void {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!current || !$('sheet-form')) return;
        const mine = ++serial, options = read();
        $('sheet-status').textContent = '仕上がりを作成しています…';
        if ($('sheet-busy')) $('sheet-busy').hidden = false;
        previewing = previewing.catch(() => {}).then(async () => {
          try {
            const result = await need<(id: string, options: SheetOptions) => Promise<SheetPreview>>('previewSheet')(current!.id, options);
            if (mine !== serial || !$('sheet-pages')) return;
            const over = result.sizes.filter((size) => size > X_LIMIT).length;
            const skipped = result.skipped || [];
            const skippedText = skipped.length ? ` 読めなかった画像${skipped.length}枚（${skipped.map((s) => s.label).join('、')}）を除いています。` : '';
            $('sheet-pages').innerHTML = result.pages.map((src, i) => `<figure><img src="${esc(src)}" alt="${i + 1}枚目の仕上がり"><figcaption>${result.pages.length > 1 ? `${i + 1}/${result.pages.length}` : '1枚'} ・ ${Math.ceil(result.sizes[i]! / 1024)}KB</figcaption></figure>`).join('');
            $('sheet-status').textContent = `${result.pages.length}枚になります。入りきらない分は、文字を小さくせず次の画像へ続けます。` + (over ? ` Xには5MBまでの画像しか載せられません（${over}枚が超えています）。` : '') + (result.overflow ? ' ステータスなど1つの塊がページに入りきらず、端が切れています。' : '') + skippedText;
            if ($('sheet-busy')) $('sheet-busy').hidden = true;
          } catch (error) {
            if (mine !== serial || !$('sheet-status')) return;
            $('sheet-status').textContent = '仕上がりを作れませんでした: ' + String((error as Error).message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
            if ($('sheet-busy')) $('sheet-busy').hidden = true;
          }
        });
      }, 350);
    }
    for (const type of ['change', 'input']) document.addEventListener(type, (ev) => { if ((ev.target as Element | null)?.closest?.('#sheet-form')) preview(); });
    document.addEventListener('submit', async (ev) => {
      const form0 = ev.target as HTMLFormElement;
      if (form0.id !== 'sheet-form') return;
      ev.preventDefault(); const form = form0; if (form.dataset.submitting || !current) return;
      const controls = [...$('viewer').querySelectorAll<HTMLInputElement | HTMLButtonElement>('button,input')].map((el) => [el, el.disabled] as const);
      form.dataset.submitting = '1'; controls.forEach(([el]) => { el.disabled = true; });
      $('sheet-status').textContent = '画像を作成しています…';
      if ($('sheet-busy')) $('sheet-busy').hidden = false;
      try {
        clearTimeout(timer); serial++; await previewing.catch(() => {});
        const result = await need<(id: string, options: SheetOptions) => Promise<SheetExportResult | null>>('exportSheet')(current.id, read());
        if (!result) { $('sheet-status').textContent = '書き出しをやめました。選んだ内容は残っています。'; return; }
        $('veil').hidden = true; $('viewer').classList.remove('sheet-export-viewer'); current = null;
        const skipped = result.skipped || [];
        toast(`${result.files.length}枚を書き出しました（${result.files.join('、')}）` + (result.overX ? `。うち${result.overX}枚は5MBを超えるので、Xには載せられません` : '') + (skipped.length ? `。読めなかった画像${skipped.length}枚（${skipped.map((s) => s.label).join('、')}）を除きました` : ''));
      } catch (error) {
        reportError(String((error as Error).message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') + '。選んだ内容は残っています。', form);
        $('sheet-status').textContent = '書き出せませんでした。';
      } finally {
        if ($('sheet-busy')) $('sheet-busy').hidden = true;
        delete form.dataset.submitting; controls.forEach(([el, disabled]) => { if (el.isConnected) el.disabled = disabled; });
      }
    });
    return { open, read };
  }
  return { createSheetExportUI };
});
