'use strict';
export type {};
import type { Diagram, Entry, Organization, Story, World } from "../types/models.ts";
// 公開データの境界。保存モデルを丸ごとHTMLへ渡さず、選択した内容のみを明示列挙する。
const fs: typeof import('node:fs/promises') = require('node:fs/promises');
const path: typeof import('node:path') = require('node:path');
const crypto: typeof import('node:crypto') = require('node:crypto');
const Stats = require('../renderer/character-stats.ts') as {
  blockList(input: unknown): unknown[];
  validateBlocks(input: unknown): unknown;
};
const ImageSet = require('../renderer/image-set.ts') as { list(entry: unknown): { image: string; caption?: string }[] };
const ImageCrop = require('../renderer/image-crop.ts') as { normalizeCrops(input: unknown, kind: string): unknown; style(crop: unknown): string; get(entry: unknown, surface: string): unknown };
const StatusModel = require('../renderer/status-model.ts') as {
  resolve(entry: unknown, world: unknown, opts?: { surface?: string }): unknown;
  highlights(entry: unknown, world: unknown): { name: string; mode: string; text: string; place: string }[];
};
const Units = require('../renderer/character-units.ts') as { normalize(tags: unknown, input: unknown): unknown };
const Timeline = require('../renderer/timeline-model.ts') as {
  yearNumber(entry: unknown): number | null;
  yearKey(entry: unknown): string;
  settings(input: unknown): { yearPosition: string; order: string[]; sortMode: string };
};
const FreeGraph = require('../renderer/free-graph.ts') as { normalize(input: unknown): Record<string, unknown> };
const GraphLayout = require('../renderer/graph-layout.ts') as { positions(members: string[], positions: Record<string, [number, number]> | undefined, entries: Entry[]): Record<string, [number, number]> };
const { normalizeOrganizations } = require('./organizations.ts') as { normalizeOrganizations(input: unknown): Organization[] };
const { renderSite, TEMPLATES } = require('./site-view.ts') as { renderSite(model: unknown): string; TEMPLATES: string[] };
const { freeDiagram, canvasDiagram, legacyDiagram, mapDiagram } = require('./site-diagrams.ts') as {
  freeDiagram(graph: unknown): string;
  canvasDiagram(graph: unknown, refs: Record<string, unknown>, templates: unknown): string;
  legacyDiagram(graph: Diagram, entries: Entry[], organizations: Organization[]): string;
  mapDiagram(map: Diagram, entries: Entry[]): string;
};
const DiagramModel = require('../renderer/diagram-model.ts') as {
  normalizeTemplates(input: unknown): unknown;
  normalize(input: unknown): { items: { kind?: string; ref?: string }[] };
};
const ExportImage = require('./export-image.ts') as { isWebP(bytes: Uint8Array | Buffer): boolean; toShareJPEG(nativeImage: unknown, bytes: Uint8Array | Buffer): Buffer; toSheetPNG(nativeImage: unknown, bytes: Uint8Array | Buffer): Buffer };
// 40MB/64MBの固定上限は撤廃し、書き出し前の警告と、事故防止のための高い安全上限だけ残す。
const LIMITS = Object.freeze({items:500, diagrams:30, images:512*1024*1024, html:512*1024*1024, warn:100*1024*1024});
type Rec = Record<string, unknown>;
const fail = (message: string): never => {throw Error('閲覧用ページ: '+message);};
const own = (value: unknown, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key);
function object(value: unknown): Rec {if(!value || typeof value !== 'object' || Array.isArray(value)) fail('入力の形式が不正です');return value as Rec;}
function text(value: unknown, max=100000): string {if(typeof value!=='string' || value.length>max) fail('文字が不正、または長すぎます');return String(value);}
function id(value: unknown): string {if(typeof value!=='string'||!/^[a-z][a-z0-9-]{0,79}$/.test(value)||['constructor','prototype','__proto__'].includes(value)) fail('IDが不正です');return value as string;}
function array<T = unknown>(value: unknown, max=500): T[] {if(!Array.isArray(value)||value.length>max) fail('件数の上限を超えています');return value as T[];}
function ids(value: unknown, max: number=LIMITS.items): Set<string> {const values=array(value,max).map(id);if(new Set(values).size!==values.length) fail('IDが重複しています');return new Set(values);}
function selected<T extends { id: string }>(source: T[], values: Set<string>): T[] {
  const found = source.filter(e => values.has(e.id));
  if(found.length!==values.size) fail('選択した項目が見つかりません。一度閉じて選び直してください');
  return found;
}
function position(value: unknown): [number, number] {if(!Array.isArray(value)||value.length!==2||value.some((n: unknown)=>typeof n !== 'number'||!Number.isFinite(n)||Math.abs(n)>1000000))fail('図の位置が不正です');return [...(value as number[])] as [number, number];}
function positions(value: unknown, allowed: Set<string>): Record<string, [number, number]> {const src = (value || {}) as Rec; return Object.fromEntries([...allowed].filter(key=>own(src,key)).map(key=>[key,position(src[key])]));}
function strings(value: unknown): string[] {return array(value,200).map(v=>text(v,1000));}
type ExportedEntry = {
  id: string; kind: string; name: string; desc: string; tags: Record<string, string[]>; fields: unknown[];
  reading?: string; hue?: number; sections?: unknown[]; organizationIds?: string[]; tagUnits?: unknown; tagPositions?: Record<string, string>;
  stats?: unknown; year?: { n: number | null; label: string }; refs?: string[]; image?: string; icon?: string; crops?: unknown;
  images?: { image: string; caption?: string }[]; readingPlace?: string; cardStats?: unknown; cardStatsView?: string; highlights?: unknown[];
  [key: string]: unknown;
};
function entry(input: unknown, entryIds: Set<string>, organizationIds: Set<string>): ExportedEntry {
  const e=object(input), out: ExportedEntry = {id:id(e.id),kind:text(e.kind),name:text(e.name,1000),desc:text(e.desc??''),tags:{},fields:[]};
  if(!['人物','用語','場所','出来事'].includes(e.kind as string))fail('項目の種類が不正です');
  out.tags=Object.fromEntries(Object.entries(object(e.tags||{})).map(([key,values])=>[text(key,1000),strings(values)]));
  if(Object.keys(out.tags).length>200)fail('タグの分類が多すぎます');
  out.fields=array<Rec>(e.fields||[],200).map(f=>({key:text(f.key,1000),value:f.open?null:text(f.value??''),open:!!f.open,...(Number.isSafeInteger(f.no)&&(f.no as number)>0?{no:f.no}:{})}));
  if(e.kind==='人物') {
    out.reading=text(e.reading||'',1000); out.hue=Number.isFinite(e.hue)?e.hue as number:0;
    out.sections=array<Rec>(e.sections||[],200).map(s=>({title:text(s.title,1000),text:text(s.text??'')}));
    out.organizationIds=(Array.isArray(e.organizationIds)?e.organizationIds as string[]:[]).filter(key=>organizationIds.has(key));
    out.tagUnits=Units.normalize(out.tags,e.tagUnits);
    const positions = (e.tagPositions || {}) as Record<string, unknown>;
    out.tagPositions=Object.fromEntries(Object.keys(out.tags).map(key=>[key,['above','below','bottom','hidden'].includes(positions[key] as string)?String(positions[key]):'below']));
    if(e.stats&&Stats.blockList(e.stats).length) out.stats=Stats.validateBlocks(e.stats);
  }
  if(e.kind==='出来事') {
    const n=Timeline.yearNumber(e);out.year={n,label:text((e.year as Rec | undefined)?.label||'',1000)};
    out.refs=(Array.isArray(e.refs)?e.refs as string[]:[]).filter(key=>entryIds.has(key));
  }
  for(const key of ['image','icon'] as const) if(e[key]) out[key]=text(e[key],200);
  const crops = ImageCrop.normalizeCrops(e.crops, e.kind as string);
  if(crops) out.crops = crops;
  if(e.kind==='人物') {
    const images=ImageSet.list(e).map(item=>({image:text(item.image,200),...(item.caption?{caption:text(item.caption,1000)}:{})}));
    if(images.length) out.images=images;
  }
  return out;
}
export type SiteSelection = {
  title: string; includeIntro: boolean; template?: string;
  entryIds: string[]; organizationIds: string[]; graphIds: string[]; mapIds: string[]; storyIds?: string[];
};
export type SiteState = { world: World; entries: Entry[]; stories?: Story[] };
export type SiteProject = {
  title: string; author: string; template: string;
  entries: ExportedEntry[]; organizations: Organization[]; graphs: Rec[]; maps: Rec[];
  stories?: Rec[]; note?: string; image?: string; calendar?: string; timeline?: unknown; eras?: unknown[];
  images?: Record<string, string>;
  [key: string]: unknown;
};
function project(state: SiteState, selectionInput: unknown): SiteProject {
  const selection = object(selectionInput);
  if(Object.keys(selection).some(key=>!['title','includeIntro','template','entryIds','organizationIds','graphIds','mapIds','storyIds'].includes(key)))fail('未対応の共有条件です');
  if(typeof selection.includeIntro!=='boolean')fail('概要の掲載条件が不正です');
  const template=selection.template===undefined?'standard':selection.template;
  if(!TEMPLATES.includes(template as string))fail('テンプレートが不正です');
  const entryIds=ids(selection.entryIds),organizationIds=ids(selection.organizationIds),storyIds=selection.storyIds===undefined?new Set<string>():ids(selection.storyIds,LIMITS.items),graphIds=ids(selection.graphIds,LIMITS.diagrams),mapIds=ids(selection.mapIds,LIMITS.diagrams);
  if(entryIds.size+organizationIds.size+storyIds.size>LIMITS.items||graphIds.size+mapIds.size>LIMITS.diagrams)fail('項目は合計500件、図は合計30件以下にしてください');
  if(!entryIds.size&&!organizationIds.size&&!storyIds.size&&!graphIds.size&&!mapIds.size&&!selection.includeIntro)fail('掲載する内容を選んでください');
  const world=state.world;
  const entries=selected(state.entries,entryIds).map(e=>{
    const out=entry(e.kind==='人物'?{...e,stats:StatusModel.resolve(e,state.world)}:e,entryIds,organizationIds);
    if(e.kind==='人物'){
      const place=e.readingPlace||world.readingPlace||'below';
      if(place==='above')out.readingPlace='above'; else delete out.readingPlace;
      // カードの右側には「ステータスの中」の項目だけを出す（名前の上・下などへ出した項目を二重に出さない）。
      const card=StatusModel.resolve(e,state.world,{surface:'card'});
      if(Stats.blockList(card).length) out.cardStats=Stats.validateBlocks(card);
      if(e.statusCardView==='graph') out.cardStatsView='graph';
      // 名前の上・下・カード下部に出す項目。閲覧用のカードでも同じ位置に出す。
      const marks=StatusModel.highlights(e,state.world).map(m=>({
        name:text(m.name,1000),
        mode:['text','number','rough'].includes(m.mode)?m.mode:'text',
        text:text(m.text,1000),
        place:['above','below','bottom'].includes(m.place)?m.place:'below'
      }));
      if(marks.length) out.highlights=marks;
    }
    return out;
  });
  const organizations=normalizeOrganizations(selected(world.organizations||[],organizationIds).map(o=>({id:o.id,name:text(o.name,1000),desc:text(o.desc??''),parentId:organizationIds.has(o.parentId ?? '')?o.parentId:null})));
  const people=new Set(entries.filter(e=>e.kind==='人物').map(e=>e.id)),places=new Set(entries.filter(e=>e.kind==='場所').map(e=>e.id));
  const graphs=selected(world.graphs||[],graphIds).map((g): Rec => {
    const base={id:id(g.id),name:text(g.name,1000)};
    if(g.format==='free')return {...base,...FreeGraph.normalize(g)};
    if(g.format==='canvas') {
      // 名前と種類は書き出す時点のもの。選んでいない項目は名前だけ（顔・本文へのリンクは出さない）。
      const kindLabel: Record<string, string> = {人物:'キャラ',用語:'用語',場所:'場所',出来事:'出来事'};
      const all=new Map<string, { name: string; kind: string; selected: boolean }>([...state.entries.map(e=>[e.id,{name:e.name,kind:kindLabel[e.kind]||e.kind,selected:entryIds.has(e.id)}] as [string, { name: string; kind: string; selected: boolean }]),...(world.organizations||[]).map(o=>[o.id,{name:o.name,kind:'組織',selected:organizationIds.has(o.id)}] as [string, { name: string; kind: string; selected: boolean }])]);
      const refs: Record<string, unknown> = {}; for (const it of DiagramModel.normalize(g).items) if (it.kind === 'entry') refs[it.ref ?? ''] = all.get(it.ref ?? '') || null;
      return {...base,...DiagramModel.normalize(g),refs};
    }
    const members=(g.members||[]).filter(key=>people.has(key)),orgs=(g.organizationIds||[]).filter(key=>organizationIds.has(key)),allowed=new Set([...members,...orgs]);
    // 未配置の既存ノードも元図での算出座標を使う。除外で残る人を並べ直さない。
    const original=GraphLayout.positions(g.members||[],g.positions,state.entries);
    const groupPositions=Object.fromEntries((g.organizationIds||[]).map((key,i)=>[key,g.positions?.[key]||[100+(i%6)*150,80+Math.floor(i/6)*100]]));
    return {...base,members,organizationIds:orgs,positions:positions({...original,...groupPositions},allowed),groupDisplay:g.groupDisplay==='nodes'?'nodes':'frames',relations:array<Rec>((g.relations||[]).filter(r=>allowed.has(r.a)&&allowed.has(r.b)),1000).map(r=>({a:r.a,b:r.b,label:text(r.label||'',1000),style:['family','friend','rival'].includes(r.style as string)?r.style:'friend'}))};
  });
  const maps=selected(world.maps||[],mapIds).map(m=>({id:id(m.id),name:text(m.name,1000),image:m.image?text(m.image,200):null,positions:positions(m.positions,places)}));
  const stories=selected(state.stories||[],storyIds).map((st): Rec => ({
    id:id(st.id),
    title:text(st.title,120).trim()||'無題',
    kind:st.kind==='小説'?'小説':'プロット',
    status:['構想','執筆中','完成'].includes(st.status as string)?st.status:'構想',
    summary:text(st.summary||''),
    writing:st.writing==='vertical'?'vertical':'horizontal',
    refs:array<string>(st.refs||[],200).filter(key=>entryIds.has(key)||organizationIds.has(key)),
    beats:array<Rec>(st.beats||[],200).map(b=>({id:id(b.id),act:text(b.act||'',40),title:text(b.title||'',120),body:text(b.body||'',8000),status:['構想','確定','未定'].includes(b.status as string)?b.status:'構想'})),
    scenes:array<Rec>(st.scenes||[],200).map(sc=>({id:id(sc.id),title:text(sc.title||'',120),body:text(sc.body||'',100000),refs:array<string>(sc.refs||[],200).filter(key=>entryIds.has(key)||organizationIds.has(key))})),
  }));
  // 作者名は、概要の「画像や閲覧用ページに載せる名前」として入れたもの。
  const model: SiteProject={title:text(selection.title,1000).trim(),author:text(world.author||'',200).trim(),template:template as string,entries,organizations,graphs,maps,...(stories.length?{stories}:{})};
  if(!model.title)fail('閲覧用ページの名前を入れてください');
  if(selection.includeIntro) {model.note=text(world.note||'');if(world.image)model.image=text(world.image,200);}
  if(entries.some(e=>e.kind==='出来事')) {
    model.calendar=text(world.calendar||'',1000);
    const settings=Timeline.settings(world.timeline),yearKeys=new Set(entries.filter(e=>e.kind==='出来事').map(e=>Timeline.yearKey(e)));
    model.timeline={...settings,order:settings.order.filter(key=>yearKeys.has(key))};
    // 掲載出来事が属する区分だけを含め、未選択時代の名前を埋め込まない。
    const used=new Set<{from:number;label:string}>();for(const e of entries.filter(e=>e.kind==='出来事')) {const n=Timeline.yearNumber(e);if(n===null)continue;let era: {from:number;label:string}|undefined;for(const candidate of world.eras||[])if(n>=candidate.from)era=candidate;if(era)used.add(era);}
    model.eras=[...used].map(e=>({from:Number(e.from),label:text(e.label,1000)}));
  }
  return model;
}
type SiteStore = { dir: string; serial<T>(fn: () => Promise<T>): Promise<T>; load(): Promise<SiteState> };
type NativeImageLike = unknown;
type SiteExportInfo = { kept?: number; skipped?: { label: string; reason: string }[]; imageBytes?: number; bytes?: number; warn?: boolean };
class SiteExport {
  store: SiteStore; dir: string; nativeImage: NativeImageLike | null;
  // nativeImage（Electronの画像部品）を渡すと、書き出す画像を小さくする。Nodeの試験では渡さず、保存したままの形で入れる。
  constructor({store,dir=store.dir,nativeImage=null}: {store: SiteStore; dir?: string; nativeImage?: NativeImageLike | null}) {this.store=store;this.dir=path.resolve(dir);this.nativeImage=nativeImage;if(this.dir!==path.resolve(store.dir))fail('保存先が不正です');}
  // 保存している画像を読んで確かめる。書き換えない。
  async read(rel: string): Promise<{bytes: Buffer; type: string}> {
    if(!/^assets\/(?:(?:image|character)-[a-f0-9]{64}|map)\.(png|jpg|jpeg|webp)$/.test(rel))fail('画像の場所が不正です');
    const assets=path.join(this.dir,'assets'),file=path.join(this.dir,rel);
    if(path.resolve(await fs.realpath(assets))!==assets||path.resolve(await fs.realpath(file))!==file)fail('画像のリンクは共有できません');
    const handle=await fs.open(file,'r');let bytes: Buffer;
    try {const size=(await handle.stat()).size;if(size>20*1024*1024)fail('画像は1枚20MB以下にしてください');bytes=await handle.readFile();} finally {await handle.close();}
    const ext=path.extname(rel).slice(1), valid=ext==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):ext==='webp'?bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP':bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    if(!valid)fail('画像の形式が不正です');
    const hash=/-(\w{64})\./.exec(rel);if(hash&&crypto.createHash('sha256').update(bytes).digest('hex')!==hash[1])fail('画像の内容とハッシュが一致しません');
    return {bytes,type:ext==='jpg'?'jpeg':ext};
  }
  // 変換に失敗したら、その絵だけ除いて続け、呼び出し側へ知らせる（全体は止めない）。WebPは読めないので元のまま入れ、kept で知らせる。
  // info.skipped: 読めなかった絵（場所・形式・変換のいずれかで失敗。{label, reason}）。
  async convert(rel: string, label: string, encode: (nativeImage: NativeImageLike, bytes: Buffer) => Buffer, type: string): Promise<{uri: string; size: number; kept?: boolean}> {
    const {bytes,type:original}=await this.read(rel);
    if(this.nativeImage&&ExportImage.isWebP(bytes)) return {uri:`data:image/webp;base64,${bytes.toString('base64')}`,size:bytes.length,kept:true};
    if(!this.nativeImage) return {uri:`data:image/${original};base64,${bytes.toString('base64')}`,size:bytes.length};
    // 変換は本体の処理を止める（3000×3000で約0.1秒、2026-10-22測定）。1枚ごとに画面の描き直しを挟む。
    await new Promise(resolve=>setImmediate(resolve));
    let out: Buffer;
    try{out=encode(this.nativeImage,bytes);}catch(e){fail(`「${label||'名称未定'}」の画像を変換できませんでした（${(e as Error).message}）`);}
    return {uri:`data:image/${type};base64,${out!.toString('base64')}`,size:out!.length};
  }
  // 閲覧用HTML・共有ボード: 長辺1600px以内のJPEG（透過は白）。
  image(rel: string,label: string) {return this.convert(rel,label,ExportImage.toShareJPEG,'jpeg');}
  // 画像の書き出し: 撮影するので透過を残したまま縮める。
  sheetImage(rel: string,label: string) {return this.convert(rel,label,ExportImage.toSheetPNG,'png');}
  // info.kept: 変換できず元のまま入れた画像（WebP）の枚数。
  build(selection: unknown,info: SiteExportInfo={},onProgress: (p: { phase: string; done: number; total: number }) => void =()=>{}) {return this.store.serial(async()=>{
    // 同じ画像は1回だけ埋め込み、カード・名前の横・図では番号（ouip-img:N）で指す。開いたときにsite.jsが配る。
    const model=project(await this.store.load(),selection),images=new Map<string, string | null>(),table: Record<string, string>={};let total=0;
    const holders: Rec[]=[model,...model.entries,...model.maps];
    const allImages=new Set<string>();
    for(const holder of holders) {
      for(const key of ['image','icon']) if(holder[key]) allImages.add(holder[key] as string);
      for(const item of (holder.images as { image?: string }[] | undefined)||[]) if(item.image) allImages.add(item.image);
    }
    let done=0;
    const take=async(rel: string,label: string): Promise<string | null> => {
      if(!images.has(rel)) {
        let ref: string | null=null;
        try {
          const image=await this.image(rel,label);total+=image.size;
          if(image.kept)info.kept=(info.kept||0)+1;
          const n=images.size;table[n]=image.uri;ref=`ouip-img:${n}`;
        } catch(e) {
          (info.skipped||(info.skipped=[])).push({label:label||'名称未定',reason:String((e as Error).message||e)});
        }
        images.set(rel,ref);
        done++;
        onProgress({phase:"images",done,total:allImages.size});
      }
      return images.get(rel) ?? null;
    };
    for(const holder of holders) {
      for(const key of ['image','icon']) if(holder[key]) holder[key]=await take(holder[key] as string,(holder.name as string|undefined)||model.title);
      for(const item of (holder.images as { image?: string | null }[] | undefined)||[]) if(item.image) item.image=await take(item.image,(holder.name as string|undefined)||model.title);
    }
    model.images=table;
    const templates=DiagramModel.normalizeTemplates((await this.store.load()).world.linkTemplates);
    const canvasRefs=(g: Rec): Record<string, unknown>=>Object.fromEntries(Object.entries((g.refs||{}) as Record<string, { selected?: boolean; name?: string; kind?: string } | null>).map(([id,r])=>{ if(!r) return [id,null]; const e=r.selected?model.entries.find(x=>x.id===id):null; return [id,{name:r.name,kind:r.kind,image:e?(e.icon||e.image||null):null,crop:e?ImageCrop.style(ImageCrop.get(e,'icon')):''}]; }));
    model.graphs=model.graphs.map(g=>({id:g.id,name:g.name,svg:g.format==='free'?freeDiagram(g):g.format==='canvas'?canvasDiagram(g,canvasRefs(g),templates):legacyDiagram(g as unknown as Diagram,model.entries as unknown as Entry[],model.organizations)}));
    model.maps=model.maps.map(m=>({id:m.id,name:m.name,svg:mapDiagram(m as unknown as Diagram,model.entries as unknown as Entry[])}));
    onProgress({phase:"html",done:0,total:1});
    const html=renderSite(model),bytes=Buffer.byteLength(html);
    info.imageBytes=total;info.bytes=bytes;info.warn=bytes>LIMITS.warn;
    if(bytes>LIMITS.html)fail('HTMLが512MBを超えました。画像や掲載件数を減らしてください');
    onProgress({phase:"html",done:1,total:1});
    return html;
  });}
  async write(file: string,html: string): Promise<{saved: true}> {
    if(typeof file!=='string'||path.extname(file).toLowerCase()!=='.html')fail('拡張子.htmlで保存してください');
    const parent=await fs.realpath(path.dirname(path.resolve(file))),dest=path.join(parent,path.basename(file)),root=await fs.realpath(this.dir);
    const inside=(p: string): boolean=>{const rel=path.relative(root,p);return !rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel));};
    if(inside(dest))fail('創作データのフォルダー外へ書き出してください');
    try {const stat=await fs.lstat(dest);if(stat.isSymbolicLink()||!stat.isFile())fail('リンクや通常ファイル以外には保存できません');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    const temp=dest+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
    try {await fs.writeFile(temp,html,{flag:'wx'});await fs.rename(temp,dest);}finally{await fs.rm(temp,{force:true});}
    return {saved:true};
  }
}
module.exports={SiteExport,project,LIMITS}
export type SiteExportModuleApi = {
  SiteExport: typeof SiteExport;
  project: typeof project;
  LIMITS: typeof LIMITS;
};
;
