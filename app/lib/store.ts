// データ層: 世界ひとつ分をフォルダーに持つ。画面とは分け、node:test で確かめる。
// 形: world.json / entries/<id>.json / relations.json / board.json / assets/
// 未定は値の文字列ではなく {open:true} で持ち、作った時点で消えない番号(no)を振る。
export type {};
import type { Board, BoardItem, BoardLink, Diagram, Entry, EntryImage, Field, Organization, Relation, Story, TagMap, World } from "../types/models.ts";

const fs: typeof import("node:fs") = require("node:fs");
const fsp: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const crypto: typeof import("node:crypto") = require("node:crypto");
const GraphLayout: {
  positions(members: string[], positions: Record<string, [number, number]>, entries: Entry[]): Record<string, [number, number]>;
  normalizeGrid(grid: unknown): unknown;
} = require("../renderer/graph-layout.ts");
const ImageSet: { list(entry: unknown): EntryImage[] } = require("../renderer/image-set.ts");
const ImageCrop: { normalizeCrops(input: unknown, kind: string): unknown } = require("../renderer/image-crop.ts");
const CharacterStats: { normalizeBlocks(input: unknown, prev: unknown): { blocks: unknown[] } | undefined } = require("../renderer/character-stats.ts");
const CharacterUnits: { normalize(tags: TagMap, input: unknown): Record<string, string> } = require("../renderer/character-units.ts");
const FreeGraph: { normalize(input: unknown, prev: unknown): Record<string, unknown> } = require('../renderer/free-graph.ts');
const { normalizeOrganizations, membershipIds } = require("./organizations.ts") as {
  normalizeOrganizations(input: unknown): Organization[];
  membershipIds(value: unknown, organizations: Organization[] | undefined): string[];
};
const { normalizeStatusConcepts, needsItemIds } = require("./status-concepts.ts") as {
  normalizeStatusConcepts(input: unknown): { id: string; items: { id?: string }[] }[];
  needsItemIds(list: unknown): boolean;
};
const statusConcepts = require("./status-concepts.ts") as { newId(): string };
const StatusModel: {
  normalizeSet(input: unknown): { id: string; items: { id?: string }[] };
  normalizeAssignments(input: unknown): unknown[];
} = require("../renderer/status-model.ts");
const DiagramModel: {
  normalizeTemplates(input: unknown): unknown;
  normalize(input: unknown): Record<string, unknown>;
} = require("../renderer/diagram-model.ts");
const Attributes: {
  normalizeDefinitions(input: unknown): Rec[];
  normalizeViews(input: unknown, definitions: unknown[]): Rec[];
  addToViews(views: Rec[], name: string): void;
} = require("../renderer/attributes.ts");
const StoryModel: { normalizeStory(input: unknown): Story } = require("../renderer/story-model.ts");

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec => value as Rec;

const SCHEMA = 1;
const KINDS: string[] = ["人物", "用語", "場所", "出来事"];
const CHARACTER_TAGS = ["年齢", "身長", "性別", "所属", "身分", "誕生日"];

function newId(prefix: string): string {
  return prefix + "-" + crypto.randomBytes(5).toString("hex");
}

// 一時ファイルに書いてから名前を変えて置き換える
async function writeJson(file: string, data: unknown): Promise<void> {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + "." + process.pid + ".tmp";
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
  await fsp.rename(tmp, file);
}
async function readJson<T = unknown>(file: string, fallback?: T): Promise<T> {
  try {
    const parsed: unknown = JSON.parse(await fsp.readFile(file, "utf8")); return parsed as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT" && fallback !== undefined) return fallback;
    throw e;
  }
}

function defaultWorld(): World {
  return {
    schemaVersion: SCHEMA,
    title: "無題の世界",
    note: "",
    image: null,
    calendar: "",
    eras: [],
    order: [],
    nextOpenNo: 1,
    map: { image: null },
    termTabs: [],
    organizations: [],
    statusConcepts: [],
    statusEnabled: true,
    // 属性はタグの分類に付ける型・単位・選択肢。値は entries の tags にそのまま置く。
    attributes: [],
    attributeViews: [],
  };
}

// 項目の正規化: 未定には番号を振る。番号は一度振ったら変えない
function normalizeFields(world: World, fields: unknown): Field[] {
  return (Array.isArray(fields) ? fields : [])
    .filter((f: Rec) => f && String(f.key || "").trim())
    .map((f: Rec) => {
      // 番号を持つ（一度未定だった）項目の値が空なら、同じ番号の未定に戻す
      const value = String(f.value ?? "").trim();
      const open = !!f.open || (f.no != null && !value);
      const out: Field = { key: String(f.key).trim(), value: open ? null : value, open };
      if (f.no != null) out.no = f.no as number;
      if (out.open && out.no == null) out.no = world.nextOpenNo++;
      return out;
    });
}

function normalizeTags(tags: unknown): TagMap {
  const out: TagMap = {};
  for (const [k, vs] of Object.entries((tags || {}) as Record<string, unknown>)) {
    const key = String(k).trim();
    const list = [...new Set((Array.isArray(vs) ? (vs as unknown[]) : [vs]).map((v) => String(v).trim()).filter(Boolean))];
    if (key) out[key] = list;
  }
  return out;
}
// 画面ごとの見え方（ImageCrop）。使わない枠は落とし、既定だけなら持たない。
// 旧世界は読み込み時だけ変換する。最初に図を編集するまでは既存ファイルを変えない。
function collections(world: World, entries: Entry[], relations: Relation[]): { maps: Diagram[]; graphs: Diagram[] } {
  return {
    maps: (world.maps as Diagram[] | undefined) ?? ((world.map?.image || entries.some((e) => e.geo)) ? [{ id: "map-legacy", name: "世界地図", image: world.map?.image || null, positions: Object.fromEntries(entries.filter((e) => e.geo).map((e) => [e.id, e.geo])) as Record<string, [number, number]> }] : []),
    graphs: (world.graphs as Diagram[] | undefined) ?? [{ id: "graph-legacy", name: "人物の関係", members: entries.filter((e) => e.kind === "人物").map((e) => e.id), positions: Object.fromEntries(entries.filter((e) => e.relPos).map((e) => [e.id, e.relPos])) as Record<string, [number, number]>, relations }],
  };
}

