"use strict";
// 図の単位・共通のキャンバス操作・元画像を残す画像編集。
declare const $: (id: string) => any;
declare const esc: (value: unknown) => string;
declare const toast: (message: string) => void;
declare const writes: { idle(): Promise<void>; write<T>(task: () => Promise<T>): Promise<T> };
type CanvasEntry = { id: string; kind: string; name: string; hue?: number | string; tags?: Record<string, string[]>; [key: string]: any };
type CanvasDiagram = { id: string; name: string; format?: string; members: string[]; organizationIds?: string[]; groupDisplay?: string; positions: Record<string, [number, number]>; relations: any[]; grid?: unknown; gridSize?: number; image?: string | null; [key: string]: any };
declare const S: {
  world: { maps: CanvasDiagram[]; graphs: CanvasDiagram[]; [key: string]: any };
  entries: CanvasEntry[];
  [key: string]: any;
};
declare const api: {
  saveDiagram(kind: string, body: Record<string, unknown>): Promise<any>;
  deleteDiagram(kind: string, id: string): Promise<unknown>;
  readImage(rel: string): Promise<string>;
  importEditedImage(bytes: Uint8Array): Promise<string>;
  [key: string]: any;
};
declare const refresh: () => Promise<unknown>;
declare const renderBook: () => void;
declare const run: <T>(fn: () => Promise<T>) => Promise<T>;
declare const byId: (id: string) => any;
declare const svgPoint: (svg: SVGSVGElement, ev: { clientX: number; clientY: number }) => { x: number; y: number };
declare const viewState: { openAttr(key: string, fallback: boolean): string };
declare const mapSelection: Set<string>;
declare const markMapSelection: (svg: SVGSVGElement) => void;
declare const characterIcon: (e: unknown) => string;
declare const organizationDiagramControl: ((graph: Record<string, unknown>) => string) | undefined;
declare const organizationDiagramSelection: (form: HTMLFormElement) => { organizationIds: string[]; members?: string[] };
declare const organizationCameraFit: ((graph: unknown) => { x: number; y: number; z: number }) | undefined;
type PenStart = { id: string; svg: SVGSVGElement };
type PanState = { svg: SVGSVGElement | null; el: Element; c: { x: number; y: number; z: number }; x: number; y: number; ox: number; oy: number; factor: number };
type MapBandState = { svg: SVGSVGElement; x0: number; y0: number; moved: boolean; add: boolean; pointer: number };
type ImageEditState = { image: HTMLImageElement; accept: (image: string, adjust: Record<string, unknown>) => Promise<void> | void; source: string; x: number; y: number; scale: number; base: number; status: string; selectTrim: boolean; trim?: { x: number; y: number; w: number; h: number } | null };
declare const diagramEditor: {
  decorate(g: any, opts: { canvasStage: (vis: Element, overlays: string) => HTMLElement; canvasViewControls: (key: string, label: string, extra?: string) => string; guide?: string }): void;
  fit(g: any): { x: number; y: number; z: number };
};
declare const decorateFreeGraph: (graph: any) => void;
declare const freeGraphCameraFit: (graph: any) => { x: number; y: number; z: number };
declare const selectEditPage: ((tab: string) => void) | undefined;
declare const saveDrawerWidth: (mode: boolean | string) => void;
declare const emptyState: (icon: string, title: string, note: string, actions?: string) => string;
declare const Icons: { icon(name: string): string; decorate?(root: ParentNode): void };
declare const UIAccess: { reportError(message: string, form?: Element | null): void };
declare const GraphLayout: {
  normalizeGrid(grid: unknown): { visible: boolean; snap: boolean; size: number };
  WIDTH: number;
  arrange(members: string[], mode: string, grid: unknown, positions: Record<string, unknown>): Record<string, unknown>;
};
declare const SearchQuery: { allWords(words: (string | undefined)[], q: string): boolean };
declare const STYLE: Record<string, string>;
declare const imageError: (e: unknown) => void;
declare const ImageAdjustment: {
  FRAME_GROUPS: { label: string; frames: { value: string; label: string }[] }[];
  presetFor(ratio: number): { value: string } | null;
  frameSize(ratio: number): { width: number; height: number };
  output(e: any, canvas: HTMLCanvasElement): { width: number; height: number; draw: [number, number, number, number, number, number, number, number] };
  reframe(e: any, canvas: HTMLCanvasElement, next: { width: number; height: number }): Record<string, unknown>;
};
declare const MW: number;
declare const RH: number;
declare const RW: number;
declare const MH: number;
let penMode = false;
let graphArrangeMode = "rows";
function graphControls(graph: CanvasDiagram): string {
  const grid = GraphLayout.normalizeGrid(graph.grid);
  return `<div class="row graph-controls" data-graph-controls="${esc(graph.id)}"><label><input type="checkbox" data-graph-grid ${grid.visible ? "checked" : ""}>グリッド表示</label><label><input type="checkbox" data-graph-snap ${grid.snap ? "checked" : ""}>スナップ</label><label>間隔 <input type="number" data-graph-grid-size min="10" max="200" step="1" value="${grid.size}" aria-label="グリッド間隔"> px</label><label for="graph-arrange-mode">配置</label><select id="graph-arrange-mode">${Object.entries({ rows: "段組み", circle: "円形", horizontal: "横並び", vertical: "縦並び" }).map(([mode, label]) => `<option value="${mode}" ${mode === graphArrangeMode ? "selected" : ""}>${label}</option>`).join("")}</select><button class="b sm" data-graph-arrange ${graph.members.length ? "" : "disabled"}>一括整列</button></div>`;
}
async function openGraphArrange() {
  const id = activeDiagram("graphs")?.id;
  const mode = $("graph-arrange-mode")?.value || graphArrangeMode;
  await writes.idle();
  const graph = S.world.graphs.find((g) => g.id === id);
  if (!graph?.members.length) { toast("整列する人物がいません。編集で人物を追加してください。"); return; }
  const label = ({ rows: "段組み", circle: "円形", horizontal: "横並び", vertical: "縦並び" } as Record<string, string>)[mode] || mode;
  $("viewer").innerHTML = `<div class="vh"><h3 id="vt">一括整列の確認</h3><button class="b quiet icon-btn" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div><p>「${esc(graph.name)}」の全${graph.members.length}人を${label}に配置します。非表示の人物も対象になり、現在の配置を置き換えます。</p><p class="small muted">人物の重なりを避けるため、横並び・縦並びは枠内で折り返します。人数やグリッド間隔が大きいときは枠の下へ広がります。</p><form id="graph-arrange-form" data-id="${esc(id)}" data-mode="${mode}"><div class="modal-actions row"><button type="button" class="b quiet" data-vclose>キャンセル</button><button type="submit" class="b primary">整列する</button></div></form>`; if (typeof Icons !== "undefined" && Icons && Icons.decorate) Icons.decorate($("viewer"));
  $("veil").hidden = false;
  ($("graph-arrange-form") as HTMLElement).querySelector<HTMLElement>('[type="submit"]')!.focus();
}
const selectedDiagram: { maps: string | null; graphs: string | null } = { maps: null, graphs: null };
function activeDiagram(type: string): CanvasDiagram | null {
  const list = (S.world[type] || []) as CanvasDiagram[];
  return list.find((d) => d.id === selectedDiagram[type as keyof typeof selectedDiagram]) || (type === 'graphs' ? list.find(d => d.format === 'canvas') || list.find(d => d.format === 'free') : null) || list[0] || null;
}
// 図の外には「どの図か」と図そのものの操作だけを置き、描く・見る操作はキャンバスの上に重ねる。
function diagramToolbar(type: string): string {
  const current = activeDiagram(type);
  const label = type === "maps" ? "地図" : "関係図";
  const clone = type === "graphs" ? `<button class="b quiet sm" data-free-clone>${Icons.icon("copy")}${["free", "canvas"].includes(current?.format || "") ? "この図を複製" : "ノードで作る図として複製"}</button>` : "";
  const menu = current ? `<details class="menu" data-menu><summary class="b sm quiet">${Icons.icon("more")}${label}の変更・削除</summary><div class="menu-pop" role="group" aria-label="この${label}の操作"><button class="b quiet sm" data-edit-diagram="${type}">${Icons.icon("rename")}名前を変更</button>${clone}<hr><button class="b quiet sm danger" data-delete-diagram="${type}" data-keep-menu>${Icons.icon("remove")}<span class="label">削除</span></button></div></details>` : "";
  const exportSite = current ? `<button class="b quiet sm" type="button" data-site-export="${esc(JSON.stringify({ [type === "maps" ? "mapIds" : "graphIds"]: [current.id] }))}">${Icons.icon("export")}閲覧用ページを書き出す</button>` : "";
  return `<label class="small diagram-label" for="diagram-select">${Icons.icon(type === "maps" ? "map" : "graph")}${label}</label><select id="diagram-select" data-diagram-select="${type}">${((S.world[type] || []) as CanvasDiagram[]).map((d) => `<option value="${esc(d.id)}" ${d.id === current?.id ? "selected" : ""}>${esc(d.name)}${type === 'graphs' && !['free', 'canvas'].includes(d.format || '') ? '（旧図）' : ''}</option>`).join("")}</select><button class="b sm" data-new-diagram="${type}">${Icons.icon("add")}新しい${label}</button>${menu}${exportSite}`;
}
// 図の上の操作のしかた（関係図と地図で同じ操作・同じ言葉）。kind: 'diagram' | 'map'
function canvasGuide(kind: string): string {
  const rows = [
    ['クリック', kind === 'map' ? 'ピンを選ぶ（離すと詳細を開く）' : '選ぶ'],
    ['Shift＋クリック', '選ぶものを足す・外す'],
    ['空いている所を左ドラッグ', '範囲で選ぶ'],
    ['選んだものをドラッグ', 'まとめて動かす'],
    ['中ボタンでドラッグ／Space＋ドラッグ', '図を動かす'],
    ['ホイール／＋−', '拡大・縮小'], ['「全体」ボタン', '全体を表示'],
    ...(kind === 'map' ? [['右クリック', 'ピンを固定する・編集する']] : [
      ['項目の右の丸をドラッグ', '矢印でつなぐ'],
      ['Ctrl+Z／Ctrl+Y', '元に戻す／やり直す'],
      ['Ctrl+C／V／D', '写す／貼る／複製'],
      ['Delete', '削除'], ['矢印キー（Shiftで10ずつ）', '少しずつ動かす']]),
  ];
  return `<details class="menu menu-up canvas-guide" data-keep-menu><summary class="b quiet sm">操作のしかた</summary><div class="menu-pop" role="note" aria-label="操作のしかた"><dl>${rows.map(([k, v]) => `<dt>${v}</dt><dd>${k}</dd>`).join('')}</dl></div></details>`;
}
// キャンバスの右下に重ねる見る操作。extraは左に足す（表示の設定など）。
function canvasViewControls(key: string, label: string, extra = ""): string {
  return `<div class="canvas-overlay canvas-view">${extra}<button class="b quiet sm" data-camera-zoom="out" data-camera-key="${esc(key)}" aria-label="${label}を縮小" title="縮小">${Icons.icon("zoomOut")}</button><button class="b quiet sm" data-camera-zoom="in" data-camera-key="${esc(key)}" aria-label="${label}を拡大" title="拡大">${Icons.icon("zoomIn")}</button><button class="b quiet sm" data-camera-reset="${esc(key)}" title="全体を表示">${Icons.icon("fit")}全体</button></div>`;
}
// .visを枠で包み、重ねる操作の基準にする。.vis自体はスクロールするので、その中には置かない。
function canvasStage(vis: Element, overlays: string): HTMLElement {
  const stage = document.createElement("div");
  stage.className = "canvas-stage";
  vis.before(stage); stage.append(vis);
  stage.insertAdjacentHTML("beforeend", overlays);
  return stage;
}
function decorateDiagram(v: string): void {
  const type = v === "地図" ? "maps" : "graphs";
  const d = activeDiagram(type);
  const box = $("bookbody");
  box.insertAdjacentHTML("afterbegin", `<div class="diagram-toolbar row">${diagramToolbar(type)}</div>`);
  if (type === 'graphs' && d?.format === 'free') { decorateFreeGraph(d); return; }
  if (type === 'graphs' && d?.format === 'canvas') { diagramEditor.decorate(d, { canvasStage, canvasViewControls, guide: canvasGuide('diagram') }); return; }
  if (!d) {
    box.querySelectorAll(".vis,.legend,#unplaced,.row:not(.diagram-toolbar)").forEach((e: Element) => e.remove());
    box.insertAdjacentHTML("beforeend", type === "maps"
      ? emptyState("map", "地図はまだありません", "国・大陸などの名前で地図を作り、背景の画像を入れて場所を置きます。", `<button class="b primary" data-new-diagram="maps">${Icons.icon("add")}新しい地図</button>`)
      : emptyState("graph", "関係図はまだありません", "キャラや組織とは別に、ノードと矢印を自由に置ける図を作れます。", `<button class="b primary" data-new-diagram="graphs">${Icons.icon("add")}新しい関係図</button>`));
    return;
  }
  box.querySelector(".legend")?.remove();
  if (type === "graphs") box.querySelector(".diagram-toolbar")!.insertAdjacentHTML("afterend", '<p class="small muted">旧関係図の人物・組織の位置はドラッグで変更できます。ノードや矢印の編集は「関係図の変更・削除」の「ノードで作る図として複製」で、元を残して行えます。</p>');
  const svg = (box as HTMLElement).querySelector<SVGSVGElement>(".vis svg");
  if (svg) {
    const d = activeDiagram(type)!;
    const key = type + ":" + d.id;
    svg.dataset.camera = key;
    svg.setAttribute("tabindex","0");
    svg.dataset.width = String(type === "maps" ? MW : RW);
    svg.dataset.height = String(type === "maps" ? MH : RH);
    if (type === "graphs" && !cameras[key] && typeof organizationCameraFit === "function") cameras[key] = organizationCameraFit(d) as { x: number; y: number; z: number };
    applyCamera(svg);
    let edit = "", hint = "";
    if (type === "maps") {
      // 背景が無いうちは選ぶボタンだけ。あるときは替える・調整・解除をひとつの目印にまとめる。
      edit = d.image
        ? `<details class="menu" data-menu><summary class="b sm">${Icons.icon("image")}背景の画像</summary><div class="menu-pop" role="group" aria-label="背景の画像"><button class="b quiet sm" type="button" data-mapimg>${Icons.icon("image")}画像を替える</button><hr><button class="b quiet sm" data-clear-map-image>${Icons.icon("remove")}背景を解除</button></div></details>`
        : `<button class="b sm primary" type="button" data-mapimg>${Icons.icon("image")}背景の画像を選ぶ</button>`;
      // 案内は場所をまだ1つも置いていないときだけ、地図を隠さない左下に小さく出す。
      if (!Object.keys(d.positions || {}).length) hint = d.image ? "下の「未配置」から場所を置きます。ピンはドラッグで動かし、押すと詳細を開きます。" : "背景の画像を選ぶか、そのまま下の「未配置」から場所を置けます。";
    }
    const gridSize = Number(d.gridSize) || 50;
    const viewExtra = type === "maps" ? `<details class="menu menu-up" data-keep-menu ${viewState.openAttr('map-view:' + d.id, false)}><summary class="b quiet sm">${Icons.icon("grid")}表示</summary><div class="menu-pop" role="group" aria-label="地図のグリッド" data-map-controls="${esc(d.id)}"><label><input type="checkbox" data-map-grid ${d.grid === true ? "checked" : ""}>画像にグリッドを重ねる</label><label>間隔 <input type="number" data-map-grid-size min="10" max="200" step="1" value="${gridSize}" aria-label="グリッド間隔"> px</label><p class="small muted">重ねている間は、ピンが格子に揃います。</p></div></details>` : "";
    canvasStage(box.querySelector(".vis")!, `${edit ? `<div class="canvas-overlay canvas-edit">${edit}</div>` : ""}${canvasViewControls(key, type === "maps" ? "地図" : "関係図", (type === "maps" ? canvasGuide("map") : "") + viewExtra)}${hint ? `<p class="canvas-hint small${type === "maps" ? " canvas-hint-corner" : ""}">${hint}</p>` : ""}`);
    svg.classList.toggle("pen-mode", type === "graphs" && penMode);
  }
}
function diagramForm(type: string, existing: CanvasDiagram | null = null, adding = ''): void {
  const people = S.entries.filter((e) => e.kind === "人物");
  const organizations = [...new Set(people.flatMap((e) => e.tags?.所属 || []))];
  const tagOptions = [...new Map(people.flatMap(e => Object.entries(e.tags || {}).flatMap(([k, vs]) => vs.map(v => [JSON.stringify([k,v]), `${k}: ${v}`])))).entries()];
  $("viewer").innerHTML = `<div class="vh"><h3 id="vt">${adding ? (adding === 'characters' ? '図にキャラを追加' : '図に組織を追加') : type === "maps" ? "地図の名前" : "関係図の名前・キャラ・組織"}</h3><button class="b quiet icon-btn" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div><form id="diagram-form" data-type="${type}" data-id="${existing?.id || ""}" data-adding="${adding}"><div ${adding ? 'hidden' : ''}><label class="l" for="diagram-name">${type === "maps" ? "国・大陸などの名前" : "関係図の名前"}</label><input id="diagram-name" type="text" value="${esc(existing?.name || "")}" placeholder="${type === "maps" ? "空欄なら名称未設定の地図" : "空欄なら名称未設定の関係図"}"></div>${type === "graphs" ? `<div class="diagram-picker-tools row"><label for="diagram-search">候補を検索</label><input id="diagram-search" type="search" autocomplete="off" placeholder="名前・説明"><details ${adding === 'organizations' ? 'hidden' : ''}><summary>タグで絞り込む</summary><select id="diagram-tag" aria-label="候補のタグ"><option value="">すべて</option>${tagOptions.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('')}</select></details></div><section ${adding === 'organizations' ? 'hidden' : ''}><details><summary>旧「所属」タグからまとめて選択</summary><div class="chips">${organizations.map((o) => `<button type="button" class="chipbtn" data-organization="${esc(o)}">${esc(o)}</button>`).join("")}</div></details><div class="chips"><button type="button" class="chipbtn" data-all-members>候補を全員選択</button><button type="button" class="chipbtn" data-no-members>選択を外す</button></div><div class="member-picker">${people.map((e) => `<label><input type="checkbox" data-member value="${e.id}" ${existing?.members.includes(e.id) ? "checked" : ""}>${characterIcon(e)}<span>${esc(e.name)}<small class="muted">${esc(Object.values(e.tags || {}).flat().join(' ・ '))}</small></span></label>`).join("") || '<p class="small muted">キャラタブでキャラを登録してください。</p>'}</div></section><section ${adding === 'characters' ? 'hidden' : ''}>${typeof organizationDiagramControl === "function" ? organizationDiagramControl(existing || {}) : ""}</section><p class="small muted" id="diagram-picker-empty" hidden>候補がありません。検索・タグの条件を変更してください。</p>` : ""}<div class="modal-actions row"><button class="b quiet" type="button" data-vclose>キャンセル</button><button class="b primary" type="submit">${adding ? '図に追加' : existing ? "OK" : "追加"}</button></div></form>`; if (typeof Icons !== "undefined" && Icons && Icons.decorate) Icons.decorate($("viewer"));
  $("veil").hidden = false;
  (adding ? $('diagram-search') : $("diagram-name")).focus();
}
function filterDiagramCandidates(): void {
  const form = $('diagram-form'); if (!form) return;
  const query = $('diagram-search')?.value.trim() || '';
  const tag = $('diagram-tag')?.value ? JSON.parse($('diagram-tag').value) : null;
  let count = 0;
  (form as HTMLElement).querySelectorAll<HTMLInputElement>('[data-member],[data-diagram-organization]').forEach(input => {
    const e = byId((input as HTMLInputElement).value);
    const row = input.closest('label') as HTMLElement;
    row.hidden = !e || !SearchQuery.allWords([e.name, e.desc, ...Object.values(e.tags || {}).flat()], query) || (input.matches('[data-member]') && tag && !e.tags?.[tag[0]]?.includes(tag[1]));
    if (!row.hidden && !row.closest('section[hidden]')) count++;
  });
  $('diagram-picker-empty').hidden = count > 0;
}
document.addEventListener('input', ev => { if ((ev.target as HTMLElement).id === 'diagram-search') filterDiagramCandidates(); });
document.addEventListener("change", (ev) => {
  const et = ev.target as HTMLInputElement;
  if (et.id === 'diagram-tag') filterDiagramCandidates();
  const type = et.dataset.diagramSelect;
  if (type) { selectedDiagram[type as keyof typeof selectedDiagram] = et.value; penStart = null; renderBook(); }
  if (et.id === "graph-arrange-mode") graphArrangeMode = et.value;
  const mapControls = et.closest && et.closest("[data-map-controls]") as HTMLElement | null;
  if (et.matches("[data-map-grid],[data-map-grid-size]") && mapControls?.dataset?.mapControls) {
    const controls = mapControls, id = controls.dataset.mapControls;
    const sizeInput = controls.querySelector<HTMLInputElement>("[data-map-grid-size]")!;
    const size = Math.round(Math.min(200, Math.max(10, Number(sizeInput.value) || 50))); sizeInput.value = String(size);
    const grid = controls.querySelector<HTMLInputElement>("[data-map-grid]")!.checked;
    writes.write(async () => {
      try { await api.saveDiagram("maps", { id, grid, gridSize: size }); await refresh(); }
      catch (e) { toast((e as Error).message); await refresh(); }
    });
    return;
  }
  if (!et.matches("[data-graph-grid],[data-graph-snap],[data-graph-grid-size]")) return;
  const controls = et.closest("[data-graph-controls]") as HTMLElement, id = controls.dataset.graphControls!;
  const grid = GraphLayout.normalizeGrid({ visible: controls.querySelector<HTMLInputElement>("[data-graph-grid]")!.checked, snap: controls.querySelector<HTMLInputElement>("[data-graph-snap]")!.checked, size: controls.querySelector<HTMLInputElement>("[data-graph-grid-size]")!.value });
  controls.querySelector<HTMLInputElement>("[data-graph-grid-size]")!.value = String(grid.size);
  writes.write(async () => {
    try {
    const graph = S.world.graphs.find((g) => g.id === id);
    if (!graph) return;
    // 設定保存では位置を再整列しない。最新の図を待機後に捕捉する。
    await api.saveDiagram("graphs", { id, grid }); await refresh();
    } catch (e) { toast((e as Error).message); await refresh(); }
  });
});
document.addEventListener("submit", async (ev) => {
  const et = ev.target as HTMLFormElement;
  if (et.id === "graph-arrange-form") {
    ev.preventDefault();
    const form = et, button = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    button.disabled = true;
    try {
      const result = await writes.write(async () => {
        const graph = S.world.graphs.find((g) => g.id === form.dataset.id);
        if (!graph) throw new Error("関係図が見つかりません。図を選び直してください。");
        const positions = GraphLayout.arrange(graph.members, form.dataset.mode || '', graph.grid, graph.positions);
        await api.saveDiagram("graphs", { id: graph.id, positions });
        await refresh();
        return graph.members.length;
      });
      $("veil").hidden = true;
      toast(result ? "人物を整列しました" : "整列する人物がいません");
    } catch (e) { toast((e as Error).message); button.disabled = false; }
  } else if (et.id === "diagram-form") {
    ev.preventDefault();
    const form = et;
    const type = form.dataset.type;
    const checked: Record<string, any> = type === 'graphs' ? { members: [...form.querySelectorAll<HTMLInputElement>('[data-member]:checked')].map(i => i.value), ...organizationDiagramSelection(form) } : {};
    // 名前は後から付けられるように、空欄なら「名称未設定」で作る。
    const name = ($("diagram-name")?.value || "").trim() || (type === "maps" ? "名称未設定の地図" : "名称未設定の関係図");
    try {
      await writes.write(async () => {
        const previous = (S.world[type as string] as CanvasDiagram[]).find((d) => d.id === form.dataset.id);
        const membership = { ...checked };
        if (form.dataset.adding && previous) {
          membership.members = [...new Set([...previous.members, ...membership.members])];
          membership.organizationIds = [...new Set([...(previous.organizationIds || []), ...membership.organizationIds])];
          membership.groupDisplay = previous.groupDisplay;
        }
        const d = await api.saveDiagram(type as string, { ...(previous ? { id: previous.id } : {}), name: form.dataset.adding && previous ? previous.name : name, ...membership });
        selectedDiagram[type as keyof typeof selectedDiagram] = d.id;
        await refresh();
      });
      $("veil").hidden = true;
    } catch (e) { toast((e as Error).message); }
  } else if (et.id === "pen-form") {
    ev.preventDefault();
    const form = et, id = activeDiagram("graphs")!.id;
    const relation = {a: form.dataset.a, b: form.dataset.b, label: $("pen-label").value.trim(), style: $("pen-style").value};
    try {
      // 列の順番が来てから最新の図に足す。直前の移動・別の関係追加を古い配列で消さない。
      await run(() => {
        const graph = S.world.graphs.find(g => g.id === id);
        if (!graph) throw new Error("関係図が見つかりません。図を選び直してください。");
        return api.saveDiagram("graphs", { id, relations: [...graph.relations, relation] });
      });
      $("veil").hidden = true;
    } catch (e) { toast((e as Error).message); }
  }
});
document.addEventListener("click", async (ev) => {
  const button = (ev.target as Element).closest("button") as HTMLButtonElement | null; if (!button) return;
  const d = button.dataset;
  if ("graphArrange" in d) { try { await openGraphArrange(); } catch (e) { toast((e as Error).message); } }
  else if (d.newDiagram) diagramForm(d.newDiagram);
  else if (d.editDiagram) diagramForm(d.editDiagram, activeDiagram(d.editDiagram));
  else if (d.addDiagramMember) diagramForm('graphs', activeDiagram('graphs'), d.addDiagramMember);
  else if (d.deleteDiagram) {
    if (!d.armed) { d.armed = "1"; (button.querySelector(".label") || button).textContent = "この図を削除する"; return; }
    await run(() => api.deleteDiagram(d.deleteDiagram!, activeDiagram(d.deleteDiagram!)!.id));
  } else if ("pen" in d) { penMode = !penMode; penStart = null; renderBook(); }
  else if (d.organization || "allMembers" in d || "noMembers" in d) {
    document.querySelectorAll<HTMLInputElement>("[data-member]").forEach((input) => {
      if (d.organization) { if ((byId(input.value).tags?.所属 || []).includes(d.organization)) input.checked = true; }
      else if ('noMembers' in d || !(input.closest('label') as HTMLElement).hidden) input.checked = "allMembers" in d;
    });
    if (d.organization && !$("diagram-name").value.trim()) $("diagram-name").value = d.organization;
  } else if (d.cameraZoom) {
    const svg = [...document.querySelectorAll<SVGSVGElement>('svg[data-camera]')].find(el => el.dataset.camera === d.cameraKey);
    if (svg) {
      const c = camera(d.cameraKey!), old = c.z;
      const x = c.x + Number(svg.dataset.width) / old / 2, y = c.y + Number(svg.dataset.height) / old / 2;
      c.z = Math.max(.2, Math.min(5, old * (d.cameraZoom === 'in' ? 1.25 : .8)));
      c.x = x - Number(svg.dataset.width) / c.z / 2; c.y = y - Number(svg.dataset.height) / c.z / 2;
      applyCamera(svg as unknown as SVGSVGElement);
    }
  } else if (d.cameraReset) {
    delete cameras[d.cameraReset]; const svg = document.querySelector(`[data-camera="${d.cameraReset}"]`);
    if (svg) {
      const graph = S.world.graphs.find(g => 'graphs:' + g.id === d.cameraReset);
      if (graph) { if(graph.format === 'canvas') Object.assign(camera(d.cameraReset),diagramEditor.fit(graph),{fitted:true}); else if(graph.format === 'free') Object.assign(camera(d.cameraReset),freeGraphCameraFit(graph)); else if (typeof organizationCameraFit === "function") Object.assign(camera(d.cameraReset), organizationCameraFit(graph)); else { const points = Object.values(graph.positions); camera(d.cameraReset).z = Math.min(1, RW / Math.max(RW,...points.map(p=>p[0]+70)), RH / Math.max(RH,...points.map(p=>p[1]+70))); } }
      applyCamera(svg as unknown as SVGSVGElement);
    }
  }
  else if ("boardReset" in d) { cameras.board = { x: 0, y: 0, z: 1 }; applyBoardCamera(); }
  else if ("clearMapImage" in d) {
    const id = activeDiagram("maps")!.id;
    await run(() => api.saveDiagram("maps", { id, image: null }));
  }
});

