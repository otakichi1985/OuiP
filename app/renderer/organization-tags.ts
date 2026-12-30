"use strict";
// 所属組織と「所属」タグの対応。選んだ組織名をタグへ足し、外した組織名だけをタグから外す。
// 手で入れた値や、組織と関係のない分類はそのまま残す。
export type OrganizationTagsApi = { merge(tags: Record<string, string[]> | undefined, add?: string[], remove?: string[]): Record<string, string[]> };
(function (root: Record<string, unknown>, factory: () => OrganizationTagsApi) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OrganizationTags = api;
})(typeof globalThis !== "undefined" ? globalThis : undefined as unknown as Record<string, unknown>, function () {
  function merge(tags: Record<string, string[]> | undefined, add: string[] = [], remove: string[] = []): Record<string, string[]> {
    const out: Record<string, string[]> = { ...(tags || {}) };
    const values = new Set(out["所属"] || []);
    for (const name of remove) values.delete(name);
    for (const name of add) values.add(name);
    if (values.size) out["所属"] = [...values];
    else delete out["所属"];
    return out;
  }
  return Object.freeze({ merge });
});
