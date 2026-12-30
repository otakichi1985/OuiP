"use strict";
// 見え方の調整。元画像はそのままに、大カード・小/中カード・アイコンの
// 位置（object-position）と拡大率だけを決める。各枠は独立して動かせる。
type Crop = { x: number; y: number; zoom: number };
type CropSurface = "large" | "small" | "icon" | "card" | "place";
type ImageCropApi = {
  ASPECT: Record<CropSurface, number>;
  normalize(value: unknown): Crop | null;
  value(crop: unknown): Readonly<Crop>;
  normalizeCrops(crops: unknown, kind: string): Record<string, Crop> | undefined;
  style(crop: unknown): string;
};
type CropEditorOpts = {
  kind: string;
  active?: string;
  image?: string | null;
  icon?: string | null;
  crops?: Record<string, Crop>;
  name?: string;
  onChange?: (crops: Record<string, Crop> | undefined, icon: string | null) => void;
  onClose?: () => void;
  pickIcon?: () => Promise<string | null | undefined> | string | null | undefined;
  reportError?: (error: unknown) => void;
};
type CropEditorState = { active: string; image: string; icon: string; crops: Record<string, Crop>; name: string };
export type CropEditorApi = { open(opts: CropEditorOpts): { close(): void; state: CropEditorState } | undefined };
type DragMove = { mode: "move"; pointer: number; x: number; y: number; cx: number; cy: number; scale: number; fw: number; fh: number; W: number; H: number };
type DragResize = { mode: "resize"; pointer: number; handle: string; ox: number; oy: number; scale: number; stageLeft: number; stageTop: number; imageLeft: number; imageTop: number; W: number; H: number; maxW: number; maxH: number; aspect: number };
type DragState = DragMove | DragResize;
type FrameInfo = { W: number; H: number; boxW: number; boxH: number; scale: number; left: number; top: number; fw: number; fh: number; cx: number; cy: number; roomX: number; roomY: number; maxW: number; maxH: number; aspect: number };
type SurfaceInfo = { label: string; note: string; aspect: number; circle?: boolean };
(function (root: Record<string, unknown>, factory: (crop: ImageCropApi) => CropEditorApi) {
  const isNode = typeof module === "object" && module.exports;
  const api = factory(isNode ? require("./image-crop.ts") as ImageCropApi : root.ImageCrop as ImageCropApi);
  if (isNode) module.exports = api;
  else root.CropEditor = api;
})(typeof globalThis !== "undefined" ? globalThis : undefined as unknown as Record<string, unknown>, function (ImageCrop: ImageCropApi): CropEditorApi {
  // 見本の比率は image-crop.js の ASPECT をそのまま使う（実物とずれないように）。
  const ASPECT = ImageCrop.ASPECT;
  const SURFACES: Record<string, SurfaceInfo> = {
    large: { label: "大カード", note: "1:1.414", aspect: ASPECT.large },
    small: { label: "小・中カード", note: "1:1", aspect: ASPECT.small },
    icon: { label: "アイコン", note: "1:1・丸", aspect: ASPECT.icon, circle: true },
    card: { label: "カード", note: "1:1", aspect: ASPECT.card },
    place: { label: "場所カード", note: "16:9", aspect: ASPECT.place },
  };
  const tabsFor = (kind: string): string[] => kind === "人物" ? ["large", "small", "icon"] : kind === "場所" ? ["place"] : ["card", "icon"];
  const esc = (value: unknown): string => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]!);
  const assetURL = (rel: string | null | undefined): string => rel ? "ouip-data://local/" + String(rel).split("/").map(encodeURIComponent).join("/") : "";
  // 見本は枠からはみ出した絵を切る。位置・大きさ・切り抜きを要素自身に持たせ、
  // style.css の規則が古い・欠けていても枠と同じ範囲を表示する。
  const clipStyle = (crop: unknown): string => `position:absolute;inset:0;display:block;width:100%;height:100%;${ImageCrop.style(crop)}`;
  const clipBox = "position:relative;display:block;overflow:hidden";

  function open(opts: CropEditorOpts): { close(): void; state: CropEditorState } | undefined {
    const viewerEl = document.getElementById("viewer");
    const veil = document.getElementById("veil");
    if (!viewerEl || !veil) return;
    const viewer = viewerEl;
    const kind = opts.kind;
    const tabs = tabsFor(kind);
    const state: CropEditorState = {
      active: opts.active && tabs.includes(opts.active) ? opts.active : tabs[0]!,
      image: opts.image || "",
      icon: opts.icon || "",
      crops: { ...(opts.crops || {}) },
      name: opts.name || "",
    };
    for (const key of tabs) if (!state.crops[key]) state.crops[key] = { x: 50, y: 50, zoom: 1 };
    const cropOf = (surface: string): Readonly<Crop> => ImageCrop.value(state.crops[surface]);
    const sourceOf = (surface: string): string => surface === "icon" ? (state.icon || state.image) : state.image;
    let drag: DragState | null = null;
    const emit = (): void => opts.onChange?.(ImageCrop.normalizeCrops(state.crops, kind), state.icon || null);

    function mini(surface: string): string {
      const s = SURFACES[surface]!;
      const src = sourceOf(surface);
      return `<button type="button" class="crop-tab${state.active === surface ? " is-active" : ""}" data-crop-tab="${surface}" aria-pressed="${state.active === surface}">
        <span class="crop-mini${s.circle ? " is-circle" : ""}" style="aspect-ratio:${s.aspect};${clipBox}">${src ? `<img src="${assetURL(src)}" alt="" style="${clipStyle(cropOf(surface))}">` : ""}</span>
        <span class="crop-tab-label">${s.label}</span><span class="crop-tab-note">${s.note}</span>
      </button>`;
    }
    function context(): string {
      const s = SURFACES[state.active]!;
      const src = sourceOf(state.active);
      if (state.active === "icon") {
        return `<div class="crop-context-icon"><span class="crop-context-face" style="width:40px;height:40px;border-radius:50%;${clipBox}">${src ? `<img src="${assetURL(src)}" alt="" style="${clipStyle(cropOf("icon"))}">` : ""}</span><span>${esc(state.name || "名前")}</span></div>`;
      }
      return `<div class="crop-context-card"><span class="crop-context-image" style="aspect-ratio:${SURFACES[state.active]!.aspect};width:100%;${clipBox}">${src ? `<img src="${assetURL(src)}" alt="" style="${clipStyle(cropOf(state.active))}">` : ""}</span><span class="crop-context-name">${esc(state.name || "名前")}</span><span class="crop-context-tag">カード</span></div>`;
    }
    function html(): string {
      const s = SURFACES[state.active]!;
      const src = sourceOf(state.active);
      const c = cropOf(state.active);
      const base = state.active === "icon" ? "large" : "card";
      const canMatch = state.active !== "large" && state.active !== "card" && tabs.includes(base);
      return `<div class="vh"><h3 id="crop-title">表示を調整</h3><button type="button" class="b quiet sm" data-crop-close>閉じる</button></div>
        <div class="crop-editor-body">
          <div class="crop-stage">
            <div class="crop-stage-canvas" data-crop-stage>
              ${src ? `<img data-crop-image src="${assetURL(src)}" alt="${esc(s.label)}の元画像" draggable="false"><span class="crop-image-bounds" data-crop-bounds aria-hidden="true"></span><div class="crop-window${s.circle ? " is-circle" : ""}" data-crop-window role="group" aria-label="切り取る枠。ドラッグで移動"><span class="crop-handle" data-crop-handle="nw"></span><span class="crop-handle" data-crop-handle="ne"></span><span class="crop-handle" data-crop-handle="sw"></span><span class="crop-handle" data-crop-handle="se"></span></div>` : `<span class="small muted">画像がありません</span>`}
            </div>
            <p class="small muted crop-help">枠をドラッグして位置、角をドラッグして大きさを決めます。枠を小さくすると動かせる範囲が広がります。元画像はそのまま残ります。</p>
            <div class="crop-tools">
              <div class="crop-nudge" role="group" aria-label="位置を微調整"><button type="button" class="b sm" data-crop-nudge="left" aria-label="左へ">←</button><button type="button" class="b sm" data-crop-nudge="up" aria-label="上へ">↑</button><button type="button" class="b sm" data-crop-nudge="down" aria-label="下へ">↓</button><button type="button" class="b sm" data-crop-nudge="right" aria-label="右へ">→</button></div>
              <label class="crop-zoom">拡大 <input type="range" data-crop-zoom min="100" max="400" step="1" value="${Math.round(c.zoom * 100)}"><output data-crop-zoom-value>${Math.round(c.zoom * 100)}%</output></label>
            </div>
            <div class="row crop-actions"><button type="button" class="b quiet sm" data-crop-shrink>枠を小さくする</button><button type="button" class="b quiet sm" data-crop-reset>中央に戻す</button>${canMatch ? `<button type="button" class="b quiet sm" data-crop-match>${state.active === "icon" ? "大カードに合わせる" : "大カードに合わせる"}</button>` : ""}</div>
            ${context()}
          </div>
          <aside class="crop-side">
            <p class="small muted">この画像が出る場所。枠ごとに別々に決められます。</p>
            <div class="crop-tabs">${tabs.map(mini).join("")}</div>
            ${state.active === "icon" ? `<div class="crop-icon-tools"><button type="button" class="b quiet sm" data-crop-pick-icon>${state.icon ? "別の画像を変更" : "別の画像を使う"}</button>${state.icon ? `<button type="button" class="b quiet sm" data-crop-clear-icon>カード画像に戻す</button>` : ""}<p class="small muted">別の画像を選ばないときは、カード画像から切り出します。</p></div>` : ""}
            <p class="small muted">詳細とギャラリーでは、画像の全体を表示します。</p>
          </aside>
        </div>`;
    }
    function frameInfo(): FrameInfo | null {
      const stage = viewer.querySelector<HTMLElement>("[data-crop-stage]");
      const img = viewer.querySelector<HTMLImageElement>("[data-crop-image]");
      const W = img?.naturalWidth || 0, H = img?.naturalHeight || 0;
      const boxW = stage?.clientWidth || 0, boxH = stage?.clientHeight || 0;
      if (!W || !H || !boxW || !boxH) return null;
      const c = cropOf(state.active);
      const aspect = SURFACES[state.active]!.aspect;
      const maxW = Math.min(W, H * aspect), maxH = maxW / aspect;
      const fw = maxW / c.zoom, fh = maxH / c.zoom;
      const cx = fw / 2 + (W - fw) * c.x / 100;
      const cy = fh / 2 + (H - fh) * c.y / 100;
      const scale = Math.min(boxW / W, boxH / H);
      const dispW = W * scale, dispH = H * scale;
      return { W, H, boxW, boxH, scale, left: (boxW - dispW) / 2, top: (boxH - dispH) / 2, fw, fh, cx, cy, roomX: W - fw, roomY: H - fh, maxW, maxH, aspect };
    }
    // 拡大率を変える。center は枠の中心を、{x,y} は画像上のその点を動かさない。
    // x/y は「動かせる余白」に対する割合なので、拡大率だけ変えると枠が動いてしまう。
    function setZoom(nextZoom: number, anchor: "center" | { x: number; y: number } = "center"): void {
      const info = frameInfo(); if (!info) return;
      const z = Math.min(4, Math.max(1, Number(nextZoom) || 1));
      const fw = info.maxW / z, fh = info.maxH / z;
      let ncx = info.cx, ncy = info.cy;
      if (anchor && anchor !== "center") {
        const ax = info.fw > 0 ? Math.max(0, Math.min(1, (anchor.x - (info.cx - info.fw / 2)) / info.fw)) : 0.5;
        const ay = info.fh > 0 ? Math.max(0, Math.min(1, (anchor.y - (info.cy - info.fh / 2)) / info.fh)) : 0.5;
        ncx = anchor.x + (0.5 - ax) * fw;
        ncy = anchor.y + (0.5 - ay) * fh;
      }
      const left = Math.min(info.W - fw, Math.max(0, ncx - fw / 2));
      const top = Math.min(info.H - fh, Math.max(0, ncy - fh / 2));
      const x = info.W > fw ? left / (info.W - fw) * 100 : 50;
      const y = info.H > fh ? top / (info.H - fh) * 100 : 50;
      setCrop(state.active, { x, y, zoom: z });
    }
    function paint(): void {
      const s = SURFACES[state.active]!;
      const c = cropOf(state.active);
      const info = frameInfo();
      const win = viewer.querySelector<HTMLElement>("[data-crop-window]");
      const bounds = viewer.querySelector<HTMLElement>("[data-crop-bounds]");
      if (info && bounds) {
        bounds.style.left = `${info.left}px`;
        bounds.style.top = `${info.top}px`;
        bounds.style.width = `${info.W * info.scale}px`;
        bounds.style.height = `${info.H * info.scale}px`;
      }
      if (info && win) {
        win.style.left = `${info.left + (info.cx - info.fw / 2) * info.scale}px`;
        win.style.top = `${info.top + (info.cy - info.fh / 2) * info.scale}px`;
        win.style.width = `${info.fw * info.scale}px`;
        win.style.height = `${info.fh * info.scale}px`;
        win.classList.toggle("is-circle", !!s.circle);
      }
      const zoom = viewer.querySelector<HTMLInputElement>("[data-crop-zoom]");
      if (zoom) zoom.value = String(Math.round(c.zoom * 100));
      const out = viewer.querySelector<HTMLOutputElement>("[data-crop-zoom-value]");
      if (out) out.value = Math.round(c.zoom * 100) + "%";
      const noX = !info || info.roomX <= 1, noY = !info || info.roomY <= 1;
      viewer.querySelectorAll<HTMLButtonElement>("[data-crop-nudge]").forEach(el => {
        const axis = ["left", "right"].includes(el.dataset.cropNudge || "") ? "x" : "y";
        el.disabled = axis === "x" ? noX : noY;
      });
      const help = viewer.querySelector<HTMLElement>(".crop-help");
      if (help) help.textContent = noX && noY
        ? "枠が画像いっぱいです。角をドラッグするか「枠を小さくする」で小さくすると、動かせます。"
        : "枠をドラッグして位置、角をドラッグして大きさを決めます。枠を小さくすると動かせる範囲が広がります。";
      viewer.querySelectorAll<HTMLElement>("[data-crop-tab]").forEach(el => {
        const on = el.dataset.cropTab === state.active;
        el.classList.toggle("is-active", on);
        el.setAttribute("aria-pressed", String(on));
        const preview = el.querySelector<HTMLElement>(".crop-mini img");
        if (preview) preview.style.cssText = clipStyle(cropOf(el.dataset.cropTab || ""));
      });
      const ctx = viewer.querySelector<HTMLElement>(".crop-context-card img, .crop-context-face img");
      if (ctx) ctx.style.cssText = clipStyle(c);
    }
    // 枠を動かす量を、画像の座標へ直して object-position の差にする。
    // 枠が画像いっぱいで動かせない軸は、何もしない。
    function nudge(axis: string, dir: number, pixels = 4): void {
      const info = frameInfo();
      if (!info) return;
      const range = axis === "x" ? info.roomX : info.roomY;
      if (range <= 1) return;
      const delta = pixels / info.scale;
      const cx = info.cx + (axis === "x" ? dir * delta : 0);
      const cy = info.cy + (axis === "y" ? dir * delta : 0);
      const x = info.W > info.fw ? (cx - info.fw / 2) / info.roomX * 100 : 50;
      const y = info.H > info.fh ? (cy - info.fh / 2) / info.roomY * 100 : 50;
      setCrop(state.active, { x, y });
    }
    function setCrop(surface: string, patch: Partial<Crop>): void {
      const next: Crop = { ...cropOf(surface), ...patch };
      // 0 も有効な位置。`|| 50` にすると、枠を左端・上端へ寄せたときに中央へ戻ってしまう。
      const num = (value: unknown, min: number, max: number, fallback: number): number => {
        const n = Number(value);
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
      };
      next.x = num(next.x, 0, 100, 50);
      next.y = num(next.y, 0, 100, 50);
      next.zoom = num(next.zoom, 1, 4, 1);
      state.crops[surface] = ImageCrop.normalize(next) || { x: 50, y: 50, zoom: 1 };
      paint();
      emit();
    }
    function select(surface: string): void {
      if (!tabs.includes(surface)) return;
      state.active = surface;
      viewer.innerHTML = html();
      bind();
      paint();
    }
    function bind(): void {
      const stage = viewer.querySelector<HTMLElement>("[data-crop-stage]");
      const win = viewer.querySelector<HTMLElement>("[data-crop-window]");
      viewer.querySelector("[data-crop-image]")?.addEventListener("load", () => paint(), { once: true });
      if (stage) {
        stage.addEventListener("wheel", ev => {
          ev.preventDefault();
          const info = frameInfo(); if (!info) return;
          const box = stage.getBoundingClientRect();
          const point = { x: (ev.clientX - box.left - info.left) / info.scale, y: (ev.clientY - box.top - info.top) / info.scale };
          const c = cropOf(state.active);
          setZoom(c.zoom * (ev.deltaY < 0 ? 1.08 : 0.925), point);
        }, { passive: false });
      }
      if (win) {
        win.addEventListener("pointerdown", ev => {
          if (ev.button !== 0) return;
          const info = frameInfo(); if (!info) return;
          ev.preventDefault();
          drag = { mode: "move", pointer: ev.pointerId, x: ev.clientX, y: ev.clientY, cx: info.cx, cy: info.cy, scale: info.scale, fw: info.fw, fh: info.fh, W: info.W, H: info.H };
          win.setPointerCapture?.(ev.pointerId);
          win.classList.add("is-dragging");
        });
        win.addEventListener("pointermove", ev => {
          if (!drag || drag.mode !== "move" || drag.pointer !== ev.pointerId) return;
          const d = drag;
          const cx = d.cx + (ev.clientX - d.x) / d.scale;
          const cy = d.cy + (ev.clientY - d.y) / d.scale;
          const x = d.W > d.fw ? (cx - d.fw / 2) / (d.W - d.fw) * 100 : 50;
          const y = d.H > d.fh ? (cy - d.fh / 2) / (d.H - d.fh) * 100 : 50;
          setCrop(state.active, { x, y });
        });
        const end = (ev: PointerEvent): void => {
          if (drag && drag.pointer === ev.pointerId) { drag = null; win.classList.remove("is-dragging"); }
        };
        win.addEventListener("pointerup", end);
        win.addEventListener("pointercancel", end);
      }
      win?.querySelectorAll<HTMLElement>("[data-crop-handle]").forEach(handle => {
        handle.addEventListener("pointerdown", ev => {
          if (ev.button !== 0) return;
          const info = frameInfo(); if (!info || !stage) return;
          ev.preventDefault(); ev.stopPropagation();
          const aspect = SURFACES[state.active]!.aspect;
          const left = info.cx - info.fw / 2, top = info.cy - info.fh / 2;
          // 角を動かすときは、反対側の角を固定する（枠全体が動かない）。
          const opposite = ({
            nw: [left + info.fw, top + info.fh],
            ne: [left, top + info.fh],
            sw: [left + info.fw, top],
            se: [left, top],
          } as Record<string, [number, number]>)[handle.dataset.cropHandle || ""];
          if (!opposite) return;
          const box = stage.getBoundingClientRect();
          drag = {
            mode: "resize", pointer: ev.pointerId, handle: handle.dataset.cropHandle || "",
            ox: opposite[0], oy: opposite[1],
            scale: info.scale, stageLeft: box.left, stageTop: box.top, imageLeft: info.left, imageTop: info.top,
            W: info.W, H: info.H, maxW: info.maxW, maxH: info.maxH, aspect,
          };
          handle.setPointerCapture?.(ev.pointerId);
          handle.setPointerCapture?.(ev.pointerId);
          win!.classList.add("is-resizing");
        });
        handle.addEventListener("pointermove", ev => {
          if (!drag || drag.mode !== "resize" || drag.pointer !== ev.pointerId) return;
          const d = drag;
          const px = (ev.clientX - d.stageLeft - d.imageLeft) / d.scale;
          const py = (ev.clientY - d.stageTop - d.imageTop) / d.scale;
          const h = d.handle;
          const want = h === "se" ? Math.max(px - d.ox, (py - d.oy) * d.aspect)
            : h === "nw" ? Math.max(d.ox - px, (d.oy - py) * d.aspect)
            : h === "ne" ? Math.max(px - d.ox, (d.oy - py) * d.aspect)
            : Math.max(d.ox - px, (py - d.oy) * d.aspect);
          const roomX = (h === "se" || h === "ne") ? d.W - d.ox : d.ox;
          const roomY = (h === "se" || h === "sw") ? d.H - d.oy : d.oy;
          const fw = Math.max(d.maxW / 4, Math.min(d.maxW, want, roomX, roomY * d.aspect));
          const fh = fw / d.aspect;
          const left = (h === "se" || h === "ne") ? d.ox : d.ox - fw;
          const top = (h === "se" || h === "sw") ? d.oy : d.oy - fh;
          const x = d.W > fw ? left / (d.W - fw) * 100 : 50;
          const y = d.H > fh ? top / (d.H - fh) * 100 : 50;
          setCrop(state.active, { x, y, zoom: d.maxW / fw });
        });
        const end = (ev: PointerEvent): void => {
          if (drag && drag.pointer === ev.pointerId) { drag = null; win!.classList.remove("is-resizing"); }
        };
        handle.addEventListener("pointerup", end);
        handle.addEventListener("pointercancel", end);
      });
      viewer.querySelectorAll<HTMLElement>("[data-crop-tab]").forEach(el => el.addEventListener("click", () => select(el.dataset.cropTab || "")));
      viewer.querySelector("[data-crop-close]")?.addEventListener("click", close);
      viewer.querySelector("[data-crop-shrink]")?.addEventListener("click", () => setZoom(cropOf(state.active).zoom * 1.2));
      viewer.querySelector("[data-crop-reset]")?.addEventListener("click", () => setCrop(state.active, { x: 50, y: 50, zoom: 1 }));
      viewer.querySelector("[data-crop-match]")?.addEventListener("click", () => {
        const base = tabs.includes("large") ? "large" : "card";
        if (tabs.includes(base)) setCrop(state.active, cropOf(base));
      });
      viewer.querySelectorAll<HTMLElement>("[data-crop-nudge]").forEach(el => el.addEventListener("click", () => {
        const map: Record<string, [string, number]> = { left: ["x", -1], right: ["x", 1], up: ["y", -1], down: ["y", 1] };
        const entry = map[el.dataset.cropNudge || ""];
        if (entry) nudge(entry[0], entry[1]);
      }));
      viewer.querySelector("[data-crop-zoom]")?.addEventListener("input", ev => setZoom(Number((ev.target as HTMLInputElement).value) / 100));
      viewer.querySelector("[data-crop-pick-icon]")?.addEventListener("click", async () => {
        try {
          const image = await opts.pickIcon?.();
          if (image) { state.icon = image; viewer.innerHTML = html(); bind(); paint(); emit(); }
        } catch (error) { opts.reportError?.(error); }
      });
      viewer.querySelector("[data-crop-clear-icon]")?.addEventListener("click", () => {
        state.icon = "";
        viewer.innerHTML = html(); bind(); paint(); emit();
      });
    }
    function onKey(ev: KeyboardEvent): void {
      if (ev.key === "Escape") close();
      if (ev.key.startsWith("Arrow")) {
        const map: Record<string, [string, number]> = { ArrowLeft: ["x", -1], ArrowRight: ["x", 1], ArrowUp: ["y", -1], ArrowDown: ["y", 1] };
        const entry = map[ev.key];
        if (entry) { ev.preventDefault(); nudge(entry[0], entry[1], ev.shiftKey ? 10 : 4); }
      }
      if (ev.key === "+" || ev.key === "=") setZoom(cropOf(state.active).zoom + .05);
      if (ev.key === "-") setZoom(cropOf(state.active).zoom - .05);
    }
    function close(): void {
      document.removeEventListener("keydown", onKey);
      viewer!.innerHTML = "";
      viewer!.classList.remove("crop-editor");
      veil!.hidden = true;
      opts.onClose?.();
    }
    viewer.classList.add("crop-editor");
    viewer.innerHTML = html();
    bind();
    paint();
    veil.hidden = false;
    document.addEventListener("keydown", onKey);
    return { close, state };
  }
  return Object.freeze({ open });
});
