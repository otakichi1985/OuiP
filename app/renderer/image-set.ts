"use strict";
// キャラの複数画像。保存は entry.images（{image, caption?}）と、互換用の
// entry.image（サムネイルのパス）。見え方は entry.crops（ImageCrop）に持つ。
// 画像の同一性はパスで持つ（同じファイルを1項目として扱う）。
export type ImageSetApi = {
  list(entry: unknown): { image: string; caption: string }[];
  thumbnail(entry: unknown): { image: string; caption: string } | null;
  paths(entry: unknown): string[];
  iconSource(entry: unknown): string | null;
  chosen(entry: unknown, image: unknown): string | null;
};
(function (root: Record<string, unknown>, factory: () => ImageSetApi) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ImageSet = api;
})(typeof globalThis !== "undefined" ? globalThis : undefined as unknown as Record<string, unknown>, function () {
  const text = (value: unknown): string => String(value ?? "");
  const copy = (item: { image?: unknown; caption?: unknown }): { image: string; caption: string } => ({
    image: text(item.image),
    caption: text(item.caption),
  });
  // 表示・編集に使う画像の並び。古い1枚データと、imagesを持たないデータも吸収する。
  function list(entry: unknown): { image: string; caption: string }[] {
    if (!entry) return [];
    const e = entry as { kind?: string; images?: { image?: unknown; caption?: unknown }[]; image?: unknown };
    const raw = e.kind === "人物" && Array.isArray(e.images) ? e.images : [];
    const out: { image: string; caption: string }[] = [];
    const seen = new Set<string>();
    const add = (item: { image?: unknown; caption?: unknown } | null | undefined): void => {
      if (!item || typeof item.image !== "string" || !item.image || seen.has(item.image)) return;
      seen.add(item.image);
      out.push(copy(item));
    };
    for (const item of raw) add(item);
    if (typeof e.image === "string" && e.image && !seen.has(e.image)) add({ image: e.image });
    return out;
  }
  function thumbnail(entry: unknown): { image: string; caption: string } | null {
    const items = list(entry);
    return items.find((item) => item.image === (entry as { image?: unknown } | null | undefined)?.image) || items[0] || null;
  }
  function paths(entry: unknown): string[] {
    return list(entry).map((item) => item.image);
  }
  // 名前横・関係図・カード内の顔に使う画像。人物は任意の別画像、なければカード画像。
  function iconSource(entry: unknown): string | null {
    if (!entry) return null;
    const e = entry as { kind?: string; icon?: unknown; image?: unknown };
    if (e.kind === "人物" && e.icon) return String(e.icon);
    return e.image ? String(e.image) : null;
  }
  // ボードの項目が選んだ画像。受け取った共有ボードだけが持つ。消えた画像なら通常の画像へ戻す。
  function chosen(entry: unknown, image: unknown): string | null {
    const e = entry as { image?: unknown } | null | undefined;
    return image && list(entry).some((item) => item.image === image) ? String(image) : e?.image ? String(e.image) : null;
  }
  return Object.freeze({ list, thumbnail, paths, iconSource, chosen });
});