class Store {
  dir: string;
  queue: Promise<unknown>;
  constructor(dir: string) {
    this.dir = dir;
    this.queue = Promise.resolve();
  }
  // 書き込みは1本の列に並べる
  serial<T>(fn: () => T | Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }
  p(...xs: string[]): string {
    return path.join(this.dir, ...xs);
  }

  checkImage(value: unknown): string | null {
    if (value !== null && (typeof value !== "string" || !/^assets\/(character|image)-[0-9a-f]{64}\.(png|jpg|jpeg|webp)$/.test(value))) throw new Error("画像の場所が不正");
    if (value && !fs.existsSync(this.p(value))) throw new Error("画像が見つかりません");
    return value as string | null;
  }

  async init(): Promise<void> {
    await fsp.mkdir(this.p("entries"), { recursive: true });
    await fsp.mkdir(this.p("assets"), { recursive: true });
    if (!fs.existsSync(this.p("world.json"))) await writeJson(this.p("world.json"), defaultWorld());
    if (!fs.existsSync(this.p("relations.json"))) await writeJson(this.p("relations.json"), []);
    if (!fs.existsSync(this.p("board.json"))) await writeJson(this.p("board.json"), { items: [], links: [] });
    // ステータスの定義の項目にIDが無ければ一度だけ振って保存する（各キャラの値はIDでつながるため、読むたびに変わってはいけない）。
    const world = await readJson<World>(this.p("world.json"), defaultWorld());
    if (needsItemIds(world.statusConcepts)) await writeJson(this.p("world.json"), { ...world, statusConcepts: normalizeStatusConcepts(world.statusConcepts) });
  }