// ペン: pointer capture中の相手判定は座標から行う。
let penStart: PenStart | null = null;
function openPenRelation(a: string, b: string): void {
  $("viewer").innerHTML = `<div class="vh"><h3 id="vt">${esc(byId(a).name)} → ${esc(byId(b).name)}</h3><button class="b quiet icon-btn" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div><form id="pen-form" data-a="${a}" data-b="${b}"><label for="pen-label">関係の名前</label><input id="pen-label" type="text" placeholder="例: 幼なじみ" required><label for="pen-style">線の種類</label><select id="pen-style">${Object.entries(STYLE).map(([key, label]) => `<option value="${key}" ${key === "friend" ? "selected" : ""}>${label}</option>`).join("")}</select><div class="modal-actions row"><button class="b quiet" type="button" data-vclose>キャンセル</button><button class="b primary" type="submit">関係を追加</button></div></form>`; if (typeof Icons !== "undefined" && Icons && Icons.decorate) Icons.decorate($("viewer"));
  $("veil").hidden = false; $("pen-label").focus();
}
document.addEventListener("pointerdown", (ev) => {
  const g = (ev.target as Element).closest('[data-node][data-which="rel"]') as unknown as HTMLElement | null;
  if (!g || !penMode || ev.button !== 0) return;
  const svg = (g as unknown as { ownerSVGElement: SVGSVGElement }).ownerSVGElement, point = svgPoint(svg, ev);
  svg.insertAdjacentHTML("beforeend", `<line id="pen-preview" x1="${point.x}" y1="${point.y}" x2="${point.x}" y2="${point.y}"/>`);
  penStart = { id: g.dataset.node!, svg }; g.setPointerCapture(ev.pointerId); ev.preventDefault();
});
document.addEventListener("pointermove", (ev) => {
  if (!penStart) return;
  const p = svgPoint(penStart.svg, ev), line = $("pen-preview"); if (!line) return;
  line.setAttribute("x2", String(p.x)); line.setAttribute("y2", String(p.y));
});
document.addEventListener("pointerup", (ev) => {
  if (!penStart) return;
  const from = penStart.id;
  const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-node][data-which="rel"]') as unknown as HTMLElement | null;
  penStart = null; $("pen-preview")?.remove();
  if (target && target.dataset.node !== from) openPenRelation(from, target.dataset.node!);
});
document.addEventListener("pointercancel", () => { penStart = null; $("pen-preview")?.remove(); });
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") { penStart = null; $("pen-preview")?.remove(); }
  const node = (ev.target as Element).closest('[data-node][data-which="rel"]') as unknown as HTMLElement | null;
  if (penMode && node && ev.key.toLowerCase() === "p") {
    if (penStart?.id && penStart.id !== node.dataset.node) { const from = penStart.id; penStart = null; openPenRelation(from, node.dataset.node!); }
    else penStart = { id: node.dataset.node!, svg: (node as unknown as { ownerSVGElement: SVGSVGElement }).ownerSVGElement };
  }
});

