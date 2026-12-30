"use strict";
// 「未定」の数え方。アプリのカード・年表の「未定 N」、閲覧用HTMLのカードと
// 「未定」の絞り込みで同じものを使う。数えるのは、値のない設定項目・タグ・
// ステータス・出来事の年。
type UnsetEntry = {
  fields?: { open?: boolean }[] | null;
  tags?: Record<string, unknown> | null;
  stats?: unknown;
  kind?: string;
  [key: string]: unknown;
};
export type UnsetApi = { count(entry: UnsetEntry | null | undefined, world?: unknown): number; has(entry: UnsetEntry | null | undefined, world?: unknown): boolean };
type CharStatsLike = { itemsOf(stats: unknown): { value?: unknown }[] };
type StatusModelLike = { resolve(entry: unknown, world: unknown): unknown };
type TimelineModelLike = { yearNumber(entry: unknown): number | null };
(function (root: Record<string, unknown>, factory: (cs: CharStatsLike, sm: StatusModelLike, tm: TimelineModelLike) => UnsetApi) {
  const isNode = typeof module === "object" && module.exports;
  const api = factory(
    isNode ? require("./character-stats.ts") as CharStatsLike : root.CharacterStats as CharStatsLike,
    isNode ? require("./status-model.ts") as StatusModelLike : root.StatusModel as StatusModelLike,
    isNode ? require("./timeline-model.ts") as TimelineModelLike : root.TimelineModel as TimelineModelLike
  );
  if (isNode) module.exports = api;
  else root.EntryUnset = api;
})(typeof globalThis !== "undefined" ? globalThis : undefined as unknown as Record<string, unknown>, function (CharacterStats: CharStatsLike, StatusModel: StatusModelLike, TimelineModel: TimelineModelLike): UnsetApi {
  const list = <T = unknown>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];
  const blank = (value: unknown): boolean => String(value ?? "").trim() === "";
  // world を渡すと割り当て（statusSets）から解決する。閲覧用の書き出しは
  // entry.stats が解決済みなので、world なしでそのまま数える。
  function count(entry: UnsetEntry | null | undefined, world?: unknown): number {
    if (!entry) return 0;
    let n = list<{ open?: boolean }>(entry.fields).filter((field) => field?.open).length;
    // 空のタグは1分類を1件として数える。値の一部が空でも未定として数える。
    for (const values of Object.values(entry.tags || {})) {
      const items = list(values);
      if (!items.length || items.some(blank)) n++;
    }
    const stats = world ? StatusModel.resolve(entry, world) : entry.stats;
    n += CharacterStats.itemsOf(stats).filter((item) => item.value === null || item.value === undefined).length;
    if (entry.kind === "出来事" && TimelineModel.yearNumber(entry) === null) n++;
    return n;
  }
  const has = (entry: UnsetEntry | null | undefined, world?: unknown): boolean => count(entry, world) > 0;
  return Object.freeze({ count, has });
});
