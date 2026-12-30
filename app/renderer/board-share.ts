"use strict";
/* Load after app.js and canvas-tools.js. Backend owns file validation/privacy.
 * Contract: window.BoardShareUI.{install,decorate,setExpanded,setPresentation,
 * close,exportPNG,exportShare,importShare,state}; no dependencies.
 * exportBoardFile()/openBoardFile(): null/false or {canceled:true} = cancel. importBoardSelection(token, choices) writes only chosen items.
 * saveBoardPNG(Uint8Array): same cancellation convention. */
declare const $: (id: string) => HTMLElement;
declare const esc: (value: unknown) => string;
declare const assetURL: (src: string) => string;
declare const run: <T>(fn: () => Promise<T>) => Promise<T>;
declare const S: BsState;
declare const writes: { idle(): Promise<unknown> };
declare const bdrag: unknown;
declare const pan: unknown;
declare let bsel: string | null;
declare let linking: unknown;
declare let lsel: unknown;
declare let penMode: unknown;
declare let cameras: Record<string, BsCamera>;
declare const camera: (key: string) => BsCamera;
declare const applyBoardCamera: () => void;
declare let renderBoard: (...args: any[]) => unknown;
declare let toggleBoard: (on: boolean) => unknown;
declare const drawLinks: () => void;
type BsEntry = { id: string; name?: string; kind?: string; hue?: number | string; reading?: string; desc?: string; image?: string | null; icon?: string | null; duplicate?: boolean; [key: string]: unknown };
type BsBoardItem = { id: string; type: string; ref?: string; text?: string; imageMode?: string; imageId?: string; x?: number; y?: number; [key: string]: unknown };
type BsBoard = { items: BsBoardItem[]; links: { from: string; to: string; [key: string]: unknown }[] };
type BsState = { board: BsBoard; entries: BsEntry[]; [key: string]: unknown };
type BsCamera = { x: number; y: number; z: number };
type BsSelection = { bsel: string | null; linking: unknown; lsel: unknown; penMode: unknown };
type BsApi = {
  exportBoardFile?: () => Promise<{ kept?: number; [key: string]: unknown } | null | false | undefined>;
  openBoardFile?: () => Promise<{ canceled?: boolean; cancelled?: boolean; fileName: string; board: BsBoard; entries: BsEntry[]; images: { path: string; dataURL: string }[]; token: string; [key: string]: unknown }>;
  closeBoardFile?: (token: string) => Promise<unknown> | void;
  importBoardSelection?: (token: string, choices: { entries: Record<string, string>; memos: Record<string, boolean> }) => Promise<{ addedIds: string[]; addedItems: number }>;
  saveBoardPNG?: (bytes: Uint8Array) => Promise<{ canceled?: boolean; cancelled?: boolean } | null | false>;
  readImage?: (rel: string) => Promise<string>;
  [key: string]: unknown;
};
declare const Icons: { icon(name: string): string; decorate(root: ParentNode): void };
type ImageSetApi = { iconSource(entry: unknown): string | null; chosen(entry: unknown, imageId: unknown): string | null };
type ImageCropApi = { style(crop: unknown): string; get(entry: unknown, surface: string): unknown; rect(nw: number, nh: number, crop: unknown, w: number, h: number): { x: number; y: number; w: number; h: number } | null };
type BsSaved = { cameras: Record<string, BsCamera>; bsel: string | null; linking: unknown; lsel: unknown; penMode: unknown; open: boolean; focus: Element | null; mode: string | null };
type BsIncoming = {
  fileName: string; board: BsBoard; entries: BsEntry[]; images: Map<string, string>; token: string; url: string; scale: number;
  choices: { entries: Record<string, string>; memos: Record<string, boolean> };
};
type BsDeps = {
  document: Document;
  window: Window & typeof globalThis;
  $: (id: string) => HTMLElement;
  esc: (value: unknown) => string;
  api: BsApi;
  assetURL: (src: string) => string;
  run: <T>(fn: () => Promise<T>) => Promise<T>;
  getState: () => BsState;
  waitForBoardSave: () => Promise<unknown>;
  isPointerBusy: () => boolean;
  readSelection: () => BsSelection;
  writeSelection: (v: BsSelection) => void;
  cameras: Record<string, BsCamera>;
  camera: (key: string) => BsCamera;
  applyBoardCamera: () => void;
  renderBoard: (...args: any[]) => unknown;
  toggleBoard: (on: boolean) => unknown;
  drawLinks: () => void;
  patchBoard: (p: { render: (orig: (...args: any[]) => unknown) => (...args: any[]) => unknown; toggle: (orig: (on: boolean) => unknown) => (on: boolean) => unknown }) => void;
};
type BoardShareUIApi = {
  install(): void; decorate(): void;
  setExpanded(on: boolean): boolean; setPresentation(on: boolean): boolean; close(): boolean;
  exportPNG(): Promise<unknown>; exportShare(): Promise<unknown>; importShare(): Promise<unknown>;
  readonly state: { mode: string | null; readOnly: boolean; busy: boolean };
};
export type BoardShareFactory = { createBoardShareUI(deps: BsDeps): BoardShareUIApi };
(function (root: Record<string, unknown>, factory: () => BoardShareFactory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    if (!root.BoardShareUI) {
      root.BoardShareUI = api.createBoardShareUI({
        document, window: root as unknown as Window & typeof globalThis, $: $ as (id: string) => any, esc, api: root.ouip as BsApi, assetURL, run,
        getState: () => S as unknown as BsState,
        waitForBoardSave: () => writes.idle(),
        isPointerBusy: () => !!(bdrag || pan),
        readSelection: () => ({ bsel, linking, lsel, penMode }),
        writeSelection: v => { ({ bsel, linking, lsel, penMode } = v); },
        cameras, camera: key => camera(key), applyBoardCamera: () => applyBoardCamera(),
        renderBoard: (...args) => renderBoard(...args), toggleBoard: on => toggleBoard(on), drawLinks: () => drawLinks(),
        patchBoard: ({ render, toggle }) => { renderBoard = render(renderBoard); toggleBoard = toggle(toggleBoard); },
      });
      (root.BoardShareUI as BoardShareUIApi).install();
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function (): BoardShareFactory {
  const imageSet = (): ImageSetApi => (globalThis as unknown as { ImageSet: ImageSetApi }).ImageSet;
  const imageCrop = (): ImageCropApi | undefined => (globalThis as unknown as { ImageCrop?: ImageCropApi }).ImageCrop;
  function createBoardShareUI({ document, window, $, esc, api, assetURL, run, getState, waitForBoardSave, isPointerBusy, readSelection, writeSelection, cameras, camera, applyBoardCamera, renderBoard, toggleBoard, drawLinks, patchBoard }: BsDeps): BoardShareUIApi {
    // 表示は3つ: null（通常）、expanded（拡大表示＝編集できる作業用）、presentation（発表表示＝全画面の閲覧専用）。
    let installed = false, mode: string | null = null, saved: BsSaved | null = null, dragging: { id: number; x: number; y: number; ox: number; oy: number } | null = null, busy = false, expandedFrom: boolean | null = null, idleTimer: ReturnType<typeof setTimeout> | undefined;
    const panel = (): HTMLElement => $("wspanel");
    const wrap = (): HTMLElement => panel().querySelector<HTMLElement>(".boardwrap")!;
    const canceled = (r: any): boolean => r == null || r === false || r.canceled === true || r.cancelled === true;
    const readOnly = (): boolean => mode === "presentation";
    function status(message = "", error = false): void {
      const el = $("bs-status");
      if (el) { el.textContent = message; el.classList.toggle("bs-error", error); }
    }
    function apiMethod(name: string): any {
      if (typeof api[name] !== "function") throw new Error("この機能を使うには本体の更新が必要です。編集を OK で終えて、閉じて開き直してください（" + name + "）");
      return api[name];
    }
    async function action<T>(fn: () => Promise<T>): Promise<T | undefined> {
      if (busy) return;
      busy = true;
      panel().querySelectorAll<HTMLButtonElement>("[data-bs-action]").forEach(b => b.disabled = true);
      status("処理中…");
      if ($("bs-busy")) $("bs-busy").hidden = false;
      try { return await fn(); }
      catch (e) { status("できませんでした: " + String((e as Error).message || e), true); throw e; }
      finally { busy = false; if ($("bs-busy")) $("bs-busy").hidden = true; panel().querySelectorAll<HTMLButtonElement>("[data-bs-action]").forEach(b => b.disabled = false); }
    }
    function decorate(): void {
      const S = getState();
      for (const el of $("board").querySelectorAll<HTMLElement>(".bi")) {
        const n = S.board.items.find(n => n.id === el.dataset.bi);
        if (!n || el.querySelector("textarea")) continue;
        const e = n.type === "entry" ? S.entries.find(e => e.id === n.ref) : null;
        const acts = el.querySelector(".acts");
        el.classList.add("bs-card");
        el.tabIndex = readOnly() ? -1 : 0;
        if (e) {
          const place = e.kind === "場所";
          const mode = place ? "card" : n.imageMode === "icon" ? "icon" : "card";
          const surface = place ? "place" : mode === "icon" ? "icon" : (e.kind === "人物" ? "small" : "card");
          const src = surface === "icon" ? imageSet().iconSource(e) : imageSet().chosen(e, n.imageId);
          const cropApi = imageCrop();
          const cropStyle = cropApi ? cropApi.style(cropApi.get(e, surface)) : "";
          const picture = src ? `<span class="bs-picture${place ? " is-wide" : mode === "icon" ? " is-icon" : ""}"><span class="bs-crop"><img class="bs-image" src="${esc(assetURL(src))}" alt="${esc(e.name)}の画像" draggable="false" style="${cropStyle}"></span></span>` : "";
          const iconSrc = imageSet().iconSource(e);
          const iconStyle = iconSrc && cropApi ? cropApi.style(cropApi.get(e, "icon")) : "";
          // 絵がないときの頭文字は、アプリのカードと同じく人物の色を背景にする。
          const initialStyle = e.kind === "人物" ? ` style="background:hsl(${Number(e.hue) || 0} 45% 62%);color:var(--on-color)"` : "";
          const titleIcon = iconSrc ? `<span class="bs-icon-frame"><img class="bs-icon" src="${esc(assetURL(iconSrc))}" alt="" draggable="false" style="${iconStyle}"></span>` : `<span class="bs-initial"${initialStyle}>${esc([...String(e.name || "")][0] || "")}</span>`;
          const picker = readOnly() || place ? "" : `<label class="small board-image-pick">表示<select data-board-mode="${esc(n.id)}"><option value="card"${mode === "card" ? " selected" : ""}>カード</option><option value="icon"${mode === "icon" ? " selected" : ""}>アイコン</option></select></label>`;
          el.innerHTML = `<span class="k">${esc(e.kind)}</span>${picture}<div class="bs-title">${titleIcon}<b>${esc(e.name)}</b></div>${e.reading ? `<div class="bs-reading">${esc(e.reading)}</div>` : ""}${e.desc ? `<div class="bs-desc">${esc(e.desc)}</div>` : ""}${picker}`;
        } else if (n.type === "memo") el.innerHTML = `<span class="k">メモ</span><div class="bs-memo">${esc(n.text)}</div>`;
        if (acts) el.append(acts);
        el.querySelectorAll("img").forEach(img => img.addEventListener("load", () => drawLinks(), { once: true }));
        el.querySelectorAll("img").forEach(img => img.addEventListener("error", () => {
          if (!el.querySelector(".bs-image-error")) {
            const note = document.createElement("div"); note.className = "bs-image-error";
            note.textContent = "画像を表示できません。PNG 書き出し時に読み込みを確認してください。";
            el.append(note);
          }
          drawLinks();
        }, { once: true }));
      }
      drawLinks();
      const toggle = panel().querySelector<HTMLElement>('[data-bs-action="expand"]');
      if (toggle) { toggle.textContent = mode === "expanded" ? "元の表示" : "拡大表示"; toggle.setAttribute("aria-pressed", String(mode === "expanded")); }
      const present = panel().querySelector<HTMLElement>('[data-bs-action="present"]');
      if (present) { present.textContent = mode === "presentation" ? "スライドショーを終了" : "スライドショー"; present.setAttribute("aria-pressed", String(mode === "presentation")); }
      panel().classList.toggle("bs-expanded", mode === "expanded");
      panel().classList.toggle("bs-present", mode === "presentation");
    }
    function canEnter(): boolean {
      if (isPointerBusy() || !$("veil").hidden || (!$("drawer").hidden && $("ef"))) {
        status("編集を OK かキャンセルで終えてから、表示を切り替えてください。", true); return false;
      }
      return true;
    }
    // 全体が収まるようにカメラを合わせる。発表の開始と「全体」で使う。
    function fitBoard(): void {
      const items = [...$("board").querySelectorAll<HTMLElement>(".bi")], box = wrap(), c = camera("board");
      if (!items.length || !box?.clientWidth) { c.x = 0; c.y = 0; c.z = 1; applyBoardCamera(); return; }
      const left = Math.min(...items.map(el => el.offsetLeft)), top = Math.min(...items.map(el => el.offsetTop));
      const right = Math.max(...items.map(el => el.offsetLeft + el.offsetWidth)), bottom = Math.max(...items.map(el => el.offsetTop + el.offsetHeight));
      const pad = 48, w = box.clientWidth, h = box.clientHeight;
      c.z = Math.max(.2, Math.min(2, (w - pad * 2) / Math.max(1, right - left), (h - pad * 2) / Math.max(1, bottom - top)));
      c.x = (w - (right - left) * c.z) / 2 - left * c.z; c.y = (h - (bottom - top) * c.z) / 2 - top * c.z;
      applyBoardCamera();
    }
    function wake(): void {
      panel().classList.remove("bs-idle"); clearTimeout(idleTimer);
      if (mode === "presentation") idleTimer = setTimeout(() => panel().classList.add("bs-idle"), 2000);
    }
    function endPresentation(): void {
      const restore = saved; saved = null; dragging = null; mode = restore?.mode ?? null;
      clearTimeout(idleTimer); panel().classList.remove("bs-idle");
      if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {});
      if (!restore) return;
      Object.keys(cameras).forEach(k => delete cameras[k]); Object.assign(cameras, restore.cameras);
      writeSelection({ bsel: restore.bsel, linking: restore.linking, lsel: restore.lsel, penMode: restore.penMode });
      renderBoard(); applyBoardCamera(); toggleBoard(restore.open || mode === "expanded");
      if (restore.focus?.isConnected) (restore.focus as HTMLElement).focus();
    }
    function setMode(next: string | null): boolean {
      if (next === mode) return true;
      if (next && !canEnter()) return false;
      if (mode === "presentation") endPresentation();
      if (next === "presentation") {
        // 発表の前の表示（カメラ・選択・開閉・元の表示）を覚え、終了で戻す。
        saved = { cameras: structuredClone(cameras), ...readSelection(), open: !panel().hidden, focus: document.activeElement, mode };
        writeSelection({ bsel: null, linking: null, lsel: null, penMode: false });
        toggleBoard(true); mode = next; renderBoard(); decorate(); fitBoard(); wrap().focus(); wake();
        // 全画面にできない環境（操作の直後でない呼び出しなど）でも、ウィンドウいっぱいの発表表示にはなる。
        (panel() as any).requestFullscreen?.()?.then?.(() => requestAnimationFrame(fitBoard))?.catch?.(() => {});
      } else if (next === "expanded" && mode !== "expanded") {
        expandedFrom = !panel().hidden; toggleBoard(true); mode = next; renderBoard(); wrap().focus();
      } else if (next === null && mode === "expanded") {
        mode = null; const open = expandedFrom; expandedFrom = null; renderBoard(); toggleBoard(open ?? true);
      }
      decorate();
      status(mode === "expanded" ? "拡大表示 · そのまま編集できます。Esc か「元の表示」で戻る" : "");
      return true;
    }
    // 発表の「終了」とEscは、発表の前の表示（通常か拡大表示）へ戻す。
    const leavePresentation = (): boolean => setMode(saved?.mode ?? null);

    async function exportShare(): Promise<unknown> {
      return action(async () => {
        const S = getState();
        apiMethod("exportBoardFile");
        const refs = new Set(S.board.items.filter(n => n.type === "entry").map(n => n.ref));
        const names = S.entries.filter(e => refs.has(e.id)).map(e => e.name || "名前なし");
        if (!window.confirm(`ボードのファイルを書き出しますか？\n\n${names.length}件の設定カード: ${names.join("、") || "なし"}\n\n載せた設定カードの全内容（画像・アイコン・名前・読み・説明・見出しと文章・項目・タグ・詳細）を、非表示の内容も含めて書き出します。メモ・配置・ボードの線も含みます。\n世界の情報・履歴・ボード外への参照・関係図の矢印・地図座標は含みません。\n本文の個人情報などは自動で除かれません。共有前に内容を確認してください。`)) { status("書き出しをやめました"); return; }
        const result = await api.exportBoardFile!() as { kept?: number } | null | false | undefined;
        status(canceled(result) ? "書き出しをやめました" : "ボードを書き出しました" + (result && result.kept ? `。WebPの画像${result.kept}枚は小さくできず、元の大きさのまま入れました` : "")); return result;
      });
    }
    // 受け取ったボードは、まず見るだけで開く。取り込むものを選んでから、選んだ分だけを今のボードへ足す。
    let incoming: BsIncoming | null = null;
    const kindName = (k: unknown): string => ({ 人物: "キャラ", 用語: "用語", 場所: "場所", 出来事: "出来事" } as Record<string, string>)[k as string] || String(k);
    const incomingMemos = (): BsBoardItem[] => incoming!.board.items.filter(i => i.type === "memo");
    async function importShare(): Promise<unknown> {
      if (readOnly()) throw new Error("閲覧専用表示を終了してから読み込んでください。");
      if (!canEnter()) return;
      return action(async () => {
        apiMethod("openBoardFile");
        const opened = await api.openBoardFile!();
        if (canceled(opened)) { status("読み込みをやめました"); return opened; }
        const bytes = await makePNG({ board: opened.board, entries: opened.entries, images: new Map(opened.images.map(i => [i.path, i.dataURL])) });
        // 画面のCSPはdata:画像だけを許すので、blob:ではなくdata:で渡す。
        const url = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(reader.error); reader.readAsDataURL(new Blob([bytes as unknown as BlobPart], { type: "image/png" })); });
        incoming = { ...(opened as unknown as BsIncoming), url, scale: 0,
          // 同じ名前の設定が既にあれば、既定はメモにして二重登録を防ぐ。
          choices: { entries: Object.fromEntries(opened.entries.map(e => [e.id, e.duplicate ? "memo" : "register"])) as Record<string, string>, memos: {} } };
        showIncoming(); status("");
        return opened;
      });
    }
    function showIncoming(): void {
      const v = $("viewer"), close = '<button class="b quiet icon-btn" type="button" data-vclose data-bs-incoming-close data-icon="close" aria-label="閉じる" title="閉じる"></button>';
      v.classList.remove("image-editor", "site-export-viewer"); v.classList.add("bs-incoming-viewer");
      v.innerHTML = `<div class="vh"><h3 id="vt">受け取ったボード</h3>${close}</div>
        <p class="small muted">${esc(incoming!.fileName)} ― まだ保存していません。閉じれば、あなたのデータは変わりません。設定カード${incoming!.entries.length}件・メモ${incomingMemos().length}件・線${incoming!.board.links.length}本。</p>
        <div class="row bs-preview-tools"><button class="b quiet sm" type="button" data-bs-zoom="out" aria-label="縮小">−</button><button class="b quiet sm" type="button" data-bs-zoom="fit">全体を表示</button><button class="b quiet sm" type="button" data-bs-zoom="in" aria-label="拡大">＋</button><span class="small muted">ホイールで拡大縮小、ドラッグで移動</span></div>
        <div class="bs-preview" tabindex="0" aria-label="受け取ったボードの全体"><img src="${incoming!.url}" alt="受け取ったボードの全体" draggable="false"></div>
        <div class="modal-actions row"><button class="b quiet" type="button" data-vclose data-bs-incoming-close>閉じる</button><button class="b primary" type="button" data-bs-incoming-pick>取り込む…</button></div>`;
      if (typeof Icons !== "undefined" && Icons && Icons.decorate) Icons.decorate(v);
      $("veil").hidden = false;
      const img = v.querySelector<HTMLImageElement>(".bs-preview img")!;
      if (img.complete && img.naturalWidth) zoomPreview("fit"); else img.addEventListener("load", () => zoomPreview("fit"), { once: true });
      v.querySelector<HTMLElement>("[data-bs-incoming-pick]")!.focus();
    }
    function zoomPreview(how: string, around: { x: number; y: number } | null = null): void {
      const box = $("viewer").querySelector<HTMLElement>(".bs-preview"), img = box?.querySelector<HTMLImageElement>("img");
      if (!incoming || !img?.naturalWidth || !box) return;
      const fit = Math.min(1, box.clientWidth / img.naturalWidth, box.clientHeight / img.naturalHeight), old = incoming.scale || fit;
      const next = how === "fit" ? fit : Math.max(fit * 0.5, Math.min(4, old * (how === "in" ? 1.25 : how === "out" ? 0.8 : Number(how))));
      const r = box.getBoundingClientRect(), px = around ? around.x - r.left : box.clientWidth / 2, py = around ? around.y - r.top : box.clientHeight / 2;
      const cx = (box.scrollLeft + px) / old, cy = (box.scrollTop + py) / old;
      incoming.scale = next; img.style.width = Math.round(img.naturalWidth * next) + "px";
      box.scrollLeft = cx * next - px; box.scrollTop = cy * next - py;
    }
    function showChoices(): void {
      const memos = incomingMemos(), choice = incoming!.choices;
      const row = (e: BsEntry): string => `<fieldset class="bs-choice"><legend>${esc(kindName(e.kind))}「${esc(e.name)}」</legend>${e.duplicate ? `<p class="small bs-duplicate">同じ名前の${esc(kindName(e.kind))}「${esc(e.name)}」があります。</p>` : ""}${
        [["register", "自分の設定として登録する"], ["memo", "メモとして置く（名前と説明だけ）"], ["skip", "取り込まない"]].map(([value, label]) =>
          `<label><input type="radio" name="bs-${esc(e.id)}" value="${value}" data-bs-entry="${esc(e.id)}" ${choice.entries[e.id] === value ? "checked" : ""}>${label}</label>`).join("")}</fieldset>`;
      $("viewer").innerHTML = `<div class="vh"><h3 id="vt">取り込む内容を選ぶ</h3><button class="b quiet icon-btn" type="button" data-vclose data-bs-incoming-close data-icon="close" aria-label="閉じる" title="閉じる"></button></div>
        <form id="bs-incoming-form"><div class="bs-choices">${incoming!.entries.map(row).join("")}${memos.length ? `<fieldset class="bs-choice"><legend>メモ ${memos.length}件</legend>${
          memos.map(m => `<label><input type="checkbox" data-bs-memo="${esc(m.id)}" ${choice.memos[m.id] === false ? "" : "checked"}>${esc(String(m.text || "").split("\n")[0]!.slice(0, 60) || "（空のメモ）")}</label>`).join("")}</fieldset>` : ""}
        <p class="small muted">線は、両端を取り込んだものだけ追加します。今のボードの右側の空いた所に、受け取った並びのまま置きます。保存（履歴に残す）は、いつもどおり「保存」で行います。</p></div>
        <div class="modal-actions row"><span class="small muted" id="bs-incoming-count" role="status"></span><button class="b quiet" type="button" data-bs-incoming-back>戻る</button><button class="b primary" type="submit">取り込む</button></div></form>`;
      if (typeof Icons !== "undefined" && Icons && Icons.decorate) Icons.decorate($("viewer"));
      updateIncomingCount();
      ($("viewer").querySelector<HTMLElement>("#bs-incoming-form input:checked") || $("viewer").querySelector<HTMLElement>("#bs-incoming-form input"))?.focus();
    }
    function updateIncomingCount(): void {
      const form = $("bs-incoming-form"); if (!form || !incoming) return;
      const cards = incoming.entries.filter(e => incoming!.choices.entries[e.id] !== "skip").length;
      const memos = incomingMemos().filter(m => incoming!.choices.memos[m.id] !== false).length;
      const registered = incoming.entries.filter(e => incoming!.choices.entries[e.id] === "register").length;
      $("bs-incoming-count").textContent = cards + memos ? `${cards + memos}件を追加（うち設定に登録 ${registered}件）` : "追加するものがありません";
      (form.querySelector('[type="submit"]') as HTMLButtonElement).disabled = !(cards + memos);
    }
    async function addIncoming(form: HTMLFormElement): Promise<void> {
      if (form.dataset.submitting || !incoming) return;
      const controls = [...$("viewer").querySelectorAll<HTMLInputElement | HTMLButtonElement>("button,input")].map(el => [el, el.disabled] as const);
      form.dataset.submitting = "1"; controls.forEach(([el]) => { el.disabled = true; });
      try {
        const { token } = incoming, choices = structuredClone(incoming.choices);
        await waitForBoardSave();
        const result = await run(() => api.importBoardSelection!(token, choices));
        incoming = null;
        $("veil").hidden = true; $("viewer").classList.remove("bs-incoming-viewer");
        toggleBoard(true);
        // 足した所が見えるように表示を寄せ、先頭を選ぶ。
        const added = getState().board.items.filter(i => result.addedIds.includes(i.id));
        if (added.length) {
          const c = camera("board"); c.z = 1; c.x = 40 - Math.min(...added.map(i => i.x!)); c.y = 40 - Math.min(...added.map(i => i.y!));
          writeSelection({ ...readSelection(), bsel: added[0]!.id }); renderBoard(); applyBoardCamera();
        }
        status(`${result.addedItems}件を取り込みました。`);
      } catch (e) {
        // run()が画面に失敗を出す。選んだ内容は残して再試行できるようにする。
        controls.forEach(([el, disabled]) => { if (el.isConnected) el.disabled = disabled; });
      } finally { delete form.dataset.submitting; }
    }
    // sourceを渡すと、受け取ったボード（{board, entries, images: Map(場所→dataURL)}）を同じ描き方で描く。
    async function makePNG(source: { board: BsBoard; entries: BsEntry[]; images: Map<string, string> } | null = null): Promise<Uint8Array> {
      const S = source || getState();
      const board = structuredClone(S.board);
      const entries = new Map(structuredClone(S.entries).map(e => [e.id, e]));
      const images = new Map<string, Promise<HTMLImageElement | null>>();
      async function image(rel: string | null | undefined): Promise<HTMLImageElement | null> {
        if (!rel) return null;
        if (!images.has(rel)) images.set(rel, (async () => {
          try {
            const src = source ? source.images.get(rel) : await apiMethod("readImage")(rel);
            if (typeof src !== "string" || !src) throw new Error("画像データが空です");
            const img = new Image(); img.src = src; await img.decode();
            if (!img.naturalWidth || !img.naturalHeight) throw new Error("画像の大きさが不正です");
            return img;
          } catch (e) { throw new Error(`画像を読み込めません: ${rel}\n${(e as Error).message || e}\n画像を変更・解除してから、もう一度書き出してください。`); }
        })());
        return images.get(rel)!;
      }
      const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("画像の描画領域を作れません");
      const bodyFont = '"Gen Interface JP Variable", "BIZ UDPGothic", "Yu Gothic UI", sans-serif', displayFont = bodyFont;
      function lines(text: unknown, width: number, size: number, family: string, bold: boolean): string[] {
        ctx!.font = `${bold ? "bold " : ""}${size}px ${family}`;
        return String(text || "").split(/\r?\n/).flatMap(p => {
          const rows: string[] = []; let line = "";
          for (const ch of p) { if (line && ctx!.measureText(line + ch).width > width) { rows.push(line); line = ""; } line += ch; }
          rows.push(line); return rows;
        });
      }
      type CardBlock = { row: string[]; size: number; color: string; family: string; bold: boolean; x: number; y: number; step: number };
      type Card = {
        id: string; x: number; y: number; w: number; color: string; blocks: CardBlock[]; h?: number;
        picture?: { image: HTMLImageElement; crop: unknown; x: number; y: number; w: number; h: number; circle: boolean };
        icon?: { image: HTMLImageElement | null; crop: unknown; x: number; y: number; size: number; hue: string | null; initial: string };
      };
      const cards: Card[] = [];
      const CARD_W = 240, PAD = 12, CONTENT_W = CARD_W - PAD * 2;
      // 画面（.bs-crop）と同じ枠の形。アイコンだけは 64px の丸。
      function frame(surface: string): { w: number; h: number; circle: boolean } {
        if (surface === "icon") return { w: 64, h: 64, circle: true };
        if (surface === "place") return { w: CONTENT_W, h: CONTENT_W * 9 / 16, circle: false };
        return { w: CONTENT_W, h: CONTENT_W, circle: false };
      }
      for (const n of board.items) {
        const e = n.type === "entry" ? entries.get(n.ref!) : null;
        if (n.type === "entry" && !e) throw new Error("設定カードが見つかりません: " + n.ref);
        const x = Number(n.x), y = Number(n.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("ボードの座標が不正です");
        const card: Card = { id: n.id, x, y, w: CARD_W, color: e ? (e.kind === "人物" ? `hsl(${Number(e.hue) || 0} 45% 62%)` : "#3791fc") : "#ff9e56", blocks: [] };
        let cursor = PAD;
        const block = (text: unknown, size: number, color: string, width = CONTENT_W, family = bodyFont, bold = false, left = PAD, top = cursor): void => {
          if (!text) return;
          const row = lines(text, width, size, family, bold), step = size * 1.65;
          card.blocks.push({ row, size, color, family, bold, x: left, y: top, step }); cursor += row.length * step + 5;
        };
        block(e ? e.kind : "メモ", 11, "#b6b9bd");
        if (e) {
          const place = e.kind === "場所";
          const mode = place ? "card" : n.imageMode === "icon" ? "icon" : "card";
          const surface = place ? "place" : mode === "icon" ? "icon" : (e.kind === "人物" ? "small" : "card");
          // 画面と同じ画像を選ぶ。アイコン表示は名前横と同じ画像、それ以外はボード項目が選んだ画像。
          const pictureSrc = mode === "icon" ? imageSet().iconSource(e) : imageSet().chosen(e, n.imageId);
          const pictureImage = await image(pictureSrc);
          if (pictureImage) {
            const f = frame(surface);
            card.picture = { image: pictureImage, crop: imageCrop()!.get(e, surface), x: mode === "icon" ? (CARD_W - f.w) / 2 : PAD, y: cursor, ...f };
            cursor += f.h + 6;
          }
          const iconSrc = imageSet().iconSource(e);
          card.icon = {
            image: await image(iconSrc), crop: imageCrop()!.get(e, "icon"), x: PAD, y: cursor, size: 32,
            hue: e.kind === "人物" ? `hsl(${Number(e.hue) || 0} 45% 62%)` : null,
            initial: [...String(e.name || "")][0] || "",
          };
          block(e.name || "名前なし", 17, "#dee0e2", 176, displayFont, true, PAD + 40, cursor + 3);
          cursor = Math.max(cursor, card.icon.y + 37);
          block(e.reading, 12, "#b6b9bd"); block(e.desc, 13, "#dee0e2");
        } else block(n.text, 13, "#dee0e2");
        card.h = cursor + 7; cards.push(card);
      }

      const minX = Math.min(0, ...cards.map(c => c.x)) - 24, minY = Math.min(0, ...cards.map(c => c.y)) - 24;
      const width = Math.max(320, ...cards.map(c => c.x + c.w)) - minX + 24;
      const height = Math.max(180, ...cards.map(c => c.y + (c.h ?? 0))) - minY + 24;
      const scale = Math.min(2, Math.sqrt(16000000 / (width * height)), 16384 / width, 16384 / height);
      if (!Number.isFinite(scale) || scale <= 0) throw new Error("書き出し範囲が大きすぎます");
      canvas.width = Math.max(1, Math.floor(width * scale)); canvas.height = Math.max(1, Math.floor(height * scale));
      ctx.fillStyle = "#212326"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale); ctx.translate(-minX, -minY);
      const byItem = new Map(cards.map(c => [c.id, c]));
      ctx.strokeStyle = "#3791fc"; ctx.lineWidth = 2;
      for (const link of board.links) {
        const a = byItem.get(link.from), b = byItem.get(link.to); if (!a || !b) continue;
        ctx.beginPath(); ctx.moveTo(a.x + a.w / 2, a.y + (a.h ?? 0) / 2); ctx.lineTo(b.x + b.w / 2, b.y + (b.h ?? 0) / 2); ctx.stroke();
      }
      // 画面と同じく、枠いっぱいに切り抜いて描く（cover）。丸はアイコン枠だけ。
      function drawCrop(image: HTMLImageElement, crop: unknown, x: number, y: number, w: number, h: number, circle = false): void {
        const r = imageCrop()!.rect(image.naturalWidth, image.naturalHeight, crop, w, h);
        if (!r) return;
        ctx!.save();
        ctx!.beginPath();
        if (circle) ctx!.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0, Math.PI * 2);
        else ctx!.rect(x, y, w, h);
        ctx!.clip();
        ctx!.drawImage(image, r.x, r.y, r.w, r.h, x, y, w, h);
        ctx!.restore();
      }
      for (const card of cards) {
        ctx.save(); ctx.translate(card.x, card.y);
        ctx.fillStyle = "#35383c"; ctx.fillRect(0, 0, card.w, card.h!);
        ctx.strokeStyle = "#494c50"; ctx.lineWidth = 1; ctx.strokeRect(0, 0, card.w, card.h!);
        ctx.fillStyle = card.color; ctx.fillRect(0, 0, card.w, 3);
        if (card.picture) {
          const p = card.picture;
          ctx.fillStyle = "#1a1c1e"; ctx.fillRect(p.x, p.y, p.w, p.h);
          drawCrop(p.image, p.crop, p.x, p.y, p.w, p.h, p.circle);
        }
        const icon = card.icon;
        if (icon?.image) drawCrop(icon.image, icon.crop, icon.x, icon.y, icon.size, icon.size, true);
        else if (icon) {
          ctx.save(); ctx.beginPath(); ctx.arc(icon.x + icon.size / 2, icon.y + icon.size / 2, icon.size / 2, 0, Math.PI * 2);
          ctx.fillStyle = icon.hue || "#2a2d30"; ctx.fill(); ctx.restore();
          ctx.fillStyle = icon.hue ? "#14171c" : "#dee0e2";
          ctx.font = `16px ${bodyFont}`; ctx.textBaseline = "middle"; ctx.textAlign = "center";
          ctx.fillText(icon.initial, icon.x + icon.size / 2, icon.y + icon.size / 2);
        }
        ctx.textBaseline = "top"; ctx.textAlign = "left";
        for (const b of card.blocks) {
          ctx.fillStyle = b.color; ctx.font = `${b.bold ? "bold " : ""}${b.size}px ${b.family}`;
          b.row.forEach((text, i) => ctx.fillText(text, b.x, b.y + i * b.step));
        }
        ctx.restore();
      }
      try {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("PNG を生成できません");
        return new Uint8Array(await blob.arrayBuffer());
      } finally { canvas.width = canvas.height = 1; }
    }
    async function exportPNG(): Promise<unknown> {
      return action(async () => {
        apiMethod("saveBoardPNG");
        const bytes = await makePNG();
        const result = await api.saveBoardPNG!(bytes);
        status(canceled(result) ? "PNG 書き出しをやめました" : "ボード全体を PNG に書き出しました"); return result;
      });
    }
    // CAPTURE prevents target handlers and delegated editors before they mutate S.
    function guard(ev: Event): void {
      const target0 = ev.target as Node;
      if (busy && target0 instanceof Element && target0.closest('.boardwrap,#memo-new,#addentry')) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
      if (!readOnly()) return;
      const target = target0 instanceof Element ? target0 : null;
      if (!target) return;
      const allow = target.closest('[data-bs-action="expand"],[data-bs-action="present"],[data-bs-action="present-end"],[data-bs-action="fit"],[data-bs-action="png"],[data-bs-action="share"],[data-board-reset],#ws-close');
      const stop = (): void => { ev.preventDefault(); ev.stopImmediatePropagation(); };
      if (ev.type === "keydown") {
        const kev = ev as KeyboardEvent;
        if (kev.key === "Escape") { stop(); leavePresentation(); return; }
        if (target === wrap() && ["+", "=", "-", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(kev.key)) return;
        if (kev.key === "Tab") {
          const controls = [...panel().querySelectorAll<HTMLElement>('button:not(:disabled),.boardwrap')].filter(el => el.getClientRects().length && !el.closest('.acts'));
          const index = controls.indexOf(document.activeElement as HTMLElement);
          if (index < 0 || (!kev.shiftKey && index === controls.length - 1) || (kev.shiftKey && index === 0)) {
            stop(); (kev.shiftKey ? controls.at(-1) : controls[0])?.focus();
          }
          return;
        }
        if (allow && ["Enter", " "].includes(kev.key)) return;
        stop(); return;
      }
      if (ev.type === "keyup" && allow && ["Enter", " "].includes((ev as KeyboardEvent).key)) return;
      if (ev.type === "wheel") { if (target.closest(".boardwrap")) return; stop(); return; }
      if (allow && ["click", "pointerdown", "pointerup"].includes(ev.type)) return;
      const pev = ev as PointerEvent;
      if (ev.type === "pointerdown" && target.closest(".boardwrap") && (pev.button === 0 || pev.button === 1)) {
        const c = camera("board"); dragging = { id: pev.pointerId, x: pev.clientX, y: pev.clientY, ox: c.x, oy: c.y };
        wrap().setPointerCapture(pev.pointerId); wrap().focus();
      } else if (ev.type === "pointermove" && dragging?.id === pev.pointerId) {
        const c = camera("board"); c.x = dragging.ox + pev.clientX - dragging.x; c.y = dragging.oy + pev.clientY - dragging.y; applyBoardCamera();
      } else if ((ev.type === "pointerup" || ev.type === "pointercancel") && dragging?.id === pev.pointerId) {
        if (wrap().hasPointerCapture(pev.pointerId)) wrap().releasePointerCapture(pev.pointerId); dragging = null;
      }
      stop();
    }
    function install(): void {
      if (installed) return;
      installed = true;
      const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "board-share.css"; document.head.append(css);
      const tools = document.createElement("div"); tools.className = "bs-tools";
      tools.innerHTML = [["expand", "拡大表示"], ["present", "スライドショー"], ["png", "PNG 書き出し"], ["share", "ボードを書き出す"], ["import", "ボードを読み込む"]].map(([name, label]) => `<button class="b quiet sm" type="button" data-bs-action="${name}">${label}</button>`).join("");
      panel().querySelector(".wsh")!.insertBefore(tools, $("ws-close"));
      const note = document.createElement("div"); note.id = "bs-status"; note.className = "bs-status"; note.setAttribute("role", "status"); note.setAttribute("aria-live", "polite");
      panel().querySelector(".wsh")!.after(note);
      const busyBar = document.createElement("div"); busyBar.id = "bs-busy"; busyBar.className = "busy-bar"; busyBar.hidden = true; busyBar.innerHTML = "<span></span>"; note.after(busyBar);
      // 発表表示の右下に出す小さな操作。マウスを2秒動かさないと消える。
      const presentControls = document.createElement("div"); presentControls.className = "bs-present-controls";
      presentControls.innerHTML = '<button class="b quiet sm" type="button" data-bs-action="fit">全体</button><button class="b quiet sm" type="button" data-bs-action="present-end">終了</button>';
      panel().append(presentControls);
      document.addEventListener("pointermove", () => { if (mode === "presentation") wake(); });
      // 全画面をOS側（Escなど）で抜けたら、発表も終える。
      document.addEventListener("fullscreenchange", () => {
        if (document.fullscreenElement === panel()) { requestAnimationFrame(fitBoard); return; }
        if (mode === "presentation" && !document.fullscreenElement) leavePresentation();
      });
      // 拡大表示はEscで戻る。入力中・選択中・ダイアログ表示中は、そちらのEscを先にする。
      document.addEventListener("keydown", ev => {
        if (mode !== "expanded" || ev.key !== "Escape" || ev.defaultPrevented) return;
        if ((ev.target as Element).closest?.("input,textarea,select,[contenteditable]") || !$("veil").hidden || (!$("drawer").hidden && $("ef")) || $("memo-ed")) return;
        const selected = readSelection(); if (selected.bsel || selected.linking || selected.lsel) return;
        ev.preventDefault(); setMode(null);
      }, true);
      patchBoard({ render: original => function (this: unknown, ...args: any[]) { const result = original.apply(this, args); decorate(); return result; }, toggle: originalToggle => function (this: unknown, on: boolean) { if (mode && on !== true) { setMode(null); return originalToggle(false); } return originalToggle(on); } });
      for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "click", "dblclick", "contextmenu", "keydown", "keyup", "beforeinput", "input", "change", "submit", "dragstart", "dragover", "drop", "wheel"]) document.addEventListener(type, guard, { capture: true, passive: false });
      document.addEventListener("click", ev => {
        const b = (ev.target as Element).closest("[data-bs-action]") as HTMLElement | null; if (!b || busy) return;
        const name = b.dataset.bsAction;
        if (name === "expand") setMode(mode === "expanded" ? null : "expanded");
        else if (name === "present") mode === "presentation" ? leavePresentation() : setMode("presentation");
        else if (name === "present-end") leavePresentation();
        else if (name === "fit") fitBoard();
        else if (name === "png") exportPNG().catch(() => {});
        else if (name === "share") exportShare().catch(() => {});
        else if (name === "import") importShare().catch(e => status((e as Error).message, true));
      });
      // 受け取ったボードの表示と、取り込む内容の選択。
      document.addEventListener("click", ev => {
        const b = (ev.target as Element).closest?.("button") as HTMLButtonElement | null; if (!b || !incoming || !b.closest("#viewer")) return;
        if ("bsIncomingClose" in b.dataset) { const token = incoming.token; incoming = null; $("viewer").classList.remove("bs-incoming-viewer"); api.closeBoardFile?.(token)?.catch?.(() => {}); }
        else if ("bsIncomingPick" in b.dataset) showChoices();
        else if ("bsIncomingBack" in b.dataset) showIncoming();
        else if (b.dataset.bsZoom) zoomPreview(b.dataset.bsZoom);
      });
      document.addEventListener("change", ev => {
        const t = ev.target as HTMLInputElement;
        if (!incoming || !t.closest?.("#bs-incoming-form")) return;
        if (t.dataset.bsEntry) incoming.choices.entries[t.dataset.bsEntry] = t.value;
        if (t.dataset.bsMemo) incoming.choices.memos[t.dataset.bsMemo] = t.checked;
        updateIncomingCount();
      });
      document.addEventListener("submit", ev => {
        const form = ev.target as HTMLFormElement;
        if (form.id !== "bs-incoming-form") return;
        ev.preventDefault(); addIncoming(form);
      });
      let previewDrag: { id: number; x: number; y: number; left: number; top: number; box: HTMLElement } | null = null;
      document.addEventListener("wheel", ev => {
        const box = (ev.target as Element).closest?.(".bs-preview"); if (!box || !incoming) return;
        ev.preventDefault(); zoomPreview(String(Math.exp(-ev.deltaY * .0015)), { x: ev.clientX, y: ev.clientY });
      }, { passive: false });
      document.addEventListener("pointerdown", ev => {
        const pe = ev as PointerEvent;
        const box = (pe.target as Element).closest?.(".bs-preview") as HTMLElement | null; if (!box || pe.button !== 0) return;
        previewDrag = { id: pe.pointerId, x: pe.clientX, y: pe.clientY, left: box.scrollLeft, top: box.scrollTop, box };
        box.setPointerCapture?.(pe.pointerId); box.classList.add("bs-dragging");
      });
      document.addEventListener("pointermove", ev => {
        const pe = ev as PointerEvent;
        if (previewDrag?.id !== pe.pointerId) return;
        previewDrag.box.scrollLeft = previewDrag.left - (pe.clientX - previewDrag.x); previewDrag.box.scrollTop = previewDrag.top - (pe.clientY - previewDrag.y);
      });
      for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, ev => {
        const pe = ev as PointerEvent;
        if (previewDrag?.id !== pe.pointerId) return;
        previewDrag.box.classList.remove("bs-dragging"); previewDrag = null;
      });
      decorate();
    }
    return Object.freeze({
      install, decorate, setExpanded: on => setMode(on ? "expanded" : null),
      setPresentation: on => on ? setMode("presentation") : leavePresentation(), close: () => setMode(null),
      exportPNG, exportShare, importShare,
      get state() { return Object.freeze({ mode, readOnly: readOnly(), busy }); }
    });
  }
  return { createBoardShareUI };
});