  async load(): Promise<{ world: World; entries: Entry[]; relations: Relation[]; board: Board; stories: Story[] }> {
    const world: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
    world.attributes = Attributes.normalizeDefinitions(world.attributes);
    world.attributeViews = Attributes.normalizeViews(world.attributeViews, world.attributes);
    const names = (await fsp.readdir(this.p("entries")).catch(() => [] as string[])).filter((n) => n.endsWith(".json"));
    const entries: Entry[] = [];
    for (const n of names) entries.push(await readJson<Entry>(this.p("entries", n)));
    const rank = new Map(world.order.map((id, i) => [id, i]));
    entries.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || String(a.id).localeCompare(b.id));
    const relations: Relation[] = await readJson<Relation[]>(this.p("relations.json"), []);
    const board: Board = await readJson<Board>(this.p("board.json"), { items: [], links: [] });
    const storyNames = (await fsp.readdir(this.p("stories")).catch(() => [] as string[])).filter((n) => n.endsWith(".json"));
    const stories: Story[] = [];
    for (const n of storyNames) stories.push(StoryModel.normalizeStory(await readJson(this.p("stories", n))));
    const storyRank = new Map((Array.isArray(world.storyOrder) ? world.storyOrder : []).map((id, i) => [id, i]));
    stories.sort((a, b) => (storyRank.get(a.id) ?? 1e9) - (storyRank.get(b.id) ?? 1e9) || String(a.id).localeCompare(b.id));
    Object.assign(world, collections(world, entries, relations));
    return { world, entries, relations, board, stories };
  }

  updateWorld(patch: Rec): Promise<World> {
    return this.serial(async () => {
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      for (const k of ["title", "note", "calendar"] as const) if (k in patch) w[k] = String(patch[k] ?? "");
      // 作者名は画像や閲覧用ページに載せる名前。前後の空白を除き、長すぎる値は拒否する。
      if ("author" in patch) { const author = String(patch.author ?? "").trim(); if (author.length > 200) throw new Error("作者名は200文字以内にしてください"); w.author = author; }
      // ふりがなの既定位置。キャラごとに上書きできる（entry.readingPlace）。
      if ("readingPlace" in patch) w.readingPlace = patch.readingPlace === "above" ? "above" : "below";
      if ("image" in patch) w.image = this.checkImage(patch.image);
      // 一覧の並び。存在する項目だけを重複なく並べ、送られなかった項目は元の順で末尾に残す。
      if ("order" in patch) {
        if (!Array.isArray(patch.order) || (patch.order as unknown[]).some((id) => typeof id !== "string")) throw new Error("並び順が不正です");
        const names = (await fsp.readdir(this.p("entries")).catch(() => [] as string[])).filter((n) => n.endsWith(".json"));
        const exist = new Set(names.map((n) => n.slice(0, -5)));
        const order: string[] = [];
        for (const id of patch.order as string[]) if (exist.has(id) && !order.includes(id)) order.push(id);
        for (const id of w.order) if (exist.has(id) && !order.includes(id)) order.push(id);
        for (const id of [...exist].sort()) if (!order.includes(id)) order.push(id);
        w.order = order;
      }
      if ("eras" in patch)
        w.eras = ((patch.eras as Rec[]) || [])
          .filter((e) => String(e.label || "").trim() && Number.isFinite(Number(e.from)))
          .map((e) => ({ from: Number(e.from), label: String(e.label).trim() }))
          .sort((a, b) => a.from - b.from);
      if ("termTabs" in patch) w.termTabs = patch.termTabs as unknown[];
      if ("timeline" in patch) {
        const value = patch.timeline;
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('年表の設定が不正です');
        const next = { yearPosition: 'side', order: [] as string[], ...(w.timeline || {}), ...(value as Rec) };
        if (!['side', 'top'].includes(String(next.yearPosition)) || !Array.isArray(next.order) || (next.order as unknown[]).length > 10000) throw new Error('年表の設定が不正です');
        if ((next.order as unknown[]).some((key): boolean => typeof key !== 'string' || (key !== 'year:unknown' && (!key.startsWith('year:') || !Number.isFinite(Number(key.slice(5))) || key !== 'year:' + String(Number(key.slice(5))))))) throw new Error('年表の順序が不正です');
        // 旧保存順は手動として読む。明示されたモードだけを保存し、既存の形を保つ。
        if ('sortMode' in next && !['asc', 'desc', 'manual'].includes(String(next.sortMode))) throw new Error('年表の並び順が不正です');
        w.timeline = { yearPosition: String(next.yearPosition), order: [...new Set(next.order as string[])], ...('sortMode' in next ? { sortMode: String(next.sortMode) } : {}) };
      }
      if ("map" in patch) w.map = { ...w.map, ...(patch.map as Rec) };
      // 1組織ずつの部分更新で、古いrendererスナップショットの上書きを避ける。
      const oldOrganizations = w.organizations;
      if ("organizations" in patch) w.organizations = normalizeOrganizations(patch.organizations);
      if ("organization" in patch) {
        const input = patch.organization as Rec;
        const previous = w.organizations.find((o) => o.id === input.id);
        if (input.id && !previous) throw new Error("組織が見つかりません");
        const organization = { ...previous, ...input, id: previous?.id || newId("org") };
        w.organizations = normalizeOrganizations(previous ? w.organizations.map((o) => o.id === previous.id ? organization : o) : [...w.organizations, organization]);
      }
      if ("deleteOrganization" in patch) {
        const id = patch.deleteOrganization;
        if (!w.organizations.some((o) => o.id === id)) throw new Error("組織が見つかりません");
        w.organizations = normalizeOrganizations(w.organizations.filter((o) => o.id !== id).map((o) => o.parentId === id ? { ...o, parentId: null } : o));
      }
      if ("statusEnabled" in patch) w.statusEnabled = patch.statusEnabled !== false;
      if ("attributes" in patch) w.attributes = Attributes.normalizeDefinitions(patch.attributes);
      if ("attributeViews" in patch) w.attributeViews = Attributes.normalizeViews(patch.attributeViews, w.attributes || []);
      if ("linkTemplates" in patch) w.linkTemplates = DiagramModel.normalizeTemplates(patch.linkTemplates);
      if ("statusConcepts" in patch) w.statusConcepts = normalizeStatusConcepts(patch.statusConcepts);
      if ("statusConcept" in patch) {
        const input = patch.statusConcept as Rec;
        const previous = (w.statusConcepts as Rec[] || []).find((c) => c.id === input.id) as Rec | undefined;
        const concept: Rec = { ...previous, ...input, id: previous?.id || input.id || statusConcepts.newId() };
        w.statusConcepts = normalizeStatusConcepts(previous ? (w.statusConcepts as Rec[] || []).map((c) => c.id === previous.id ? concept : c) : [...(w.statusConcepts || []), concept]);
      }
      if ("deleteStatusConcept" in patch) {
        const id = patch.deleteStatusConcept;
        if (!(w.statusConcepts as Rec[] || []).some((c) => c.id === id)) throw new Error("ステータスが見つかりません");
        w.statusConcepts = normalizeStatusConcepts((w.statusConcepts as Rec[] || []).filter((c) => c.id !== id));
      }
      const remaining = new Set(w.organizations.map((o) => o.id));
      const removed = new Set(oldOrganizations.filter((o) => !remaining.has(o.id)).map((o) => o.id));
      if (removed.size) await this.cleanOrganizationReferences(w, removed);
      // 比率の調整は廃止。概要の画像は元画像を全体表示する。
      delete w.imageAdjust;
      await writeJson(this.p("world.json"), w);
      return w;
    });
  }

  async cleanOrganizationReferences(world: World, removed: Set<string>): Promise<void> {
    const keepRelation = (r: Relation): boolean => !removed.has(r.a) && !removed.has(r.b);
    for (const graph of world.graphs || []) {
      if (graph.format === 'free' || graph.format === 'canvas') continue; // 自由配置の図は消えた項目を「削除された項目」と出す（書き換えない）
      graph.organizationIds = (graph.organizationIds || []).filter((id) => !removed.has(id));
      for (const id of removed) if (graph.positions) delete graph.positions[id];
      graph.relations = (graph.relations || []).filter(keepRelation);
    }
    for (const n of (await fsp.readdir(this.p("entries"))).filter((n) => n.endsWith(".json"))) {
      const e = await readJson<Entry>(this.p("entries", n));
      let changed = false;
      for (const key of ["organizationIds", "refs"] as const) {
        const ids = e[key];
        if (ids && ids.some((id) => removed.has(id))) { e[key] = ids.filter((id) => !removed.has(id)); changed = true; }
      }
      if (changed) await writeJson(this.p("entries", n), e);
    }
    const relations = await readJson<Relation[]>(this.p("relations.json"), []);
    await writeJson(this.p("relations.json"), relations.filter(keepRelation));
    const board = await readJson<Board>(this.p("board.json"), { items: [], links: [] });
    const gone = new Set(board.items.filter((i) => i.ref && removed.has(i.ref)).map((i) => i.id));
    board.items = board.items.filter((i) => !gone.has(i.id));
    board.links = board.links.filter((l) => !gone.has(l.from) && !gone.has(l.to));
    await writeJson(this.p("board.json"), board);
    await this.cleanStoryReferences(removed);
  }

  async cleanStoryReferences(removed: Set<string> | undefined): Promise<void> {
    if (!removed || !removed.size) return;
    const storyNames = (await fsp.readdir(this.p("stories")).catch(() => [] as string[])).filter((n) => n.endsWith(".json"));
    for (const n of storyNames) {
      const st = await readJson<Rec>(this.p("stories", n));
      let changed = false;
      if (Array.isArray(st.refs) && (st.refs as string[]).some((id) => removed.has(id))) {
        st.refs = (st.refs as string[]).filter((id) => !removed.has(id));
        changed = true;
      }
      if (Array.isArray(st.scenes)) {
        for (const sc of st.scenes as Rec[]) {
          if (Array.isArray(sc.refs) && (sc.refs as string[]).some((id) => removed.has(id))) {
            sc.refs = (sc.refs as string[]).filter((id) => !removed.has(id));
            changed = true;
          }
        }
      }
      if (changed) await writeJson(this.p("stories", n), st);
    }
  }

  saveDiagram(type: "maps" | "graphs", input: Rec): Promise<Rec> {
    return this.serial(async () => {
      if (!["maps", "graphs"].includes(type)) throw new Error("図の種類が不正");
      const { world, entries } = await this.load();
      const listOf = (): Diagram[] => (type === "maps" ? world.maps : world.graphs) || [];
      const setList = (next: Diagram[]): void => { if (type === "maps") world.maps = next; else world.graphs = next; };
      const prev = (listOf().find((d) => d.id === input.id) || {}) as Diagram;
      const d: Diagram = { ...prev, ...input, id: prev.id || newId(type === "maps" ? "map" : "graph"), name: String(input.name ?? prev.name ?? "").trim() };
      if (!d.name) throw new Error("図の名前を入れてください");
      // 自由配置の関係図（形式 canvas）。項目・矢印は配列ごと置き換え、指定がなければ前のまま。
      if (type === 'graphs' && (input.format === 'canvas' || prev.format === 'canvas')) {
        if (prev.id && prev.format !== 'canvas') throw Error('この関係図はこの形式では保存できません');
        const g = DiagramModel.normalize({ format: 'canvas', items: input.items ?? prev.items ?? [], links: input.links ?? prev.links ?? [], grid: input.grid ? { ...rec(prev.grid), ...rec(input.grid) } : prev.grid });
        const saved = { id: d.id, name: d.name, ...g } as Diagram;
        setList(listOf().some((x) => x.id === saved.id) ? listOf().map((x) => x.id === saved.id ? saved : x) : [...listOf(), saved]);
        await writeJson(this.p('world.json'), world); return saved;
      }
      if (type === 'graphs' && (input.format === 'free' || prev.format === 'free')) {
        if (prev.id && prev.format !== 'free') throw Error('旧関係図は複製して編集してください');
        const free = { id: d.id, name: d.name, ...FreeGraph.normalize(input, prev) } as Diagram;
        setList(listOf().some((g) => g.id === free.id) ? listOf().map((g) => g.id === free.id ? free : g) : [...listOf(), free]);
        await writeJson(this.p('world.json'), world); return free;
      }
      const people = new Set(entries.filter((e) => e.kind === "人物").map((e) => e.id));
      const orgs = new Set(world.organizations.map((o) => o.id));
      const allowed = new Set(type === "maps" ? entries.filter((e) => e.kind === "場所").map((e) => e.id) : [...people, ...orgs]);
      // 関係図の部分保存でも他の人物の確定済み位置を落とさない。
      const savedPositions = type === "graphs" ? { ...prev.positions, ...(input.positions as Rec) } : d.positions;
      d.positions = Object.fromEntries(Object.entries(savedPositions || {}).filter(([id]) => allowed.has(id)).map(([id, p]) => {
        if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)) throw new Error("位置が不正");
        return [id, (type === "graphs" ? [...(p as number[])] : (p as number[]).map(Math.round)) as [number, number]];
      })) as Record<string, [number, number]>;
      if (type === "maps") {
        if (d.image && !/^assets\/map\.(png|jpg|jpeg|webp)$/.test(d.image)) this.checkImage(d.image);
        d.image = d.image || null;
        // 比率の調整は廃止。地図の背景は元画像を全体表示する。
        delete d.imageAdjust;
        // 画像にグリッドを重ねて場所を置きやすくする。使わないときは保存しない。
        if ("grid" in input) { if (input.grid) d.grid = true; else { delete d.grid; delete d.gridSize; } }
        if (d.grid && "gridSize" in input) d.gridSize = Math.round(Math.min(200, Math.max(10, Number(input.gridSize) || 50)));
        // 固定したピンは一覧で持ち、場所が消えたら落とす。
        if ("lockedPins" in input && Array.isArray(input.lockedPins)) { const locks = [...new Set(input.lockedPins as string[])].filter((id) => allowed.has(id)); if (locks.length) d.lockedPins = locks; else delete d.lockedPins; }
      } else {
        d.members = [...new Set(d.members || [])].filter((id) => people.has(id));
        d.organizationIds = [...new Set(d.organizationIds || [])].filter((id) => orgs.has(id));
        d.groupDisplay = d.groupDisplay === "nodes" ? "nodes" : "frames";
        const ids = new Set([...d.members, ...d.organizationIds]);
        // 人物の未配置算出順は従来通り。組織追加・表示切替で人物位置を変えない。
        const personPositions = GraphLayout.positions(d.members, d.positions || {}, entries);
        const organizationPositions = Object.fromEntries(d.organizationIds.map((id, i) => [id, d.positions?.[id] || [100 + (i % 6) * 150, 80 + Math.floor(i / 6) * 100]]));
        d.positions = { ...personPositions, ...organizationPositions } as Record<string, [number, number]>;
        d.grid = GraphLayout.normalizeGrid(input.grid === undefined ? prev.grid : { ...rec(prev.grid), ...rec(input.grid) });
        d.relations = (d.relations || []).filter((r) => ids.has(r.a) && ids.has(r.b) && r.a !== r.b).map((r) => ({ id: r.id || newId("r"), a: r.a, b: r.b, label: String(r.label || ""), style: ["family", "friend", "rival"].includes(r.style) ? r.style : "friend" }));
      }
      setList(listOf().some((x) => x.id === d.id) ? listOf().map((x) => x.id === d.id ? d : x) : [...listOf(), d]);
      await writeJson(this.p("world.json"), world);
      return d;
    });
  }

  deleteDiagram(type: "maps" | "graphs", id: string): Promise<void> {
    return this.serial(async () => {
      if (!["maps", "graphs"].includes(type)) throw new Error("図の種類が不正");
      const { world } = await this.load();
      if (type === "maps") world.maps = (world.maps || []).filter((d) => d.id !== id);
      else world.graphs = (world.graphs || []).filter((d) => d.id !== id);
      await writeJson(this.p("world.json"), world);
    });
  }

  importEditedImage(bytes: unknown): Promise<string> {
    return this.serial(async () => {
      if (!(bytes instanceof Uint8Array) || bytes.length > 20 * 1024 * 1024) throw new Error("画像は20MB以下にしてください");
      const buffer = Buffer.from(bytes);
      if (!buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error("PNG画像を指定してください");
      const hash = crypto.createHash("sha256").update(buffer).digest("hex");
      const rel = `assets/image-${hash}.png`;
      await fsp.writeFile(this.p(rel), buffer);
      return rel;
    });
  }

  // 旧形式のステータス（キャラごとの項目）を、世界観の定義と割り当てへ移す。
  // plan は StatusModel.applyMigration の結果。先に定義を足し、その後キャラごとに「割り当てを書く＋旧形式を消す」を1ファイルずつ行う。
  // 途中で止まっても、各キャラは旧形式か新形式のどちらかで揃っている（両方を失わない）。
  migrateStatus(plan: unknown): Promise<{ moved: number }> {
    return this.serial(async () => {
      if (!plan || typeof plan !== 'object' || typeof (plan as Rec).entries !== 'object' || !(plan as Rec).entries) throw new Error('移行の内容が不正です');
      const p = plan as { set?: unknown; entries: Record<string, unknown> };
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p('world.json'), defaultWorld())) };
      if (p.set) {
        const set = StatusModel.normalizeSet(p.set);
        if ((w.statusConcepts as Rec[] || []).some((c) => c.id === set.id)) throw new Error('同じIDのステータスがあります');
        w.statusConcepts = normalizeStatusConcepts([...(w.statusConcepts || []), set]);
        await writeJson(this.p('world.json'), w);
      }
      let moved = 0;
      for (const [id, sets] of Object.entries(p.entries)) {
        if (!/^c-[0-9a-f]+$/.test(id)) throw new Error('キャラのIDが不正です');
        const file = this.p('entries', id + '.json');
        const prev = await readJson<Entry | null>(file, null);
        if (!prev || prev.kind !== '人物') continue;
        const next: Entry = { ...prev, statusSets: StatusModel.normalizeAssignments(sets) };
        delete next.stats;
        if ((next.statusSets as unknown[]).length === 0) delete next.statusSets;
        await writeJson(file, next);
        moved++;
      }
      return { moved };
    });
  }

  // 項目を作る・直す。idが無ければ作る
  saveEntry(input: Rec): Promise<Entry> {
    return this.serial(async () => {
      if (!KINDS.includes(input.kind as string)) throw new Error("種類が不正: " + input.kind);
      const name = String(input.name || "").trim();
      if (!name) throw new Error("名前が空");
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      const isNew = !input.id;
      const prefix = ({ 人物: "c", 用語: "t", 場所: "p", 出来事: "e" } as Record<string, string>)[input.kind as string] ?? "";
      const id = isNew ? newId(prefix) : String(input.id);
      if (!/^[a-z]-[0-9a-f]+$/.test(id)) throw new Error("idが不正");
      const prev: Entry = isNew ? ({} as Entry) : await readJson<Entry>(this.p("entries", id + ".json"), {} as Entry);
      const e = {
        id,
        kind: String(input.kind),
        name,
        desc: String(input.desc ?? prev.desc ?? ""),
        fields: normalizeFields(w, input.fields ?? prev.fields),
        tags: normalizeTags(input.tags ?? prev.tags ?? (input.kind === "人物" ? Object.fromEntries(CHARACTER_TAGS.map((k) => [k, []])) : {})),
      } as Entry;
      if (e.kind === "用語") {
        const image = this.checkImage("image" in input ? input.image : prev.image ?? null);
        e.image = image;
        const crops = ImageCrop.normalizeCrops("crops" in input ? input.crops : prev.crops, "用語");
        if (crops && e.image) e.crops = crops;
      }
      if (e.kind === "場所") {
        const image = this.checkImage("image" in input ? input.image : prev.image ?? null);
        e.image = image;
        const crops = ImageCrop.normalizeCrops("crops" in input ? input.crops : prev.crops, "場所");
        if (crops && e.image) e.crops = crops;
      }
      if (e.kind === "人物") {
        // アイコンだけ別画像にしたいときの任意の画像。なければカード画像から切り出す。
        const icon = this.checkImage("icon" in input ? input.icon : prev.icon ?? null);
        e.icon = icon;
        // 複数画像。古い1枚データ（image/imageAdjust/imageCrop）はここで1枚目として読む。
        const source = input.images !== undefined ? input.images : ImageSet.list(prev);
        const images: EntryImage[] = [];
        const seen = new Set<string>();
        if (Array.isArray(source)) for (const raw of source as Rec[]) {
          if (!raw || typeof raw.image !== "string" || !raw.image || seen.has(raw.image)) continue;
          const image = this.checkImage(raw.image);
          if (!image) continue;
          const item: EntryImage = { image };
          const caption = String(raw.caption ?? "").trim().slice(0, 1000);
          if (caption) item.caption = caption;
          images.push(item); seen.add(image);
        }
        const requestedThumb = input.image !== undefined ? input.image : prev.image;
        if (input.image === null) {
          images.length = 0;
        }
        let thumb = requestedThumb == null ? null : images.find((item) => item.image === requestedThumb) || images[0] || null;
        if (requestedThumb && !images.some((item) => item.image === requestedThumb)) {
          const image = this.checkImage(requestedThumb);
          if (image) { thumb = { image }; images.unshift(thumb); }
        }
        if (images.length) e.images = images;
        e.image = thumb ? thumb.image : null;
        // 見え方。大カード・小/中カード・アイコンの位置と拡大率だけを持つ。
        const crops = ImageCrop.normalizeCrops("crops" in input ? input.crops : prev.crops, "人物");
        if (crops && (e.image || e.icon)) e.crops = crops;
      }
      if (e.kind === "人物") {
        e.tagUnits = CharacterUnits.normalize(e.tags, input.tagUnits === undefined ? prev.tagUnits ?? {} : input.tagUnits);
        const placements = (input.tagPositions ?? prev.tagPositions ?? {}) as Record<string, string>;
        e.tagPositions = Object.fromEntries(Object.keys(e.tags).map((key) => [key, ["above", "below", "bottom", "hidden"].includes(placements[key] ?? "") ? placements[key] : "below"]));
        e.reading = String(input.reading ?? prev.reading ?? "").trim();
        // ふりがなを名前の上に出すキャラだけ印を持つ（既定は名前の下）。世界の既定と違うときだけ持つ。
        const readingPlace = input.readingPlace === undefined ? prev.readingPlace : input.readingPlace;
        if (readingPlace === "above" || readingPlace === "below") e.readingPlace = readingPlace; else delete e.readingPlace;
        e.sections = ((input.sections ?? prev.sections ?? []) as { title?: unknown; text?: unknown }[]).map((s) => ({ title: String(s.title ?? "").trim(), text: String(s.text ?? "") })).filter((s) => s.title || s.text);
        if (e.sections.some((s) => !s.title)) throw new Error("文章の見出しを入れてください");
        e.hue = Number.isFinite(input.hue) ? input.hue as number : prev.hue ?? [...name].reduce((s, c) => s + (c.codePointAt(0) ?? 0) * 37, 0) % 360;
        e.relPos = (input.relPos ?? prev.relPos ?? null) as [number, number] | null;
        e.organizationIds = membershipIds(input.organizationIds === undefined ? prev.organizationIds || [] : input.organizationIds, w.organizations);
        const stats = CharacterStats.normalizeBlocks(input.stats, prev.stats);
        if (stats !== undefined && stats.blocks.length) e.stats = stats;
        // 世界観の定義への割り当てと、このキャラは出さない印。
        const assigned = StatusModel.normalizeAssignments(input.statusSets === undefined ? prev.statusSets : input.statusSets);
        if (assigned.length) e.statusSets = assigned;
        if ((input.statusHidden === undefined ? prev.statusHidden : input.statusHidden) === true) e.statusHidden = true;
        // 横長カードのステータスをグラフで出すキャラだけ印を持つ（既定は文字一覧）。
        const cardView = input.statusCardView === undefined ? prev.statusCardView : input.statusCardView;
        if (cardView === 'graph') e.statusCardView = 'graph'; else delete e.statusCardView;
      }
      if (e.kind === "場所") e.geo = (input.geo !== undefined ? input.geo : prev.geo ?? null) as [number, number] | null;
      if (e.kind === "出来事") {
        // null（未定）と未指定（前の値を保持）を区別する。Number(null) は0になる。
        const inputYear = input.year as Rec | undefined;
        const raw = inputYear && Object.hasOwn(inputYear, "n") ? inputYear.n : prev.year?.n;
        const blank = raw == null || (typeof raw === "string" && !raw.trim());
        const n = blank ? null : Number(raw);
        if (!blank && !Number.isFinite(n)) throw new Error("年は数値で入力してください");
        e.year = { n, label: String(inputYear?.label ?? prev.year?.label ?? "") };
        e.refs = ((input.refs ?? prev.refs ?? []) as unknown[]).filter((r): r is string => typeof r === "string");
      }
      if (isNew) w.order.push(id);
      await writeJson(this.p("entries", id + ".json"), e);
      await writeJson(this.p("world.json"), w);
      return e;
    });
  }

  // 属性: タグの分類に型・単位・選択肢を付ける。値は entries の tags にそのまま置く。
  // id はタグの分類名そのもの。名前を変えるときだけ、全キャラの分類名を付け替える。
  saveAttribute(input: Rec | undefined): Promise<Rec> {
    return this.serial(async () => {
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      w.attributes = Attributes.normalizeDefinitions(w.attributes);
      const raw: Rec = input || {};
      const oldId = String(raw.id ?? "").trim();
      const name = String(raw.name ?? oldId).trim();
      if (!name) throw new Error("属性の名前を入れてください");
      if (name.length > 80) throw new Error("属性の名前は80文字以内にしてください");
      const existing = oldId ? (w.attributes as Rec[]).find((d) => d.id === oldId) : null;
      if (oldId && !existing) throw new Error("属性が見つかりません");
      if ((w.attributes as Rec[]).some((d) => d.id === name && d.id !== oldId)) throw new Error("同じ名前の属性があります");
      if (existing && name !== oldId) {
        await this.moveTagKey(oldId, name);
        w.attributes = (w.attributes as Rec[]).map((d) => d.id === oldId ? { ...d, id: name } : d);
        w.attributeViews = ((w.attributeViews || []) as Rec[]).map((v) => ({
          ...v,
          card: ((v.card || []) as string[]).map((id) => id === oldId ? name : id),
          detail: ((v.detail || []) as string[]).map((id) => id === oldId ? name : id),
          filter: ((v.filter || []) as string[]).map((id) => id === oldId ? name : id),
        }));
      }
      const def = Attributes.normalizeDefinitions([{ ...raw, id: name, name }])[0];
      if (!def) throw new Error("属性の内容が不正です");
      const index = (w.attributes as Rec[]).findIndex((d) => d.id === name);
      if (index >= 0) (w.attributes as Rec[])[index] = def; else (w.attributes as Rec[]).push(def);
      w.attributeViews = Attributes.normalizeViews(w.attributeViews, w.attributes);
      if (index < 0) Attributes.addToViews(w.attributeViews as Rec[], name);
      await writeJson(this.p("world.json"), w);
      return def;
    });
  }

  // まとめて属性にする（タグから昇格）。値はすでに tags にあるので、定義を足すだけ。
  saveAttributes(list: unknown): Promise<Rec[]> {
    return this.serial(async () => {
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      w.attributes = Attributes.normalizeDefinitions(w.attributes);
      const defs = Attributes.normalizeDefinitions(list);
      if (!defs.length) throw new Error("属性にするタグを選んでください");
      const before = new Set((w.attributes as Rec[]).map((d) => d.id));
      w.attributes = Attributes.normalizeDefinitions([...(w.attributes as Rec[]), ...defs]);
      w.attributeViews = Attributes.normalizeViews(w.attributeViews, w.attributes);
      const added = defs.filter((d) => !before.has(d.id));
      for (const def of added) Attributes.addToViews(w.attributeViews as Rec[], String(def.id));
      await writeJson(this.p("world.json"), w);
      return added;
    });
  }

  // 属性から外す。値は消さず、自由タグとして残す。
  deleteAttribute(id: unknown): Promise<{ id: string }> {
    return this.serial(async () => {
      const key = String(id ?? "").trim();
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      w.attributes = Attributes.normalizeDefinitions(w.attributes);
      if (!(w.attributes as Rec[]).some((d) => d.id === key)) throw new Error("属性が見つかりません");
      w.attributes = (w.attributes as Rec[]).filter((d) => d.id !== key);
      w.attributeViews = Attributes.normalizeViews(w.attributeViews, w.attributes)
        .map((v) => ({ ...v, card: ((v.card || []) as string[]).filter((x) => x !== key), detail: ((v.detail || []) as string[]).filter((x) => x !== key), filter: ((v.filter || []) as string[]).filter((x) => x !== key) }));
      await writeJson(this.p("world.json"), w);
      return { id: key };
    });
  }

  // 2つの属性を1つにまとめる。値・カード内位置・単位は、まとめる先を優先して残す。
  mergeAttribute(source: unknown, target: unknown): Promise<Rec | undefined> {
    return this.serial(async () => {
      const from = String(source ?? "").trim(), to = String(target ?? "").trim();
      if (!from || !to || from === to) throw new Error("統合する属性を選んでください");
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      w.attributes = Attributes.normalizeDefinitions(w.attributes);
      if (!(w.attributes as Rec[]).some((d) => d.id === from) || !(w.attributes as Rec[]).some((d) => d.id === to)) throw new Error("属性が見つかりません");
      await this.moveTagKey(from, to);
      w.attributes = (w.attributes as Rec[]).filter((d) => d.id !== from);
      w.attributeViews = Attributes.normalizeViews(w.attributeViews, w.attributes).map((v) => ({
        ...v,
        card: [...new Set(((v.card || []) as string[]).map((id) => id === from ? to : id))],
        detail: [...new Set(((v.detail || []) as string[]).map((id) => id === from ? to : id))],
        filter: [...new Set(((v.filter || []) as string[]).map((id) => id === from ? to : id))],
      }));
      await writeJson(this.p("world.json"), w);
      return (w.attributes as Rec[]).find((d) => d.id === to);
    });
  }

  saveAttributeViews(list: unknown): Promise<Rec[]> {
    return this.serial(async () => {
      if (!Array.isArray(list) || !list.length) throw new Error("表示を1つ以上残してください");
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      w.attributes = Attributes.normalizeDefinitions(w.attributes);
      w.attributeViews = Attributes.normalizeViews(list, w.attributes);
      await writeJson(this.p("world.json"), w);
      return w.attributeViews as Rec[];
    });
  }

  // タグの分類名を付け替える。付け替え先に値があれば重複を除いてまとめる。
  async moveTagKey(from: string, to: string): Promise<void> {
    const names = (await fsp.readdir(this.p("entries")).catch(() => [] as string[])).filter((n) => n.endsWith(".json"));
    for (const n of names) {
      const file = this.p("entries", n);
      const e = await readJson<Entry>(file);
      if (!e.tags || !(from in e.tags)) continue;
      e.tags[to] = [...new Set([...(e.tags[to] || []), ...(e.tags[from] || [])])];
      delete e.tags[from];
      if (e.tagPositions && from in e.tagPositions) {
        if (!(to in e.tagPositions)) e.tagPositions[to] = e.tagPositions[from]!;
        delete e.tagPositions[from];
      }
      if (e.tagUnits && from in e.tagUnits) {
        if (!(to in e.tagUnits)) e.tagUnits[to] = e.tagUnits[from]!;
        delete e.tagUnits[from];
      }
      await writeJson(file, e);
    }
  }

  // 位置だけ動かす（相関図・地図のドラッグ）
  moveEntry(id: string, which: string, pos: unknown): Promise<Entry> {
    return this.serial(async () => {
      const f = this.p("entries", id + ".json");
      const e = await readJson<Entry>(f);
      if (which === "rel" && e.kind === "人物") e.relPos = pos as [number, number];
      else if (which === "geo" && e.kind === "場所") e.geo = pos as [number, number];
      else throw new Error("動かせない");
      await writeJson(f, e);
      return e;
    });
  }

  deleteEntry(id: string): Promise<void> {
    return this.serial(async () => {
      if (!/^[a-z]-[0-9a-f]+$/.test(id)) throw new Error("idが不正");
      await fsp.rm(this.p("entries", id + ".json"), { force: true });
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      w.order = w.order.filter((x) => x !== id);
      for (const type of ["maps", "graphs"] as const) for (const d of (type === "maps" ? w.maps : w.graphs) || []) {
        if (d.positions) delete d.positions[id];
        if (d.members) d.members = d.members.filter((x) => x !== id);
        if (d.relations) d.relations = d.relations.filter((r) => r.a !== id && r.b !== id);
      }
      await writeJson(this.p("world.json"), w);
      const rels = (await readJson<Relation[]>(this.p("relations.json"), [])).filter((r) => r.a !== id && r.b !== id);
      await writeJson(this.p("relations.json"), rels);
      const b = await readJson<Board>(this.p("board.json"), { items: [], links: [] });
      const gone = new Set(b.items.filter((i) => i.type === "entry" && i.ref === id).map((i) => i.id));
      b.items = b.items.filter((i) => !gone.has(i.id));
      b.links = b.links.filter((l) => !gone.has(l.from) && !gone.has(l.to));
      await writeJson(this.p("board.json"), b);
      // 出来事の参照からも外す
      const names = (await fsp.readdir(this.p("entries"))).filter((n) => n.endsWith(".json"));
      for (const n of names) {
        const e = await readJson<Entry>(this.p("entries", n));
        if (e.refs && e.refs.includes(id)) {
          e.refs = e.refs.filter((r) => r !== id);
          await writeJson(this.p("entries", n), e);
        }
      }
      await this.cleanStoryReferences(new Set([id]));
    });
  }

  saveStory(input: unknown): Promise<Story> {
    return this.serial(async () => {
      const raw: Rec = input && typeof input === "object" ? input as Rec : {};
      const id = raw.id ? String(raw.id).trim() : newId("s");
      if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("idが不正");
      const title = String(raw.title ?? "").trim();
      if (!title) throw new Error("タイトルを入れてください");
      await fsp.mkdir(this.p("stories"), { recursive: true });
      const story = StoryModel.normalizeStory({ ...raw, id, title, updatedAt: Date.now() });
      await writeJson(this.p("stories", id + ".json"), story);
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      const order = Array.isArray(w.storyOrder) ? [...w.storyOrder] : [];
      if (!order.includes(id)) {
        order.push(id);
        w.storyOrder = order;
        await writeJson(this.p("world.json"), w);
      }
      return story;
    });
  }

  deleteStory(id: string): Promise<void> {
    return this.serial(async () => {
      if (!/^[a-zA-Z0-9_-]+$/.test(String(id || ""))) throw new Error("idが不正");
      await fsp.rm(this.p("stories", id + ".json"), { force: true });
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      if (Array.isArray(w.storyOrder) && w.storyOrder.includes(id)) {
        w.storyOrder = w.storyOrder.filter((x) => x !== id);
        await writeJson(this.p("world.json"), w);
      }
    });
  }

  reorderStories(order: unknown): Promise<string[]> {
    return this.serial(async () => {
      if (!Array.isArray(order)) throw new Error("並び順の形式が不正");
      const seen = new Set<string>();
      const clean: string[] = [];
      for (const item of order as unknown[]) {
        const id = String(item || "").trim();
        if (!id || seen.has(id) || !/^[a-zA-Z0-9_-]+$/.test(id)) continue;
        seen.add(id);
        clean.push(id);
      }
      const w: World = { ...defaultWorld(), ...(await readJson<World>(this.p("world.json"), defaultWorld())) };
      w.storyOrder = clean;
      await writeJson(this.p("world.json"), w);
      return clean;
    });
  }

  saveRelations(list: Rec[] | undefined): Promise<Relation[]> {
    return this.serial(async () => {
      const rels = (list || [])
        .filter((r) => r.a && r.b && r.a !== r.b)
        .map((r) => ({ id: String(r.id || newId("r")), a: String(r.a), b: String(r.b), label: String(r.label || ""), style: ["family", "friend", "rival"].includes(String(r.style)) ? String(r.style) : "friend" }));
      await writeJson(this.p("relations.json"), rels);
      return rels;
    });
  }

  saveBoard(board: { items?: Rec[]; links?: Rec[] }): Promise<Board> {
    return this.serial(async () => {
      const items: BoardItem[] = (board.items || []).map((i) => ({
        id: String(i.id || newId("b")),
        type: i.type === "entry" ? "entry" : "memo",
        ...(i.type === "entry" ? { ref: i.ref as string, ...(typeof i.imageId === "string" && i.imageId ? { imageId: i.imageId } : {}), ...(i.imageMode === "icon" || i.imageMode === "card" ? { imageMode: i.imageMode as string } : {}) } : { text: String(i.text || "") }),
        x: Math.round(Number(i.x) || 0),
        y: Math.round(Number(i.y) || 0),
      }));
      const ids = new Set(items.map((i) => i.id));
      const links: BoardLink[] = (board.links || [])
        .filter((l) => ids.has(l.from as string) && ids.has(l.to as string) && l.from !== l.to)
        .map((l) => ({ id: String(l.id || newId("l")), from: String(l.from), to: String(l.to), label: String(l.label || "") }));
      const b = { items, links };
      await writeJson(this.p("board.json"), b);
      return b;
    });
  }

  // 地図の背景画像をデータのフォルダーへ取り込む
  importMapImage(src: string): Promise<unknown> {
    return this.importImage(src).then((image) => this.updateWorld({ map: { image } }));
  }

  importCharacterImage(src: string): Promise<string> {
    return this.importImage(src);
  }

  importImage(src: string): Promise<string> {
    return this.serial(async () => {
      const ext = path.extname(src).toLowerCase();
      // WebPは新しく取り込まない（Electron 44の画像部品で読めず、調整も書き出しの縮小もできない。2026-10-22、おたきちの判断）。保存済みのWebPは読める。
      if (ext === ".webp") throw new Error("WebPは取り込めません。PNGかJPEGで保存し直してから選んでください");
      if (![".png", ".jpg", ".jpeg"].includes(ext)) throw new Error("PNG・JPEGを選んでください");
      const stat = await fsp.stat(src);
      if (stat.size > 20 * 1024 * 1024) throw new Error("画像は20MB以下にしてください");
      const bytes = await fsp.readFile(src);
      const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      if (!(ext === ".png" ? png : jpg)) throw new Error("画像の形式を確認してください");
      const hash = crypto.createHash("sha256").update(bytes).digest("hex");
      const rel = `assets/image-${hash}${ext}`;
      await fsp.writeFile(this.p(rel), bytes);
      return rel;
    });
  }
}

// 未定の一覧: 番号順に、どの項目のどこかを並べる
function openItems(entries: Entry[]): { no: number; entry: string; kind: string; name: string; key: string }[] {
  const out: { no: number; entry: string; kind: string; name: string; key: string }[] = [];
  for (const e of entries) for (const f of e.fields || []) if (f.open) out.push({ no: f.no ?? 0, entry: e.id, kind: e.kind, name: e.name, key: f.key });
  return out.sort((a, b) => a.no - b.no);
}
module.exports = { Store, openItems, KINDS, SCHEMA, writeJson, readJson }
export type StoreModuleApi = {
  Store: typeof Store;
  openItems: typeof openItems;
  KINDS: typeof KINDS;
  SCHEMA: typeof SCHEMA;
  writeJson: typeof writeJson;
  readJson: typeof readJson;
};
;
