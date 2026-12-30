"use strict";
// 基本情報の値は変えず、単位の既定値・選択肢・表示だけを扱う。
export type CharacterUnitsApi = {
  unit(key: string, selected?: unknown): string;
  options(key: string): string[];
  normalize(tags: Record<string, unknown>, selected?: unknown): Record<string, string>;
  format(value: unknown, key: string, selected?: unknown): string;
};
(function (root: Record<string, unknown>, factory: () => CharacterUnitsApi) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CharacterUnits = api;
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function () {
  const presets: Record<string, string[]> = { 年齢: ['歳', '才', '年', 'か月'], 享年: ['歳', '才'], 身長: ['cm', 'm', 'mm', 'ft', 'in'], 体重: ['kg', 'g', 'lb'] };
  const all = [...new Set(Object.values(presets).flat())];
  const own = (value: unknown, key: string): boolean => value != null && Object.prototype.hasOwnProperty.call(value, key);
  function unit(key: string, selected?: unknown): string {
    return selected === undefined ? presets[key]?.[0] || '' : String(selected);
  }
  function options(key: string): string[] { return ['', ...new Set([...(presets[key] || []), ...all])]; }
  function normalize(tags: Record<string, unknown>, selected: unknown = {}): Record<string, string> {
    if (!selected || typeof selected !== 'object' || Array.isArray(selected)) throw Error('単位の設定が不正です');
    const sel = selected as Record<string, unknown>;
    return Object.fromEntries(Object.keys(tags).filter((key) => own(selected, key)).map((key) => {
      const value = sel[key];
      if (typeof value !== 'string' || !options(key).includes(value)) throw Error('単位を選択してください');
      return [key, value];
    }));
  }
  function format(value: unknown, key: string, selected?: unknown): string {
    const text = String(value ?? ''), suffix = unit(key, selected);
    // 数値・範囲・概数にだけ付与。既存の「16歳」「不明」「約160cm」等はそのまま。
    const numeric = /^[約およそ\s]*(?:[+\-−]?[0-9０-９]+(?:[.．][0-9０-９]+)?)(?:\s*[〜～~―–-]\s*[0-9０-９]+(?:[.．][0-9０-９]+)?)?(?:前後|程度|くらい|以上|以下|未満)?$/u;
    return suffix && numeric.test(text.trim()) ? text + suffix : text;
  }
  return { unit, options, normalize, format };
});
