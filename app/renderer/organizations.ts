"use strict";
declare const $: (id: string) => any;
declare const esc: (value: unknown) => string;
declare const api: OrgApi;
declare const toast: (message: string) => void;
declare const refresh: () => Promise<unknown>;
declare const UIAccess: { reportError(message: string, form?: Element | null): void };
declare const S: OrgState;
declare const q: string;
declare const byId: (id: string) => OrgEntry | null | undefined;
declare const activeDiagram: (kind: string) => OrgGraph | null | undefined;
declare const assetURL: (src: string) => string;
declare const RW: number;
declare const RH: number;
declare const emptyState: (icon: string, title: string, note?: string, actions?: string) => string;
declare const writes: { write(task: () => Promise<unknown>): Promise<unknown> };
// 純粋な描画APIはnode:testからも使用。DOM・保存は後半の統合関数に限定する。
type OrgEntry = {
  id: string; kind?: string; name: string; hue?: number | string; organizationIds?: string[];
  tags?: Record<string, string[]>; [key: string]: unknown;
};
type Organization = { id: string; name: string; desc?: string; parentId?: string | null; [key: string]: unknown };
type OrgRelation = { a: string; b: string; style?: string; label?: string; [key: string]: unknown };
type OrgGraph = {
  id?: string; members?: string[]; organizationIds?: string[]; positions?: Record<string, unknown>;
  relations?: OrgRelation[]; groupDisplay?: string; grid?: unknown; [key: string]: unknown;
};
type OrgPoint = [number, number];
type OrgFrame = Organization & { x: number; y: number; width: number; height: number; count: number };
type OrgModel = {
  positions: Record<string, OrgPoint>;
  people: OrgEntry[];
  groups: Organization[];
  frames: OrgFrame[];
  relations: OrgRelation[];
  display: "nodes" | "frames";
};
type LayoutApi = {
  positions(members: string[] | null | undefined, stored: Record<string, unknown> | null | undefined, entries: unknown[]): Record<string, OrgPoint>;
  gridMarkup(grid: unknown, key: unknown): string;
};
type ImageSetApi = { iconSource(entry: unknown): string | null };
type ImageCropGlobal = { style(crop: unknown): string; get(entry: unknown, surface: string): unknown };
type IconsGlobal = { icon(name: string): string; decorate?(root: ParentNode): void };
type OrgState = { entries: OrgEntry[]; world: { organizations?: Organization[]; [key: string]: unknown } };
type OrgApi = {
  updateWorld(patch: Record<string, unknown>): Promise<{ organizations: Organization[] }>;
  saveEntry(entry: Record<string, unknown>): Promise<unknown>;
  saveDiagram(kind: string, patch: Record<string, unknown>): Promise<unknown>;
};
type OrgUIDeps = {
  document: Document;
  $: (id: string) => any;
  esc: (value: unknown) => string;
  api: OrgApi;
  toast: (message: string) => void;
  refresh: () => Promise<unknown>;
  reportError: (message: string, form?: Element | null) => void;
  getState: () => OrgState;
  getQuery: () => string;
  byId: (id: string) => OrgEntry | null | undefined;
  activeDiagram: (kind: string) => OrgGraph | null | undefined;
  assetURL: (src: string) => string;
  RW: number;
  RH: number;
  write: (task: () => Promise<unknown>) => Promise<unknown>;
  queueGraphControl: (task: () => Promise<void>, onError: (e: Error) => Promise<void>) => Promise<unknown>;
  emptyState?: (icon: string, title: string, note?: string, actions?: string) => string;
};
export type OrgGraphApi = {
  model(graph: OrgGraph | null | undefined, entries: OrgEntry[], organizations: Organization[], visibleEntries?: OrgEntry[]): OrgModel;
  markup(graph: OrgGraph | null | undefined, entries: OrgEntry[], organizations: Organization[], visibleEntries: OrgEntry[], assetURL?: (src: string) => string): string;
  framesMarkup(m: OrgModel): string;
  descendants(id: string, organizations: Organization[]): Set<string>;
  createUI(deps: OrgUIDeps): Record<string, (...args: any[]) => any>;
};
(function (root: Record<string, unknown>, factory: (layout: LayoutApi, ImageSet: ImageSetApi) => OrgGraphApi) {
  const isNode = typeof module === "object" && module.exports;
  const layout: LayoutApi = isNode ? require("./graph-layout.ts") as LayoutApi : root.GraphLayout as LayoutApi;
  const ImageSet: ImageSetApi = isNode ? require("./image-set.ts") as ImageSetApi : root.ImageSet as ImageSetApi;
  const api = factory(layout, ImageSet);
  if (isNode) module.exports = api;
  else root.OrganizationGraph = api;
})(typeof globalThis !== "undefined" ? globalThis : undefined as unknown as Record<string, unknown>, function (layout: LayoutApi, ImageSet: ImageSetApi): OrgGraphApi {
  const escape = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]!);
  function descendants(id: string, organizations: Organization[]): Set<string> {
    const found = new Set([id]);
    let changed = true;
    while (changed) { changed = false; for (const o of organizations) if (o.parentId != null && found.has(o.parentId) && !found.has(o.id)) { found.add(o.id); changed = true; } }
    return found;
  }
  function model(graph: OrgGraph | null | undefined, entries: OrgEntry[], organizations: Organization[], visibleEntries: OrgEntry[] = entries): OrgModel {
    const members = graph?.members || [], organizationIds = graph?.organizationIds || [];
    const positions = layout.positions(members, graph?.positions, entries);
    const groups = organizationIds.map((id) => organizations.find((o) => o.id === id)).filter((o): o is Organization => Boolean(o));
    groups.forEach((o, i) => { const p = graph?.positions?.[o.id] as unknown; positions[o.id] = Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) ? [p[0] as number, p[1] as number] : [100 + (i % 6) * 150, 80 + Math.floor(i / 6) * 100]; });
    const people = visibleEntries.filter((e) => members.includes(e.id));
    const ids = new Set([...people.map((e) => e.id), ...groups.map((o) => o.id)]);
    const frameById = new Map<string, OrgFrame>();
    function frameFor(o: Organization): OrgFrame {
      if (frameById.has(o.id)) return frameById.get(o.id)!;
      const family = descendants(o.id, organizations);
      // 非表示人物も囲みに含め、フィルタ操作で枠と接続先を飛ばさない。
      const inside = entries.filter((e) => members.includes(e.id) && (e.organizationIds || []).some((id) => family.has(id)));
      const points = [...groups.filter((g) => family.has(g.id)).map((g) => positions[g.id]!), ...inside.map((e) => positions[e.id]!)];
      const children = groups.filter((g) => g.id !== o.id && family.has(g.id)).map(frameFor);
      const pad = 38 + Math.min(6, family.size - 1) * 12;
      // 中心点でなくアイコン上端から見出しの行高+間隔を確保する。
      // 子の囲みも含めて外へ広げ、人物/組織の保存座標には触らない。
      const left = Math.min(...points.map((p) => p[0] - 65 - pad), ...children.map((f) => f.x - 12));
      const top = Math.min(...points.map((p) => p[1] - 22), ...children.map((f) => f.y)) - pad;
      const right = Math.max(...points.map((p) => p[0] + 65 + pad), ...children.map((f) => f.x + f.width + 12));
      const bottom = Math.max(...points.map((p) => p[1] + 60 + pad), ...children.map((f) => f.y + f.height + 12));
      const frame: OrgFrame = { ...o, x: left, y: top, width: right - left, height: bottom - top, count: inside.length };
      frameById.set(o.id, frame); return frame;
    }
    const frames = groups.map(frameFor).sort((a, b) => b.width * b.height - a.width * a.height);
    return { positions, people, groups, frames, relations: (graph?.relations || []).filter((r) => ids.has(r.a) && ids.has(r.b)), display: graph?.groupDisplay === "nodes" ? "nodes" : "frames" };
  }
  function framesMarkup(m: OrgModel): string {
    if (m.display !== "frames") return "";
    return m.frames.map((o) => {
      const limit = Math.max(8, Math.floor((o.width - 24) / 13) - 6);
      const name = o.name.length > limit ? o.name.slice(0, limit - 1) + "…" : o.name;
      return `<g class="organization-frame" data-organization-frame="${escape(o.id)}" pointer-events="none"><rect x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" rx="8"/><text x="${o.x + 12}" y="${o.y + 22}">${escape(name)}（${o.count}人）</text><title>${escape(o.name)}</title></g>`;
    }).join("");
  }
  function markup(graph: OrgGraph | null | undefined, entries: OrgEntry[], organizations: Organization[], visibleEntries: OrgEntry[], assetURL: (src: string) => string = () => ""): string {
    const m = model(graph, entries, organizations, visibleEntries), p = m.positions;
    const edges = m.relations.map((r) => {
      const [x1, y1] = p[r.a]!, [x2, y2] = p[r.b]!, style = ["family", "friend", "rival"].includes(r.style || "") ? r.style : "friend";
      return `<line class="edge ${style}" data-ea="${escape(r.a)}" data-eb="${escape(r.b)}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><text class="elab" data-ea="${escape(r.a)}" data-eb="${escape(r.b)}" x="${(x1!+x2!)/2}" y="${(y1!+y2!)/2-4}" text-anchor="middle">${escape(r.label)}</text>`;
    }).join("");
    const people = m.people.map((e) => {
      const [x, y] = p[e.id]!, id = escape(e.id);
      const src = ImageSet.iconSource(e);
      const cropApi = (globalThis as unknown as { ImageCrop?: ImageCropGlobal }).ImageCrop;
      const cropStyle = cropApi ? cropApi.style(cropApi.get(e, "icon")) : "";
      const face = src ? `<foreignObject x="-22" y="-22" width="44" height="44"><div xmlns="http://www.w3.org/1999/xhtml" style="width:44px;height:44px;border-radius:50%;overflow:hidden"><img src="${assetURL(src)}" alt="" draggable="false" style="display:block;width:100%;height:100%;${cropStyle}"></div></foreignObject>` : `<text class="ini" y="6" text-anchor="middle">${escape([...e.name][0])}</text>`;
      return `<g class="nd" data-node="${id}" data-which="rel" transform="translate(${x},${y})" tabindex="0" role="button" aria-label="${escape(e.name)}"><circle r="22" fill="hsl(${Number(e.hue) || 0} 45% 62%)"/>${face}<text y="46" text-anchor="middle">${escape(e.name)}</text></g>`;
    }).join("");
    const nodes = m.groups.map((o) => { const [x,y] = p[o.id]!; return `<g class="nd organization-node" data-node="${escape(o.id)}" data-organization-node data-which="rel" transform="translate(${x},${y})" tabindex="0" role="button" aria-label="組織 ${escape(o.name)}"><rect x="-65" y="-18" width="130" height="36" rx="5"/><text y="5" text-anchor="middle">${escape(o.name.length > 10 ? o.name.slice(0,9) + "…" : o.name)}</text><title>${escape(o.name)}</title></g>`; }).join("");
    return `<div class="vis organization-graph"><svg viewBox="0 0 960 560" role="img" aria-label="関係図">${layout.gridMarkup(graph?.grid,graph?.id)}<g data-organization-frames>${framesMarkup(m)}</g>${edges}${people}${nodes}</svg></div>`;
  }
  function createUI({ document, $, esc, api, toast, refresh, reportError, getState, getQuery, byId, activeDiagram, assetURL, RW, RH, write, queueGraphControl, emptyState = (icon, title, note = "", actions = "") => `<div class="empty"><p>${title}</p>${note ? `<p>${note}</p>` : ""}${actions}</div>` }: OrgUIDeps): Record<string, (...args: any[]) => any> {
    const icons = (): IconsGlobal | undefined => (globalThis as unknown as { Icons?: IconsGlobal }).Icons;
    const orgTags = (): { merge(tags: Record<string, string[]> | undefined, add?: string[], remove?: string[]): Record<string, string[]> } => (globalThis as unknown as { OrganizationTags: { merge(tags: Record<string, string[]> | undefined, add?: string[], remove?: string[]): Record<string, string[]> } }).OrganizationTags;
    function organizationControls(graph: OrgGraph | null = null): string {
      return `<div class="row organization-controls">${graph ? `<label>組織の表示 <select data-group-display data-graph-id="${esc(graph.id)}"><option value="frames" ${graph.groupDisplay !== "nodes" ? "selected" : ""}>名前付き囲み</option><option value="nodes" ${graph.groupDisplay === "nodes" ? "selected" : ""}>組織ノード</option></select></label>` : '<button type="button" class="b sm primary" data-new-organization>組織を追加</button>'}</div>`;
    }
    function organizationList(list: Organization[] = getState().world.organizations || []): string {
      const S = getState();
      const q = getQuery();
      return `<div class="organization-list">${list.length ? list.map((o) => {
        const parent = (S.world.organizations || []).find((p) => p.id === o.parentId);
        const n = S.entries.filter((e) => e.organizationIds?.includes(o.id)).length;
        return `<section class="organization-row"><div><strong>${esc(o.name)}</strong><span class="small muted">${parent ? `親組織: ${esc(parent.name)} ・ ` : ""}所属 ${n}人</span>${o.desc ? `<p>${esc(o.desc)}</p>` : ""}</div><button type="button" class="b quiet sm" data-site-export="${esc(JSON.stringify({ organizationIds: [o.id], entryIds: S.entries.filter((e) => e.organizationIds?.includes(o.id)).map((e) => e.id) }))}">${icons() ? icons()!.icon("export") : ""}閲覧用ページを書き出す</button><button type="button" class="b quiet sm" data-edit-organization="${esc(o.id)}">編集</button><button type="button" class="b quiet sm danger" data-delete-organization="${esc(o.id)}">削除</button></section>`;
      }).join("") : q ? emptyState("search", "条件に合う組織はありません", "検索の言葉を変えるか、条件を解除してください。", '<button type="button" class="b sm" data-clear-search>条件解除</button>') : emptyState("organization", "組織はまだありません", "上の「組織を追加」から登録すると、キャラの所属先に選べます。")}</div>`;
    }
    function organizationMembershipControl(e: Partial<OrgEntry> = {}): string {
      const S = getState();
      const organizations = S.world.organizations || [];
      return `<fieldset class="organization-membership"><legend>所属先（共通組織・複数選択）</legend>${organizations.length ? `<div class="organization-picker">${organizations.map((o) => `<label><input type="checkbox" data-organization-membership value="${esc(o.id)}" ${e.organizationIds?.includes(o.id) ? "checked" : ""}>${esc(o.name)}</label>`).join("")}</div>` : '<span class="small muted">組織タブで組織を追加できます。</span>'}<p class="small muted">選んだ組織は「所属」タグにも入ります。手で入れた「所属」タグの値は残します。</p></fieldset>`;
    }
    function selectedOrganizationIds(form: HTMLFormElement): string[] {
      return [...form.querySelectorAll<HTMLInputElement>("[data-organization-membership]:checked")].map((i) => i.value);
    }
    function organizationDiagramControl(graph: OrgGraph = {}): string {
      const S = getState();
      const organizations = S.world.organizations || [];
      return `<fieldset class="organization-membership"><legend>図に表示する組織</legend><div class="organization-picker">${organizations.map((o) => `<label><input type="checkbox" data-diagram-organization value="${esc(o.id)}" ${graph.organizationIds?.includes(o.id) ? "checked" : ""}>${esc(o.name)}<button type="button" class="b quiet sm" data-organization-members="${esc(o.id)}">所属人物も選択</button></label>`).join("") || '<span class="small muted">組織タブで組織を追加してください。</span>'}</div><label>組織の表示 <select data-diagram-group-display><option value="frames" ${graph.groupDisplay !== "nodes" ? "selected" : ""}>名前付き囲み</option><option value="nodes" ${graph.groupDisplay === "nodes" ? "selected" : ""}>組織ノード</option></select></label><p class="small muted">人物と組織は別々に選択します。囲みには親組織の配下も含みます。複数所属の囲みは重なる場合があります。</p></fieldset>`;
    }
    function organizationDiagramSelection(form: HTMLFormElement): { organizationIds: string[]; groupDisplay: string } {
      return { organizationIds: [...form.querySelectorAll<HTMLInputElement>("[data-diagram-organization]:checked")].map((i) => i.value), groupDisplay: form.querySelector<HTMLSelectElement>("[data-diagram-group-display]")?.value || "frames" };
    }
    function organizationRelationCandidates(graph: OrgGraph | null | undefined = activeDiagram("graphs")): (OrgEntry | Organization)[] {
      const S = getState();
      // 合成ID集合: 人物c-...と組織org-...。接頭辞の付け直しは不要。
      return [...S.entries.filter((e) => graph?.members?.includes(e.id)), ...(S.world.organizations || []).filter((o) => graph?.organizationIds?.includes(o.id))];
    }
    function organizationGraph(list: OrgEntry[]): string {
      const S = getState();
      const graph = activeDiagram("graphs");
      return organizationControls(graph) + markup(graph, S.entries, S.world.organizations || [], list, assetURL);
    }
    function organizationForm(id: string | null = null): void {
      const S = getState();
      const organizations = S.world.organizations || [], o = organizations.find((x) => x.id === id);
      const people = S.entries.filter((e) => e.kind === "人物");
      const excluded = o ? descendants(o.id, organizations) : new Set<string>();
      $("viewer").innerHTML = `<div class="vh"><h3 id="vt">${o ? "組織を編集" : "組織を追加"}</h3><button class="b quiet icon-btn" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div><form id="organization-form" data-id="${esc(o?.id || "")}"><div class="organization-form-body"><label for="organization-name">組織名</label><input id="organization-name" required value="${esc(o?.name || "")}"><label for="organization-parent">親組織</label><select id="organization-parent"><option value="">なし</option>${organizations.filter((p) => !excluded.has(p.id)).map((p) => `<option value="${esc(p.id)}" ${p.id === o?.parentId ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select><label for="organization-desc">説明</label><textarea id="organization-desc" rows="4">${esc(o?.desc || "")}</textarea><fieldset class="organization-people"><legend>所属するキャラ</legend>${people.length ? `<div class="organization-picker">${people.map((e) => `<label><input type="checkbox" data-organization-person value="${esc(e.id)}" ${o && (e.organizationIds || []).includes(o.id) ? "checked" : ""}>${esc(e.name)}</label>`).join("")}</div><p class="small muted">選んだキャラの所属先と「所属」タグに、この組織名が入ります。</p>` : '<span class="small muted">人物タブでキャラを登録できます。</span>'}</fieldset></div><div class="modal-actions row"><button type="button" class="b quiet" data-vclose>キャンセル</button><button type="submit" class="b primary">${o ? "OK" : "追加"}</button></div></form>`; const ic = icons(); if (ic && ic.decorate) ic.decorate($("viewer"));
      $("veil").hidden = false; $("organization-name").focus();
    }


    function organizationCameraFit(graph: OrgGraph): { x: number; y: number; z: number } {
      const S = getState();
      const m = model(graph, S.entries, S.world.organizations || []);
      const points = Object.values(m.positions), frames = m.display === "frames" ? m.frames : [];
      const left = Math.min(0, ...points.map((p) => p[0] - 80), ...frames.map((f) => f.x - 15));
      const top = Math.min(0, ...points.map((p) => p[1] - 40), ...frames.map((f) => f.y - 15));
      const right = Math.max(RW, ...points.map((p) => p[0] + 80), ...frames.map((f) => f.x + f.width + 15));
      const bottom = Math.max(RH, ...points.map((p) => p[1] + 70), ...frames.map((f) => f.y + f.height + 15));
      return { x: left, y: top, z: Math.min(1, RW / (right-left), RH / (bottom-top)) };
    }
    function updateOrganizationFrames(svg: Element, graph: OrgGraph, movedId: string, point: OrgPoint): void {
      const S = getState();
      const group = svg.querySelector("[data-organization-frames]"); if (!group) return;
      const positions = { ...graph.positions, [movedId]: point };
      group.innerHTML = framesMarkup(model({ ...graph, positions }, S.entries, S.world.organizations || []));
    }
    document.addEventListener("click", (ev) => {
      const S = getState();
      const button = (ev.target as Element).closest("button") as HTMLButtonElement | null; if (!button) return;
      if ("newOrganization" in button.dataset) organizationForm();
      else if (button.dataset.editOrganization) organizationForm(button.dataset.editOrganization);
      else if (button.dataset.organizationMembers) {
        const family = descendants(button.dataset.organizationMembers, S.world.organizations || []);
        document.querySelectorAll<HTMLInputElement>("[data-member]").forEach((input) => { if ((byId(input.value)?.organizationIds || []).some((id) => family.has(id))) input.checked = true; });
      } else if (button.dataset.deleteOrganization) {
        const o = (S.world.organizations || []).find((x) => x.id === button.dataset.deleteOrganization); if (!o) return;
        $("viewer").innerHTML = `<div class="vh"><h3 id="vt">組織の削除</h3><button class="b quiet icon-btn" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div><p>「${esc(o.name)}」を削除します。人物は削除しません。所属先・図の組織と接続を解除し、直属の子組織は親なしにします。</p><form id="organization-delete-form" data-id="${esc(o.id)}"><div class="modal-actions row"><button type="button" class="b quiet" data-vclose>キャンセル</button><button type="submit" class="b danger">組織を削除</button></div></form>`; const ic = icons(); if (ic && ic.decorate) ic.decorate($("viewer"));
        $("veil").hidden = false;
      }
    });
    document.addEventListener("submit", async (ev) => {
      const form0 = ev.target as HTMLFormElement;
      if (!["organization-form", "organization-delete-form"].includes(form0.id)) return;
      ev.preventDefault(); const form = form0, button = form.querySelector<HTMLButtonElement>('[type="submit"]')!; button.disabled = true;
      try {
        if (form.id === "organization-delete-form") {
          await write(async () => { await api.updateWorld({ deleteOrganization: form.dataset.id }); await refresh(); });
        } else {
          const before = getState(), editing = form.dataset.id || "";
          const beforeIds = new Set((before.world.organizations || []).map((o) => o.id));
          const previous = (before.world.organizations || []).find((o) => o.id === editing) || null;
          const name = $("organization-name").value.trim();
          const wanted = new Set([...form.querySelectorAll<HTMLInputElement>("[data-organization-person]:checked")].map((input) => input.value));
          await write(async () => {
            const nextWorld = await api.updateWorld({ organization: { ...(editing ? { id: editing } : {}), name, parentId: ($("organization-parent") as HTMLSelectElement).value || null, desc: ($("organization-desc") as HTMLTextAreaElement).value } });
            const org = editing ? nextWorld.organizations.find((o) => o.id === editing) : nextWorld.organizations.find((o) => !beforeIds.has(o.id));
            if (org) {
              for (const entry of before.entries.filter((e) => e.kind === "人物")) {
                const had = (entry.organizationIds || []).includes(org.id), want = wanted.has(entry.id);
                const renamed = !!(previous && previous.name !== org.name && had);
                if (!had && !want && !renamed) continue;
                const ids = new Set(entry.organizationIds || []);
                if (want) ids.add(org.id); else ids.delete(org.id);
                const add = want ? [org.name] : [];
                const remove = [...(renamed && previous ? [previous.name] : []), ...(!want && had ? [org.name] : [])];
                const tags = orgTags().merge(entry.tags, add, remove);
                await api.saveEntry({ id: entry.id, kind: "人物", name: entry.name, organizationIds: [...ids], tags });
              }
            }
            await refresh();
          });
        }
        $("veil").hidden = true;
      } catch (e) { reportError((e as Error).message + '。入力内容を確認して再試行してください。', form); button.disabled = false; }
    });
    document.addEventListener("change", (ev) => {
      const target = ev.target as HTMLInputElement;
      if (!target.matches("[data-group-display]")) return;
      const id = target.dataset.graphId, groupDisplay = target.value;
      queueGraphControl(async () => {
        await api.saveDiagram("graphs", { id, groupDisplay }); await refresh();
      }, async (e) => { toast(e.message); await refresh(); });
    });
    return { organizationControls, organizationList, organizationMembershipControl, selectedOrganizationIds, organizationDiagramControl, organizationDiagramSelection, organizationRelationCandidates, organizationGraph, organizationForm, organizationCameraFit, updateOrganizationFrames };
  }
  return { model, markup, framesMarkup, descendants, createUI };
});


// app.js / canvas-tools.js の後に読込。親のtypeof guardから呼び出す。
if (typeof module !== "object" || !module.exports) {
  Object.assign(globalThis, (globalThis as unknown as { OrganizationGraph: OrgGraphApi }).OrganizationGraph.createUI({
    document, $, esc, api, toast, refresh,
    reportError: (message, form) => UIAccess.reportError(message, form),
    getState: () => S, getQuery: () => q, byId, activeDiagram, assetURL, RW, RH, emptyState,
    write: task => writes.write(task),
    queueGraphControl: (task, onError) => writes.write(async () => { try { await task(); } catch (e) { await onError(e as Error); } }),
  }));
}
