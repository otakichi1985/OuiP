"use strict";
// OuiPの年表ルール。画面・保存・アプリ全体の状態は参照しない。
type YearEntry = { year?: { n?: unknown; label?: unknown } | null; [key: string]: unknown };
type TimelineSettings = { yearPosition: 'top' | 'side'; order: string[]; sortMode: 'asc' | 'desc' | 'manual' };
export type TimelineModelApi = {
  yearNumber(entry: YearEntry | null | undefined): number | null;
  yearKey(entry: YearEntry | null | undefined): string;
  yearNumberText(entry: YearEntry | null | undefined, calendar?: string): string;
  yearText(entry: YearEntry | null | undefined, calendar?: string): string;
  settings(value: unknown): TimelineSettings;
  yearOrder(entries: YearEntry[], saved?: string[], sortMode?: string): string[];
  moveYear(order: string[], key: string, target: string, after?: boolean): string[];
  groups<T extends YearEntry>(list: T[], order: string[]): { key: string; entries: T[] }[];
};
(function (root: Record<string, unknown>, factory: () => TimelineModelApi) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TimelineModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function (): TimelineModelApi {
  function yearNumber(entry: YearEntry | null | undefined): number | null {
    const n = entry?.year?.n;
    if (n == null || (typeof n === 'string' && !n.trim())) return null;
    return Number.isFinite(Number(n)) ? Number(n) : null;
  }
  function yearKey(entry: YearEntry | null | undefined): string {
    const n = yearNumber(entry);
    return n == null ? 'year:unknown' : `year:${n}`;
  }
  function yearNumberText(entry: YearEntry | null | undefined, calendar = ''): string {
    const n = yearNumber(entry);
    if (n == null) return '年 未定';
    return `${calendar ? calendar + ':' : ''}${n}年`;
  }
  function yearText(entry: YearEntry | null | undefined, calendar = ''): string {
    const label = entry?.year?.label;
    return label ? `${yearNumberText(entry, calendar)}（${String(label)}）` : yearNumberText(entry, calendar);
  }
  function settings(value: unknown): TimelineSettings {
    const v = (value || {}) as { order?: unknown; sortMode?: unknown; yearPosition?: unknown };
    const order: string[] = Array.isArray(v.order) ? [...new Set((v.order as unknown[]).filter((k): k is string => typeof k === 'string'))] : [];
    const sortMode: TimelineSettings['sortMode'] = ['asc', 'desc', 'manual'].includes(String(v.sortMode)) ? v.sortMode as TimelineSettings['sortMode'] : order.length ? 'manual' : 'asc';
    return { yearPosition: v.yearPosition === 'top' ? 'top' : 'side', order, sortMode };
  }
  function yearOrder(entries: YearEntry[], saved: string[] = [], sortMode = saved.length ? 'manual' : 'asc'): string[] {
    const years = new Map(entries.map((entry) => [yearKey(entry), yearNumber(entry)]));
    const natural = [...years.keys()].sort((a, b) => {
      const x = years.get(a), y = years.get(b);
      return x == null ? (y == null ? 0 : 1) : y == null ? -1 : (sortMode === 'desc' ? y - x : x - y);
    });
    if (sortMode !== 'manual') return natural;
    const ordered = [...new Set(saved)].filter((key) => years.has(key));
    return [...ordered, ...natural.filter((key) => !ordered.includes(key))];
  }
  function moveYear(order: string[], key: string, target: string, after = false): string[] {
    if (key === target || !order.includes(key) || !order.includes(target)) return [...order];
    const next = order.filter((k) => k !== key);
    next.splice(next.indexOf(target) + (after ? 1 : 0), 0, key);
    return next;
  }
  function groups<T extends YearEntry>(list: T[], order: string[]): { key: string; entries: T[] }[] {
    const grouped = new Map<string, T[]>();
    for (const entry of list) {
      const key = yearKey(entry);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(entry);
    }
    return order.filter((key) => grouped.has(key)).map((key) => ({ key, entries: grouped.get(key)! }));
  }
  return { yearNumber, yearKey, yearNumberText, yearText, settings, yearOrder, moveYear, groups };
});