// 共通カメラ。図はviewBox、ボードはtransformで同じ操作感にする。
const cameras: Record<string, { x: number; y: number; z: number; fitted?: boolean }> = {};
function camera(key: string): { x: number; y: number; z: number; fitted?: boolean } { return cameras[key] ||= { x: 0, y: 0, z: 1 }; }
function applyCamera(svg: SVGSVGElement): void {
  const c = camera(svg.dataset.camera || ''), w = +(svg.dataset.width || 0), h = +(svg.dataset.height || 0);
  svg.setAttribute("viewBox", `${c.x} ${c.y} ${w / c.z} ${h / c.z}`);
  const background = svg.querySelector("[data-graph-grid-background]");
  if (background) {
    // patternは図の原点に固定し、背景rectだけviewBoxへ追随させる。
    background.setAttribute("x", String(c.x)); background.setAttribute("y", String(c.y));
    background.setAttribute("width", String(w / c.z)); background.setAttribute("height", String(h / c.z));
  }
}
function applyBoardCamera() {
  const c = camera("board"); $("board").style.transform = `translate(${c.x}px,${c.y}px) scale(${c.z})`;
}
function boardPoint(ev: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = $("board").getBoundingClientRect(), c = camera("board");
  return { x: (ev.clientX - r.left) / c.z, y: (ev.clientY - r.top) / c.z };
}
const boardwrap = document.querySelector<HTMLElement>(".boardwrap")!;
boardwrap.insertAdjacentHTML("beforebegin", `<div class="row"><button class="b quiet sm" data-board-reset>最初の表示に戻す</button><span class="small muted">ホイールで拡大縮小 ・ 空白をドラッグで移動</span></div>`);
boardwrap.tabIndex=0;
document.addEventListener('keydown',(ev)=>{
  const et = ev.target as Element;
  const svg=et.matches('svg[data-camera]:not([data-dg-canvas])')?et as SVGSVGElement:null;
  const board=et===boardwrap;
  if(!svg&&!board) return;
  const c=camera(svg?svg.dataset.camera || '':'board');
  if(ev.key==='+'||ev.key==='=') c.z=Math.min(5,c.z*1.2);
  else if(ev.key==='-') c.z=Math.max(.2,c.z/1.2);
  else if(ev.key==='ArrowLeft') c.x+=svg?-40:40;
  else if(ev.key==='ArrowRight') c.x+=svg?40:-40;
  else if(ev.key==='ArrowUp') c.y+=svg?-40:40;
  else if(ev.key==='ArrowDown') c.y+=svg?40:-40;
  else return;
  ev.preventDefault();svg?applyCamera(svg):applyBoardCamera();
});
document.addEventListener("wheel", (ev) => {
  const target = ev.target as Element;
  const svg = target.closest("svg[data-camera]") as SVGSVGElement | null, board = target.closest(".boardwrap");
  if (!svg && !board || target.closest("textarea,input,select")) return;
  ev.preventDefault();
  const c = camera(svg ? svg.dataset.camera || '' : "board"), old = c.z;
  c.z = Math.max(.2, Math.min(5, old * Math.exp(-ev.deltaY * .0015)));
  if (svg) {
    const p = svgPoint(svg, ev), ratio = old / c.z;
    c.x = p.x - (p.x - c.x) * ratio; c.y = p.y - (p.y - c.y) * ratio; applyCamera(svg);
  } else {
    const r = boardwrap.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    c.x = x - (x - c.x) * c.z / old; c.y = y - (y - c.y) * c.z / old; applyBoardCamera();
  }
}, { passive: false });
let pan: PanState | null = null, mapBand: MapBandState | null = null, canvasSpace = false;
document.addEventListener("keydown", (ev) => { if (ev.key === " " && (ev.target as Element).closest?.('svg[data-camera^="maps:"]')) { canvasSpace = true; ev.preventDefault(); } });
document.addEventListener("keyup", (ev) => { if (ev.key === " ") canvasSpace = false; });
document.addEventListener("pointerdown", (ev) => {
  if (ev.button !== 0 && ev.button !== 1) return;
  const target = ev.target as Element;
  if (target.closest("[data-node],[data-free-node],[data-free-edge],.bi,button,input,textarea,select,[data-lk],svg[data-dg-canvas]")) return;
  const svg = target.closest("svg[data-camera]") as SVGSVGElement | null, board = target.closest(".boardwrap");
  if (!svg && !board) return;
  if (svg?.dataset.camera?.startsWith("maps:") && ev.button === 0 && !canvasSpace) {
    const p = svgPoint(svg, ev); mapBand = { svg, x0: p.x, y0: p.y, moved: false, add: ev.shiftKey || ev.ctrlKey, pointer: ev.pointerId };
    try { svg.setPointerCapture(ev.pointerId); } catch (_) { /* 同上 */ } ev.preventDefault(); return;
  }
  const c = camera(svg ? svg.dataset.camera || '' : "board"), r = svg?.getBoundingClientRect();
  pan = { svg, el: svg || boardwrap, c, x: ev.clientX, y: ev.clientY, ox: c.x, oy: c.y, factor: svg ? Math.max(+(svg.dataset.width || 0) / r!.width, +(svg.dataset.height || 0) / r!.height) / c.z : 1 };
  pan.el.setPointerCapture(ev.pointerId); ev.preventDefault();
});
document.addEventListener("pointermove", (ev) => {
  if (mapBand && ev.pointerId === mapBand.pointer) {
    const p = svgPoint(mapBand.svg, ev); mapBand.moved = mapBand.moved || Math.hypot(p.x - mapBand.x0, p.y - mapBand.y0) > 3;
    let r = mapBand.svg.querySelector(".map-band"); if (!r) { mapBand.svg.insertAdjacentHTML("beforeend", '<rect class="map-band"/>'); r = mapBand.svg.querySelector(".map-band"); }
    if (!r) return;
    r.setAttribute("x", String(Math.min(p.x, mapBand.x0))); r.setAttribute("y", String(Math.min(p.y, mapBand.y0))); r.setAttribute("width", String(Math.abs(p.x - mapBand.x0))); r.setAttribute("height", String(Math.abs(p.y - mapBand.y0)));
    return;
  }
  if (!pan) return;
  const direction = pan.svg ? -1 : 1;
  pan.c.x = pan.ox + (ev.clientX - pan.x) * pan.factor * direction;
  pan.c.y = pan.oy + (ev.clientY - pan.y) * pan.factor * direction;
  pan.svg ? applyCamera(pan.svg) : applyBoardCamera();
});
document.addEventListener("pointerup", (ev) => {
  pan = null;
  if (!mapBand || ev.pointerId !== mapBand.pointer) return;
  const b = mapBand; mapBand = null; b.svg.querySelector(".map-band")?.remove();
  if (!b.moved) { if (!b.add) mapSelection.clear(); markMapSelection(b.svg); return; }
  const p = svgPoint(b.svg, ev), x0 = Math.min(p.x, b.x0), x1 = Math.max(p.x, b.x0), y0 = Math.min(p.y, b.y0), y1 = Math.max(p.y, b.y0);
  if (!b.add) mapSelection.clear();
  b.svg.querySelectorAll('[data-node][data-which="geo"]').forEach((g: Element) => { const t = g.getAttribute("transform")?.match(/translate\(([-\d.]+),([-\d.]+)\)/); if (t && +t[1] >= x0 && +t[1] <= x1 && +t[2] >= y0 && +t[2] <= y1) mapSelection.add((g as unknown as HTMLElement).dataset.node!); });
  markMapSelection(b.svg);
});
document.addEventListener("pointercancel", () => { pan = null; if (mapBand) { mapBand.svg.querySelector(".map-band")?.remove(); mapBand = null; } });

