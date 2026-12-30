"use strict";
// 値がほとんど重ならない数値のタグ（年齢・身長など）は、値ごとのボタンではなく範囲で絞り込む。DOMに依存しない。
export type FacetRangeApi = {
  MIN_DISTINCT: number;
  number(value: unknown): number | null;
  isNumeric(values: unknown[]): boolean;
  bounds(values: unknown[]): { min: number; max: number } | null;
  parse(minText: unknown, maxText: unknown): { min: number | null; max: number | null };
  active(range: { min: number | null; max: number | null } | null | undefined): boolean;
  matches(values: unknown[], range: { min: number | null; max: number | null } | null | undefined): boolean;
};
(function (root: Record<string, unknown>, factory: () => FacetRangeApi) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FacetRange = api;
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function () {
  const MIN_DISTINCT = 5; // これより少ない種類なら、今までどおり値のボタンで選ぶ。
  const number = (value: unknown): number | null => {
    const text = String(value ?? '').normalize('NFKC').trim().replace(/,/g, '');
    return text !== '' && /^[-+]?\d+(?:\.\d+)?$/.test(text) ? Number(text) : null;
  };
  // 空でない値がすべて数で、種類が十分に多いときだけ範囲にする。
  function isNumeric(values: unknown[]): boolean {
    const filled = values.map((v) => String(v ?? '').trim()).filter(Boolean);
    return new Set(filled).size >= MIN_DISTINCT && filled.every((v) => number(v) !== null);
  }
  function bounds(values: unknown[]): { min: number; max: number } | null {
    const nums = values.map(number).filter((n): n is number => n !== null);
    return nums.length ? { min: Math.min(...nums), max: Math.max(...nums) } : null;
  }
  // 入力欄の文字から範囲を作る。空欄は「上限・下限なし」、逆順なら入れ替える。数でなければ無視する。
  function parse(minText: unknown, maxText: unknown): { min: number | null; max: number | null } {
    let min = number(minText), max = number(maxText);
    if (min !== null && max !== null && min > max) [min, max] = [max, min];
    return { min, max };
  }
  const active = (range: { min: number | null; max: number | null } | null | undefined): boolean => !!range && (range.min !== null || range.max !== null);
  function matches(values: unknown[], range: { min: number | null; max: number | null } | null | undefined): boolean {
    if (!active(range) || !range) return true;
    return values.some((value) => {
      const n = number(value);
      return n !== null && (range.min === null || n >= range.min) && (range.max === null || n <= range.max);
    });
  }
  return { MIN_DISTINCT, number, isNumeric, bounds, parse, active, matches };
});
