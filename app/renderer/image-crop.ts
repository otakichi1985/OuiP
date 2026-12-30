"use strict";
// 画面ごとの見え方。元画像はそのままに、枠の中での位置（object-position）と
// 拡大率だけを持つ。x/y は 0〜100 の百分率、zoom は 1 以上。
// 画像を切り抜いた別ファイルは作らない。表示は CSS、書き出しは canvas / nativeImage で同じ式を使う。
type Crop = { x: number; y: number; zoom: number };
type CropSource = { x?: unknown; y?: unknown; zoom?: unknown } | null | undefined;
type EntryLike = { crops?: Record<string, unknown> } | null | undefined;
type CanvasLike = {
  save(): void; restore(): void; clearRect(x: number, y: number, w: number, h: number): void;
  drawImage(image: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
};
type ImageLike = { naturalWidth: number; naturalHeight: number };
export type ImageCropApi = {
  DEFAULT: Readonly<Crop>;
  MAX_ZOOM: number;
  ASPECT: Readonly<Record<string, number>>;
  CSS_VARS: Readonly<Record<string, string>>;
  applyAspectVars(doc?: Document | null): boolean;
  normalize(value: unknown): Crop | null;
  value(crop: unknown): Readonly<Crop>;
  keysFor(kind: string): string[];
  normalizeCrops(crops: unknown, kind: string): Record<string, Crop> | undefined;
  get(entry: EntryLike, surface: string): Readonly<Crop>;
  style(crop: unknown): string;
  draw(ctx: CanvasLike, image: ImageLike, crop: unknown, width: unknown, height: unknown): void;
  rect(imageWidth: unknown, imageHeight: unknown, crop: unknown, frameWidth: unknown, frameHeight: unknown): { x: number; y: number; w: number; h: number } | null;
  imageHTML(url: string, crop: unknown, className?: string, extra?: string): string;
};
(function (root: Record<string, unknown>, factory: () => ImageCropApi) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ImageCrop = api;
})(typeof globalThis !== "undefined" ? globalThis : undefined as unknown as Record<string, unknown>, function (): ImageCropApi {
  const DEFAULT = Object.freeze({ x: 50, y: 50, zoom: 1 });
  const MAX_ZOOM = 8;
  // 枠の縦横比（幅 ÷ 高さ）。大カードは 1:1.4142。ここが正本。
  // 画面の CSS 変数（--crop-aspect-*）と閲覧用HTMLの :root はこの値から作る。
  const ASPECT = Object.freeze({ large: 1 / Math.SQRT2, small: 1, icon: 1, card: 1, place: 16 / 9 });
  // CSS へ配る値。画面は読み込み時にこれを :root へ当て、閲覧用HTMLは書き出し時に埋め込む。
  const CSS_VARS = Object.freeze({
    "--crop-aspect-large": `1 / ${1 / ASPECT.large}`,
    "--crop-aspect-card": String(ASPECT.card),
    "--crop-aspect-place": String(ASPECT.place),
  });
  function applyAspectVars(doc: Document | null = typeof document === "undefined" ? null : document): boolean {
    const style = doc?.documentElement?.style;
    if (!style) return false;
    for (const [name, value] of Object.entries(CSS_VARS)) style.setProperty(name, value);
    return true;
  }
  if (typeof document !== "undefined") applyAspectVars(document);
  const KEYS: Record<string, string[]> = Object.freeze({ "人物": ["large", "small", "icon"], "用語": ["card", "icon"], "場所": ["place"] });

  const number = (value: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  // 保存する形。既定（中央・100%）は持たない。
  function normalize(value: unknown): Crop | null {
    if (!value || typeof value !== "object") return null;
    const v = value as CropSource;
    const x = number(v?.x, 0, 100, 50);
    const y = number(v?.y, 0, 100, 50);
    const zoom = number(v?.zoom, 1, MAX_ZOOM, 1);
    return x === 50 && y === 50 && zoom === 1 ? null : { x, y, zoom };
  }
  function value(crop: unknown): Readonly<Crop> {
    return normalize(crop) || DEFAULT;
  }
  function keysFor(kind: string): string[] {
    return KEYS[kind] || [];
  }
  // 項目の保存形。使わない枠は落とし、全部既定なら crops 自体を持たない。
  function normalizeCrops(crops: unknown, kind: string): Record<string, Crop> | undefined {
    if (!crops || typeof crops !== "object" || Array.isArray(crops)) return undefined;
    const out: Record<string, Crop> = {};
    const src = crops as Record<string, unknown>;
    for (const key of keysFor(kind)) {
      const crop = normalize(src[key]);
      if (crop) out[key] = crop;
    }
    return Object.keys(out).length ? out : undefined;
  }
  function get(entry: EntryLike, surface: string): Readonly<Crop> {
    return value(entry?.crops?.[surface]);
  }
  // 枠の中の <img> へ当てる CSS。object-fit: cover が枠を埋め、object-position が
  // 見せる位置、transform が拡大率。拡大の基準は枠の中心ではなく、object-position で
  // 選んだ点（x% y%）にする。中心を基準にすると、拡大したぶん枠の位置からずれる。
  function style(crop: unknown): string {
    const c = value(crop);
    return `object-fit:cover;object-position:${c.x}% ${c.y}%;transform:scale(${c.zoom});transform-origin:${c.x}% ${c.y}%`;
  }
  // canvas に同じ見え方を描く。image は naturalWidth / naturalHeight を持つ。
  function draw(ctx: CanvasLike, image: ImageLike, crop: unknown, width: unknown, height: unknown): void {
    const w = Math.max(1, Number(width) || 1), h = Math.max(1, Number(height) || 1);
    const r = rect(image?.naturalWidth, image?.naturalHeight, crop, w, h);
    if (!r) return;
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(image as unknown as CanvasImageSource, r.x, r.y, r.w, r.h, 0, 0, w, h);
    ctx.restore();
  }
  // 元画像から切り出す矩形。書き出しで nativeImage.crop に渡す。
  // 枠と同じ縦横比の最大の矩形を、拡大率で小さくし、x/y の位置へ寄せる（画面と同じ式）。
  function rect(imageWidth: unknown, imageHeight: unknown, crop: unknown, frameWidth: unknown, frameHeight: unknown): { x: number; y: number; w: number; h: number } | null {
    const iw = Math.max(1, Number(imageWidth) || 0), ih = Math.max(1, Number(imageHeight) || 0);
    const fw = Math.max(1, Number(frameWidth) || 1), fh = Math.max(1, Number(frameHeight) || 1);
    if (!Number(imageWidth) || !Number(imageHeight)) return null;
    const aspect = fw / fh;
    const maxW = Math.min(iw, ih * aspect), maxH = maxW / aspect;
    const c = value(crop);
    const w = Math.min(iw, Math.max(1, maxW / c.zoom));
    const h = Math.min(ih, Math.max(1, maxH / c.zoom));
    const x = Math.min(iw - w, Math.max(0, (iw - w) * c.x / 100));
    const y = Math.min(ih - h, Math.max(0, (ih - h) * c.y / 100));
    return { x, y, w, h };
  }
  // 一覧・詳細・書き出しで同じ見え方に使う img 要素の HTML。
  function imageHTML(url: string, crop: unknown, className = "crop-img", extra = ""): string {
    return `<img class="${className}" src="${url}" alt="" draggable="false" style="${style(crop)}${extra}">`;
  }
  return Object.freeze({ DEFAULT, MAX_ZOOM, ASPECT, CSS_VARS, applyAspectVars, normalize, value, keysFor, normalizeCrops, get, style, draw, rect, imageHTML });
});