// 全画像をクリックして確認・調整。編集フォームでは確定前の値だけ更新する。
let imageEdit: ImageEditState | null = null;
// 保存した調整（元画像と見せ方）の形を確かめる。壊れていれば元画像の全体表示から始める。
function validAdjust(adjust: any): boolean {
  return !!adjust && typeof adjust.source === 'string' && [adjust.w, adjust.h, adjust.base, adjust.scale, adjust.x, adjust.y].every(v => Number.isFinite(Number(v)));
}
// 仕上がり枠の選択肢: 印刷サイズ（縦・横）→画面・SNS→そのほかの順（ImageAdjustment.FRAME_GROUPS）。
const frameOptions = () => ImageAdjustment.FRAME_GROUPS.map(group => `<optgroup label="${group.label}">${group.frames.map(frame => `<option value="${frame.value}">${frame.label}</option>`).join('')}</optgroup>`).join('') + '<optgroup label="そのほか"><option value="original">現在の画像と同じ</option></optgroup>';
async function editImage(rel: string, accept: (image: string, adjust: Record<string, unknown>) => Promise<void> | void, ratio: number | null = null, restore: any = null): Promise<void> {
  try {
    const saved = validAdjust(restore) ? restore : null;
    const source = saved ? saved.source : rel;
    const image = new Image(); image.src = await api.readImage(source); await image.decode();
    const icon = ratio === 1;
    imageEdit = { image, accept, source, x: 0, y: 0, scale: 1, base: 1, status: 'editing', selectTrim: false };
    $("viewer").innerHTML = `<div class="vh"><h3 id="vt">${icon ? 'アイコンの調整' : '画像の調整'}</h3><button type="button" class="b quiet icon-btn" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div>
if (typeof Icons !== "undefined" && Icons && Icons.decorate) Icons.decorate($("viewer"));
      <div class="image-controls"><div class="image-tools"><div class="image-tool-group"><label for="image-ratio">仕上がり枠</label><select id="image-ratio" ${icon ? 'disabled' : ''}>${frameOptions()}</select></div>${icon ? '<span class="small muted">名前横・関係図で使う正方形</span>' : '<button type="button" class="b quiet sm" data-image-trim aria-pressed="false">自由に切り抜く</button>'}</div>
      <div class="image-tools"><span>位置・大きさ</span><div class="image-tool-group"><button type="button" class="b sm" data-image-fit>全体を収める</button><button type="button" class="b sm" data-image-fill>余白なく収める</button></div><div class="image-tool-group"><button type="button" class="b sm" data-image-zoom="out" aria-label="画像を縮小">−</button><label class="sr" for="image-scale">画像の倍率</label><input id="image-scale" type="range" min="5" max="2000" step="1" value="100"><output id="image-scale-value" for="image-scale">100%</output><button type="button" class="b sm" data-image-zoom="in" aria-label="画像を拡大">＋</button></div><div class="image-tool-group" role="group" aria-label="画像の位置"><button type="button" class="b sm" data-image-move="left" aria-label="画像を左へ">←</button><button type="button" class="b sm" data-image-move="up" aria-label="画像を上へ">↑</button><button type="button" class="b sm" data-image-move="down" aria-label="画像を下へ">↓</button><button type="button" class="b sm" data-image-move="right" aria-label="画像を右へ">→</button></div></div>
      </div><div class="image-stage"><span class="image-frame-label">仕上がり範囲</span><div class="image-frame"><canvas id="image-canvas" tabindex="0" aria-label="仕上がり画像。ドラッグか矢印キーで移動、Ctrl＋ホイールか＋−キーで拡大縮小" aria-describedby="image-help"></canvas></div></div>
      <p class="small muted" id="image-help">枠の中が保存されます。ドラッグで位置調整・Ctrl＋ホイールで拡大縮小。市松模様は透明な余白です。</p>
      <form id="image-editor-form" class="modal-actions row"><span class="image-result" id="image-result" role="status" aria-live="polite"></span><button class="b quiet" type="button" data-image-reset>調整をリセット</button><button class="b primary" type="submit" id="image-apply">OK</button></form>`;
    $('viewer').classList.add('image-editor');
    if (saved) {
      Object.assign($('image-canvas'), { width: Math.round(saved.w), height: Math.round(saved.h) });
      Object.assign(imageEdit, { base: Number(saved.base), scale: Number(saved.scale), x: Number(saved.x), y: Number(saved.y) });
      const preset = ImageAdjustment.presetFor(saved.w / saved.h);
      if (preset) $('image-ratio').value = preset.value;
      else { const custom = document.createElement('option'); custom.dataset.customRatio = ''; custom.value = 'custom'; custom.textContent = '保存した切り抜き'; $('image-ratio').append(custom); $('image-ratio').value = 'custom'; }
      drawImageEditor();
    } else {
      $('image-ratio').value = ratio === null ? 'original' : String(ratio);
      const size = ImageAdjustment.frameSize(ratio ?? image.naturalWidth / image.naturalHeight);
      Object.assign($('image-canvas'), size);
      fitImage(ratio === 3);
    }
    $('veil').hidden = false;
    imageFrameResize.disconnect(); imageFrameResize.observe($('image-canvas').closest('.image-stage'));
  } catch (e) { imageError(e); }
}
function fitImage(fill = false): void {
  const e = imageEdit!;
  const canvas = $("image-canvas");
  e.trim = null; e.selectTrim = false;
  e.base = Math.min(canvas.width / e.image.naturalWidth, canvas.height / e.image.naturalHeight);
  e.scale = fill ? Math.max(canvas.width / e.image.naturalWidth, canvas.height / e.image.naturalHeight) / e.base : 1;
  e.x = canvas.width / 2; e.y = canvas.height / 2; drawImageEditor();
}
function resizeImageFrame(): void {
  const canvas = $('image-canvas'), stage = canvas?.closest('.image-stage'), frame = canvas?.parentElement;
  if (!stage || !frame) return;
  const css = getComputedStyle(stage);
  const width = stage.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
  const height = stage.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
  const scale = Math.max(.001, Math.min(width / canvas.width, height / canvas.height));
  frame.style.width = canvas.width * scale + 'px'; frame.style.height = canvas.height * scale + 'px';
}
const imageFrameResize = new ResizeObserver(() => { if (imageEdit) resizeImageFrame(); });
window.addEventListener('beforeunload', () => imageFrameResize.disconnect(), {once:true});
function drawImageEditor(): void {
  if (!imageEdit || !$("image-canvas")) return;
  const e = imageEdit, canvas = $("image-canvas"), ctx = canvas.getContext("2d");
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const w = e.image.naturalWidth * e.base * e.scale, h = e.image.naturalHeight * e.base * e.scale;
  ctx.drawImage(e.image,e.x-w/2,e.y-h/2,w,h);
  if(e.trim){const r=e.trim;ctx.fillStyle='rgba(8,12,18,.65)';ctx.fillRect(0,0,canvas.width,r.y);ctx.fillRect(0,r.y+r.h,canvas.width,canvas.height-r.y-r.h);ctx.fillRect(0,r.y,r.x,r.h);ctx.fillRect(r.x+r.w,r.y,canvas.width-r.x-r.w,r.h);ctx.strokeStyle='#6cc4b4';ctx.lineWidth=2;ctx.strokeRect(r.x,r.y,r.w,r.h);}
  canvas.classList.toggle('selecting', e.selectTrim);
  document.querySelector('[data-image-trim]')?.setAttribute('aria-pressed', String(e.selectTrim));
  $('image-scale').value = String(Math.round(e.scale * 100));
  $('image-scale-value').value = Math.round(e.scale * 100) + '%';
  $('image-apply').disabled = e.status === 'saving' || e.selectTrim || !!e.trim && (e.trim.w < 2 || e.trim.h < 2);
  $('image-help').textContent = e.selectTrim ? '画像上でドラッグして範囲を指定してください。もう一度「自由に切り抜く」を押すと解除します。' : '枠の中が保存されます。ドラッグで位置調整・Ctrl＋ホイールで拡大縮小。市松模様は透明な余白です。';
  try { const size = ImageAdjustment.output(e, canvas); $('image-result').textContent = `${size.width} × ${size.height} px · 元画像は保持`; }
  catch (_) { $('image-result').textContent = '切り抜く範囲を指定してください'; }
  resizeImageFrame();
}
let imageDrag: { trim?: boolean; x: number; y: number; ox: number; oy: number; pointerId: number } | null = null;
document.addEventListener("pointerdown", (ev) => {
  const target = ev.target as HTMLCanvasElement;
  if (target.id !== "image-canvas" || ev.button !== 0 || !imageEdit || imageEdit.status === 'saving') return;
  ev.preventDefault(); target.focus();
  if(imageEdit.selectTrim){const r=target.getBoundingClientRect();const x=Math.max(0,Math.min(target.width,(ev.clientX-r.left)*target.width/r.width)),y=Math.max(0,Math.min(target.height,(ev.clientY-r.top)*target.height/r.height));imageDrag={trim:true,x,y,ox:0,oy:0,pointerId:ev.pointerId};imageEdit.trim={x,y,w:1,h:1};target.setPointerCapture(ev.pointerId);return;}
  imageDrag = { x: ev.clientX, y: ev.clientY, ox: imageEdit.x, oy: imageEdit.y, pointerId: ev.pointerId }; target.setPointerCapture(ev.pointerId);
});
document.addEventListener("pointermove", (ev) => {
  if (!imageDrag || !imageEdit || ev.pointerId !== imageDrag.pointerId || !$("image-canvas")) return;
  const c = $("image-canvas"), r = c.getBoundingClientRect();
  if(imageDrag.trim){const x=Math.max(0,Math.min(c.width,(ev.clientX-r.left)*c.width/r.width)),y=Math.max(0,Math.min(c.height,(ev.clientY-r.top)*c.height/r.height));imageEdit.trim={x:Math.min(x,imageDrag.x),y:Math.min(y,imageDrag.y),w:Math.abs(x-imageDrag.x),h:Math.abs(y-imageDrag.y)};drawImageEditor();return;}
  imageEdit.x = imageDrag.ox + (ev.clientX-imageDrag.x)*c.width/r.width;
  imageEdit.y = imageDrag.oy + (ev.clientY-imageDrag.y)*c.height/r.height; drawImageEditor();
});
document.addEventListener("pointerup", ev => {
  if (!imageDrag || ev.pointerId !== imageDrag.pointerId || !imageEdit) return;
  if (imageDrag.trim) {
    const r = imageEdit.trim;
    if (!r) { imageDrag = null; drawImageEditor(); return; }
    const canvas = $('image-canvas');
    if (r.w >= 2 && r.h >= 2) {
      // 選んだ範囲を新しい仕上がり枠にする。以降のドラッグは常に画像の移動。
      imageEdit.x -= r.x; imageEdit.y -= r.y;
      canvas.width = Math.round(r.w); canvas.height = Math.round(r.h);
      const oldSize = imageEdit.base * imageEdit.scale;
      imageEdit.base = Math.min(canvas.width / imageEdit.image.naturalWidth, canvas.height / imageEdit.image.naturalHeight);
      imageEdit.scale = oldSize / imageEdit.base;
      imageEdit.trim = null; imageEdit.selectTrim = false;
      let custom = $('image-ratio').querySelector('[data-custom-ratio]');
      if (!custom) { custom = document.createElement('option'); custom.dataset.customRatio = ''; custom.value = 'custom'; $('image-ratio').append(custom); }
      custom.textContent = '自由な比率'; $('image-ratio').value = 'custom';
    } else imageEdit.trim = null;
  }
  imageDrag = null; drawImageEditor();
});
document.addEventListener("pointercancel", ev => {
  if (!imageDrag || ev.pointerId !== imageDrag.pointerId || !imageEdit) return;
  if (imageDrag.trim) imageEdit.trim = null;
  else { imageEdit.x = imageDrag.ox; imageEdit.y = imageDrag.oy; }
  imageDrag = null; drawImageEditor();
});
document.addEventListener("wheel", (ev) => {
  if ((ev.target as Element).id !== "image-canvas" || !imageEdit || imageEdit.status === 'saving') return;
  if (!ev.ctrlKey) return;
  ev.preventDefault(); imageEdit.scale = Math.max(.05, Math.min(20, imageEdit.scale * Math.exp(-ev.deltaY*.0015))); drawImageEditor();
}, { passive: false });
document.addEventListener("change", (ev) => {
  const target = ev.target as HTMLInputElement;
  if (target.id !== "image-ratio" || !imageEdit || imageEdit.status === 'saving' || target.value === 'custom') return;
  const ratio = target.value === "original" ? imageEdit.image.naturalWidth / imageEdit.image.naturalHeight : +target.value;
  const c = $('image-canvas'), next = ImageAdjustment.frameSize(ratio);
  Object.assign(imageEdit, ImageAdjustment.reframe(imageEdit, c, next));
  Object.assign(c, next); imageEdit.trim = null; imageEdit.selectTrim = false; imageDrag = null; drawImageEditor();
});
document.addEventListener('input', ev => {
  const target = ev.target as HTMLInputElement;
  if (target.id !== 'image-scale' || !imageEdit || imageEdit.status === 'saving') return;
  imageEdit.scale = Math.max(.05, Math.min(20, +target.value / 100)); drawImageEditor();
});
document.addEventListener('keydown', ev => {
  if (!imageEdit) return;
  if (imageEdit.status === 'saving' && ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
  if ((ev.target as Element).id !== 'image-canvas' || imageEdit.status === 'saving') return;
  const moves: Record<string, number[]> = {ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1]};
  if (moves[ev.key]) { const [x,y] = moves[ev.key]!, step = ev.shiftKey ? 1 : 10; imageEdit.x += x! * step; imageEdit.y += y! * step; }
  else if (ev.key === '+' || ev.key === '=') imageEdit.scale = Math.min(20, imageEdit.scale * 1.2);
  else if (ev.key === '-') imageEdit.scale = Math.max(.05, imageEdit.scale / 1.2);
  else return;
  ev.preventDefault(); drawImageEditor();
}, true);
document.addEventListener("click", async (ev) => {
  const b = (ev.target as Element).closest("button") as HTMLButtonElement | null, d = b?.dataset || {};
  if (!imageEdit) return;
  if (imageEdit.status === 'saving' && b?.closest('#viewer')) return;
  if (d.imageZoom) { imageEdit.scale = Math.max(.05,Math.min(20,imageEdit.scale*(d.imageZoom === "in" ? 1.2 : 1/1.2))); drawImageEditor(); }
  else if ("imageFit" in d) fitImage();
  else if ("imageFill" in d) fitImage(true);
  else if ("imageTrim" in d) {imageEdit.trim=null;imageEdit.selectTrim=!imageEdit.selectTrim;imageDrag=null;drawImageEditor();}
  else if (d.imageMove) { const moves: Record<string, number[]> = {left:[-10,0],right:[10,0],up:[0,-10],down:[0,10]}, [x,y] = moves[d.imageMove]!; imageEdit.x += x!; imageEdit.y += y!; drawImageEditor(); }
  else if ('imageReset' in d) { $('image-ratio').value = $('image-ratio').disabled ? '1' : 'original'; Object.assign($('image-canvas'), ImageAdjustment.frameSize($('image-ratio').disabled ? 1 : imageEdit.image.naturalWidth / imageEdit.image.naturalHeight)); imageDrag = null; fitImage(); }
  else if ("vclose" in d) { imageEdit = null; imageDrag = null; $('viewer').classList.remove('image-editor'); }
});
// 画像の調整ボタンは廃止した（見え方は編集欄の「表示を調整」で決める）。
document.addEventListener('click',(ev)=>{
  const b=(ev.target as Element).closest('button') as HTMLButtonElement | null; if(!b) return;
  if('editorExpand' in b.dataset){
    const drawer=$('drawer'), wide=!drawer.classList.contains('editor-expanded');
    drawer.style.width=''; drawer.classList.remove('editor-narrow');
    drawer.classList.toggle('editor-expanded', wide);
    drawer.querySelector('[data-editor-narrow]')?.setAttribute('aria-pressed','false');
    b.setAttribute('aria-pressed', String(wide));
    saveDrawerWidth(wide?'full':'normal');
    return;
  }
  if('editorNarrow' in b.dataset){
    const drawer=$('drawer'), narrow=!drawer.classList.contains('editor-narrow');
    drawer.style.width=''; drawer.classList.remove('editor-expanded');
    drawer.classList.toggle('editor-narrow', narrow);
    drawer.querySelector('[data-editor-expand]')?.setAttribute('aria-pressed','false');
    b.setAttribute('aria-pressed', String(narrow));
    saveDrawerWidth(narrow?'narrow':'normal');
    return;
  }
  if('editPageTab' in b.dataset){ if (typeof selectEditPage === 'function') selectEditPage(b.dataset.editPageTab || ''); return; }
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && imageEdit) { imageEdit = null; imageDrag = null; $('viewer').classList.remove('image-editor'); }
});
document.addEventListener("submit", async (ev) => {
  if ((ev.target as Element).id !== "image-editor-form") return;
  ev.preventDefault(); if (!imageEdit || $('image-apply').disabled) return;
  const e = imageEdit, c = $("image-canvas"), out = document.createElement("canvas");
  let result; try { result = ImageAdjustment.output(e, c); } catch(error) { return toast((error as Error).message); }
  Object.assign(out, {width:result.width, height:result.height});
  // 元画像から描く。透明の市松模様や操作ガイドは出力しない。
  out.getContext('2d')!.drawImage(e.image, ...result.draw);
  e.status = 'saving'; imageDrag = null;
  const controls = [...$('viewer').querySelectorAll('button,input,select')].map(el => [el, el.disabled]);
  controls.forEach(([el]) => { el.disabled = true; });
  $('image-editor-form').setAttribute('aria-busy', 'true'); $('image-apply').textContent = '処理中…';
  try {
    const blob = await new Promise((r) => out.toBlob(r,"image/png"));
    if (!blob) throw Error('画像を生成できませんでした');
    const image = await api.importEditedImage(new Uint8Array(await (blob as Blob).arrayBuffer()));
    await e.accept(image, { source: e.source, w: Math.round(c.width), h: Math.round(c.height), base: e.base, scale: e.scale, x: e.x, y: e.y });
    $("veil").hidden = true; imageEdit = null; $('viewer').classList.remove('image-editor');
  } catch (error) {
    UIAccess.reportError('画像の調整を反映できませんでした: ' + String((error as Error).message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') + '。調整内容を保持しています。もう一度「OK」を押してください。'); e.status = 'editing';
    controls.forEach(([el, disabled]) => { el.disabled = disabled; });
    $('image-editor-form').removeAttribute('aria-busy'); $('image-apply').textContent = 'OK';
  }
});
// 重ねたメニュー: 中の操作を押す・外を押す・Escapeで閉じる。表示の設定のように続けて触るものは data-keep-menu の付いた要素の中に置く。
document.addEventListener("pointerdown", (ev) => {
  for (const menu of document.querySelectorAll<HTMLDetailsElement>("details.menu[open]")) if (!menu.contains(ev.target as Node)) menu.open = false;
});
document.addEventListener("click", (ev) => {
  const button = (ev.target as Element).closest(".menu-pop button");
  if (button && !button.closest("[data-keep-menu]")) (button.closest("details.menu") as HTMLDetailsElement).open = false;
});
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  const menu = (ev.target as Element | null)?.closest?.("details.menu[open]") as HTMLDetailsElement | null; if (!menu) return;
  ev.stopPropagation(); menu.open = false; menu.querySelector<HTMLElement>("summary")!.focus();
}, true);

