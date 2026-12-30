'use strict';
export type {};
import type { Board, BoardItem, Entry, World } from "../types/models.ts";
const fs: typeof import('node:fs/promises') = require('node:fs/promises');
const path: typeof import('node:path') = require('node:path');
const crypto: typeof import('node:crypto') = require('node:crypto');
const {readJson, writeJson, KINDS} = require('./store.ts') as {
  readJson<T = unknown>(file: string, fallback?: T): Promise<T>;
  writeJson(file: string, data: unknown): Promise<void>;
  KINDS: string[];
};
const CharacterStats = require('../renderer/character-stats.ts') as { validateBlocks(input: unknown): unknown };
const StatusModel = require('../renderer/status-model.ts') as { resolve(entry: unknown, world: unknown): { blocks: unknown[] } };
const CharacterUnits = require('../renderer/character-units.ts') as { normalize(tags: unknown, input: unknown): unknown };
const ExportImage = require('./export-image.ts') as { isWebP(bytes: Uint8Array | Buffer): boolean; toShareJPEG(nativeImage: unknown, bytes: Buffer): Buffer };
const ImageSet = require('../renderer/image-set.ts') as { list(entry: unknown): { image: string; caption?: string }[] };
const ImageCrop = require('../renderer/image-crop.ts') as { normalizeCrops(input: unknown, kind: string): unknown };
const LIMITS = Object.freeze({json:30*1024*1024, images:20*1024*1024, items:200, entries:100, links:1000});
const IMAGE = /^assets\/(?:image|character)-([a-f0-9]{64})\.(png|jpg|jpeg|webp)$/;
type Rec = Record<string, unknown>;
const fail = (text: string): never => { throw new Error('ボード: '+text); };
function safe(value: unknown, depth=0): void {
  if (depth>24) fail('入れ子が深すぎます');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (!value || typeof value !== 'object' || (!Array.isArray(value) && !([Object.prototype, null] as unknown[]).includes(Object.getPrototypeOf(value) as unknown))) fail('JSONデータが不正です');
  for(const k of Object.keys(value as object)) {
    if (['__proto__','prototype','constructor'].includes(k)) fail('禁止されたキーです');
    safe((value as Rec)[k],depth+1);
  }
}
function text(v: unknown,max=100000): string { if(typeof v !== 'string'||v.length>max) fail('文章が不正または長すぎます'); return v as string; }
function id(v: unknown): string { if(typeof v!=='string'||['constructor','prototype','__proto__'].includes(v)|| !/^[a-z][a-z0-9-]{0,79}$/.test(v)) fail('IDが不正です'); return v as string; }
function list<T = unknown>(v: unknown,max: number): T[] { if(!Array.isArray(v)||v.length>max) fail('件数の上限を超えています'); return v as T[]; }
function unique(xs: { id: string }[]): Set<string> { const set=new Set(xs.map(x=>id(x.id))); if(set.size!==xs.length) fail('IDが重複しています'); return set; }
function imageBytes(rel: string,bytes: Buffer): void {
 const m=IMAGE.exec(rel); if(!m) fail('画像の場所が不正です');
 if(crypto.createHash('sha256').update(bytes).digest('hex')!==m![1]) fail('画像のハッシュが一致しません');
 const ext=m![2]!, png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])), jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255, webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 if(!(ext==='png'?png:ext==='webp'?webp:jpg)) fail('画像の形式が不正です');
}
// Explicit allowlist: sections are part of a selected card, never its world/graph references.
// 共有・書き出しには、世界観の定義を解決したブロックだけを渡す（受け取る側は定義を知らなくてよい）。
function sharedStats(e: Entry, world: World): Rec {
 const {statusSets,statusHidden,...rest}=e as Entry & {statusSets?: unknown; statusHidden?: unknown};
 if(e.kind!=='人物') return rest as Rec;
 const stats=StatusModel.resolve(e,world);
 if(stats.blocks.length) (rest as Rec).stats=stats; else delete (rest as Rec).stats;
 return rest as Rec;
}
type SharedCard = {
  id: string; kind: string; name: string; desc: string; reading?: string; stats?: unknown;
  fields: { key: string; value: string | null; open: boolean }[]; tags: Record<string, string[]>;
  tagPositions?: Record<string, string>; tagUnits?: unknown; sections?: { title: string; text: string }[]; hue?: number;
  year?: { n: number | null; label: string }; image?: string; icon?: string; crops?: unknown;
  images?: { image: string; caption?: string }[];
  [key: string]: unknown;
};
function card(e: Rec): SharedCard {
 if(!KINDS.includes(e.kind as string)) fail('カードの種類が不正です');
 const out: SharedCard = {id:id(e.id),kind:e.kind as string,name:text(e.name,1000),desc:text(e.desc??''),fields:[],tags:{}};
 if(!out.name.trim()) fail('名前が空です');
 if(e.reading!==undefined) out.reading=text(e.reading,1000);
 // 新枠だけを明示許可。旧共有で未指定なら従来どおり属性を追加しない。
 if(Object.prototype.hasOwnProperty.call(e,'stats')) {
   if(e.kind!=='人物') fail('ステータスは人物カード専用です');
   try { out.stats=CharacterStats.validateBlocks(e.stats); } catch(error) { fail((error as Error).message); }
 }
 out.fields=list<Rec>(e.fields??[],200).map(f=>({key:text(f.key,1000),value:f.value===null?null:text(f.value??''),open:!!f.open}));
 if(!e.tags||typeof e.tags!=='object'||Array.isArray(e.tags)) { if(e.tags!==undefined) fail('タグが不正です'); }
 for(const [key,values] of Object.entries((e.tags ?? {}) as Rec)) out.tags[text(key,1000)]=list(values,200).map(v=>text(v,1000));
 if(Object.keys(out.tags).length>200) fail('タグが多すぎます');
  if(e.kind==='人物' && e.tagPositions!==undefined) {
    if(!e.tagPositions || typeof e.tagPositions!=='object' || Array.isArray(e.tagPositions)) fail('タグ位置が不正です');
    out.tagPositions={};
    const positions = e.tagPositions as Record<string, string>;
    for(const key of Object.keys(out.tags)) {
      const position=positions[key]??'below';
      if(!['above','below','bottom','hidden'].includes(position)) fail('タグ位置が不正です');
      out.tagPositions[key]=position;
    }
  }
  if(e.kind==='人物' && e.tagUnits!==undefined) {
    try { out.tagUnits=CharacterUnits.normalize(out.tags,e.tagUnits); } catch(error) { fail((error as Error).message); }
  }
 if(e.kind==='人物') {out.sections=list<Rec>(e.sections??[],200).map(s=>({title:text(s.title,1000),text:text(s.text??'')})); if(e.hue!==undefined){if(!Number.isFinite(e.hue)) fail('色が不正です');out.hue=e.hue as number;}}
 if(e.kind==='出来事') {const y=(e.year ?? {}) as Rec;if(y.n!==null&&y.n!==undefined&&!Number.isFinite(y.n)) fail('年が不正です');out.year={n:(y.n??null) as number | null,label:text(y.label??'',1000)};}
 for(const key of ['image','icon'] as const) if(e[key]) { if(!IMAGE.test(e[key] as string)) fail('画像の場所が不正です');out[key]=e[key] as string; }
 const crops=ImageCrop.normalizeCrops(e.crops,e.kind as string);
 if(crops) out.crops=crops;
 if(e.kind==='人物') {
   const images=ImageSet.list(e).map(item=>({image:item.image,...(item.caption?{caption:text(item.caption,1000)}:{})}));
   if(images.some(item=>!IMAGE.test(item.image))) fail('画像の場所が不正です');
   if(images.length) out.images=images;
 }
 return out;
}
type SharedItem = { id: string; type: string; ref?: string; text?: string; imageId?: string; imageMode?: string; x: number; y: number };
type SharedLink = { id: string; from: string; to: string; label: string };
type SharedBoard = { items: SharedItem[]; links: SharedLink[] };
function board(input: Rec, entries: Set<string>): SharedBoard {
 const items=list<Rec>(input.items,LIMITS.items).map(i=>{const out: Rec={id:id(i.id),type:i.type as string};if(!['entry','memo'].includes(i.type as string)) fail('ボード項目が不正です');for(const k of ['x','y']) {if(!Number.isFinite(i[k])||Math.abs(i[k] as number)>1000000) fail('座標が不正です');out[k]=Math.round(i[k] as number);}if(i.type==='entry'){out.ref=id(i.ref);if(!entries.has(out.ref as string)) fail('参照カードがありません');if(typeof i.imageId==='string'&&i.imageId){if(!IMAGE.test(i.imageId))fail('画像の場所が不正です');out.imageId=i.imageId;}if(i.imageMode==='card'||i.imageMode==='icon')out.imageMode=i.imageMode;}else out.text=text(i.text??'');return out as SharedItem;});
 const ids=unique(items);
 const links=list<Rec>(input.links,LIMITS.links).map(l=>{if(!ids.has(l.from as string)||!ids.has(l.to as string)||l.from===l.to) fail('線の参照が不正です');return {id:id(l.id),from:l.from as string,to:l.to as string,label:text(l.label??'',1000)} as SharedLink;});unique(links);
 return {items,links};
}
export type ParsedBoard = { entries: SharedCard[]; board: SharedBoard; images: Map<string, Buffer> };
function parse(payloadInput: unknown): ParsedBoard {
 let payload: unknown = payloadInput;
 if(typeof payload==='string'||Buffer.isBuffer(payload)) {if(Buffer.byteLength(payload)>LIMITS.json) fail('ファイルは30MB以下にしてください');try{payload=JSON.parse(String(payload));}catch{fail('JSONを読み込めません');}}
 safe(payload);
 const p = payload as Rec;
 if(Buffer.byteLength(JSON.stringify(payload))>LIMITS.json) fail('ファイルは30MB以下にしてください');
 if(p.format!=='ouip-board'||p.version!==1) fail('対応していない共有形式です');
 const entries=list<Rec>(p.entries,LIMITS.entries).map(card), ids=unique(entries), b=board(p.board as Rec,ids);
 const byEntry=new Map(entries.map(e=>[e.id,e]));
 for(const i of b.items) if(i.type==='entry'&&i.imageId) {
   const allowed=new Set([byEntry.get(i.ref!)?.image,...((byEntry.get(i.ref!)?.images||[]).map(x=>x.image))].filter(Boolean));
   if(!allowed.has(i.imageId)) fail('ボードの画像がカードにありません');
 }
 const refs=new Set(b.items.filter(i=>i.type==='entry').map(i=>i.ref));if(entries.some(e=>!refs.has(e.id))) fail('ボードにないカードを含んでいます');
 const needed=new Set(entries.flatMap(e=>[e.image,e.icon].filter(Boolean) as string[]));
 for(const i of b.items) if(i.type==='entry'&&i.imageId) needed.add(i.imageId);
 const images=new Map<string, Buffer>();let total=0;
 for(const img of list<Rec>(p.images,200)) {
  if(!needed.has(img.path as string)||images.has(img.path as string)) fail('不要または重複した画像です');
  if(typeof img.base64!=='string'||img.base64.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(img.base64)) fail('画像データが不正です');
  const base64 = img.base64 as string;
  const estimated=base64.length/4*3-(base64.endsWith('==')?2:base64.endsWith('=')?1:0);if(total+estimated>LIMITS.images) fail('画像の合計は20MB以下にしてください');
  if(Buffer.from(base64,'base64').toString('base64')!==base64) fail('画像データが不正です');
  const bytes=Buffer.from(base64,'base64');total+=bytes.length;if(total>LIMITS.images) fail('画像の合計は20MB以下にしてください');imageBytes(img.path as string,bytes);images.set(img.path as string,bytes);
 }
 if(images.size!==needed.size) fail('画像データが不足しています');
 return {entries,board:b,images};
}

type BoardStore = { dir: string; serial<T>(fn: () => Promise<T>): Promise<T>; load(): Promise<{ world: World; entries: Entry[]; board: Board }> };
type ExportInfo = { kept?: number };
type ImportChoices = { entries?: Record<string, string>; memos?: Record<string, boolean> };
class BoardShare {
 store: BoardStore; dir: string; nativeImage: unknown;
 constructor({store,dir=store?.dir,nativeImage=null}: {store: BoardStore; dir?: string; nativeImage?: unknown}) {if(!store||!dir||path.resolve(dir)!==path.resolve(store.dir)) throw new Error('Storeの保存先が必要です');this.store=store;this.dir=path.resolve(dir);this.nativeImage=nativeImage;}
 async assetPath(rel: string): Promise<string> {
  if(!IMAGE.test(rel)) fail('画像の場所が不正です');
  const assets=path.join(this.dir,'assets');
  if(await fs.realpath(assets)!==assets) fail('画像フォルダーのリンクは使用できません');
  const dest=path.join(this.dir,rel);
  try{if(await fs.realpath(dest)!==dest) fail('画像のリンクは使用できません');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  return dest;
 }
 // info.kept: 変換できず元のまま入れた画像（WebP）の枚数。
 exportPayload(selected: {items?: Rec[]; links?: Rec[]} | undefined,info: ExportInfo={}): Promise<Rec> {return this.store.serial(async()=>{
  const state=await this.store.load(), input=(selected??state.board) as Rec;
  safe(input);const refs=new Set(list<Rec>(input.items,LIMITS.items).filter(i=>i.type==='entry').map(i=>i.ref));
  const entries=state.entries.filter(e=>refs.has(e.id)).map(e=>card(sharedStats(e,state.world))), b=board(input,unique(entries));
  if(entries.length>LIMITS.entries) fail('カードは100件以下にしてください');
  // 画像は書き出すファイルの中だけで長辺1600px以内のJPEG（透過は白）にし、中身に合う名前を付け直す。保存している画像は変えない。
  // nativeImageがない（Nodeの試験）ときは保存したままの形で入れる。
  const names=new Map<string,string>();for(const e of entries)for(const k of ['image','icon'] as const)if(e[k]&&!names.has(e[k] as string))names.set(e[k] as string,e.name);
  for(const i of b.items) if(i.type==='entry'&&i.imageId) {
    const e=entries.find(x=>x.id===i.ref); const allowed=new Set([e?.image,...(e?.images||[]).map(x=>x.image)].filter(Boolean));
    if(!allowed.has(i.imageId)) delete i.imageId; else if(!names.has(i.imageId)) names.set(i.imageId,e?.name||'名称未定');
  }
  const renamed=new Map<string,string>(), images: {path: string; base64: string}[]=[];let total=0;
  for(const rel of names.keys()){
   const file=await this.assetPath(rel),stat=await fs.stat(file);if(stat.size>20*1024*1024)fail('画像は1枚20MB以下にしてください');
   let bytes: Buffer=await fs.readFile(file);let out=rel;imageBytes(rel,bytes);
   if(this.nativeImage&&ExportImage.isWebP(bytes))info.kept=(info.kept||0)+1;
   else if(this.nativeImage){await new Promise(resolve=>setImmediate(resolve));try{bytes=ExportImage.toShareJPEG(this.nativeImage,bytes);}catch(e){fail(`「${names.get(rel)||'名称未定'}」の画像を変換できませんでした（${(e as Error).message}）`);}out=`assets/image-${crypto.createHash('sha256').update(bytes).digest('hex')}.jpg`;}
   renamed.set(rel,out);if(images.some(i=>i.path===out))continue;
   total+=bytes.length;if(total>LIMITS.images)fail('画像の合計は20MB以下にしてください');images.push({path:out,base64:bytes.toString('base64')});
  }
  for(const e of entries)for(const k of ['image','icon'] as const)if(e[k])e[k]=renamed.get(e[k] as string);
  for(const e of entries)for(const item of e.images||[])if(item.image&&renamed.has(item.image))(item as { image: string }).image=renamed.get(item.image)!;
  for(const i of b.items)if(i.type==='entry'&&i.imageId&&renamed.has(i.imageId))i.imageId=renamed.get(i.imageId);
  const payload={format:'ouip-board',version:1,board:b,entries,images};parse(payload);return payload;
 });}
 // 書き込まずに中身を見せる。同じ種類・同じ名前の既存カードがあればduplicateで知らせる。
 preview(payload: unknown): Promise<{ board: SharedBoard; entries: (SharedCard & { duplicate: boolean })[]; images: { path: string; dataURL: string }[] }> {
  const validated=parse(payload);
  return this.store.serial(async()=>{
   const state=await this.store.load(), names=new Set(state.entries.map(e=>e.kind+'\n'+e.name.trim()));
   return {
    board:validated.board,
    entries:validated.entries.map(e=>({...e,duplicate:names.has(e.kind+'\n'+e.name.trim())})),
    images:[...validated.images].map(([rel,bytes])=>({path:rel,dataURL:`data:image/${rel.split('.').pop()!.replace('jpg','jpeg')};base64,${bytes.toString('base64')}`})),
   };
  });
 }
 // choices.entries[id]: 'register'（設定として登録）| 'memo'（名前と説明のメモにする）| 'skip'。未指定は登録。
 // choices.memos[id]: falseなら取り込まない。線は両端を取り込んだものだけ残す。
 // place:'right' は今のボードの右の空いた所へ、受け取った並びのまま移す。
 importPayload(payload: unknown,{choices={},place=null}: { choices?: ImportChoices; place?: string | null }={}): Promise<{ board: { items: SharedItem[]; links: SharedLink[] }; entries: Rec[]; mapping: Record<string, string>; addedItems: number; addedIds: string[] }> {
  const validated=parse(payload);
  const entryChoice=(e: SharedCard): string=>{const c=choices.entries?.[e.id]??'register';if(!['register','memo','skip'].includes(c))fail('取り込み方が不正です');return c;};
  const byRef=new Map(validated.entries.map(e=>[e.id,e]));
  // 取り込み方は書き込みの前に確かめる。
  const registered=validated.entries.filter(e=>entryChoice(e)==='register');
  return this.store.serial(async()=>{
   const state=await this.store.load(), added: string[]=[], mapping: Record<string,string>={}, itemMap: Record<string,string>={};
   const make=(prefix: string)=>prefix+'-'+crypto.randomBytes(16).toString('hex'), occupied=new Set(state.entries.map(e=>e.id));
   for(const e of registered){let fresh: string;do{fresh=make(({人物:'c',用語:'t',場所:'p',出来事:'e'} as Record<string,string>)[e.kind]!);}while(occupied.has(fresh));occupied.add(fresh);mapping[e.id]=fresh;}
   const kept: SharedItem[]=[];
   for(const i of validated.board.items){
    if(i.type==='memo'){if(choices.memos?.[i.id]===false)continue;kept.push({...i});continue;}
    const e=byRef.get(i.ref!)!,c=entryChoice(e);
    if(c==='register')kept.push({...i,ref:mapping[i.ref!]});
    else if(c==='memo')kept.push({id:i.id,type:'memo',x:i.x,y:i.y,text:[e.name+(e.reading?'（'+e.reading+'）':''),e.desc].filter(Boolean).join('\n').slice(0,4000)});
   }
   for(const i of kept)itemMap[i.id]=make('b');
   let dx=0,dy=0;
   if(place==='right'&&kept.length&&state.board.items.length){
    dx=Math.max(...state.board.items.map(i=>i.x))+300-Math.min(...kept.map(i=>i.x));
    dy=Math.min(...state.board.items.map(i=>i.y))-Math.min(...kept.map(i=>i.y));
   }
   const imported={items:kept.map(i=>({...i,id:itemMap[i.id]!,x:i.x+dx,y:i.y+dy})),links:validated.board.links.filter(l=>itemMap[l.from]&&itemMap[l.to]).map(l=>({...l,id:make('l'),from:itemMap[l.from]!,to:itemMap[l.to]!}))};
   const next={items:[...state.board.items,...imported.items],links:[...state.board.links,...imported.links]};
   const worldFile=path.join(this.dir,'world.json'), originalWorld=await fs.readFile(worldFile), parsedWorld: unknown = JSON.parse(String(originalWorld));
   const world = parsedWorld as Rec;
   let nextNo=Math.max(Number(world.nextOpenNo)||1,...state.entries.flatMap(e=>(e.fields||[]).map(f=>(Number(f.no)||0)+1)));
   const entries=registered.map(e=>({...e,id:mapping[e.id],fields:e.fields.map(f=>f.open?{...f,no:nextNo++}:f)}));
   const neededImages=new Set(registered.flatMap(e=>[e.image,e.icon].filter(Boolean) as string[]));
   for(const i of validated.board.items) if(i.type==='entry'&&i.imageId&&mapping[i.ref!]) neededImages.add(i.imageId);
   for(const e of entries) if(e.images) {
     const images=e.images.filter((item:{image:string})=>validated.images.has(item.image));
     if(images.length) e.images=images; else delete e.images;
   }
   let worldWritten=false;
   try {
    for(const [rel,bytes] of validated.images){if(!neededImages.has(rel))continue;const dest=await this.assetPath(rel);let handle: Awaited<ReturnType<typeof fs.open>>|undefined;try{handle=await fs.open(dest,'wx');}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;imageBytes(rel,await fs.readFile(dest));continue;}added.push(dest);try{await handle.writeFile(bytes);}finally{await handle.close();}}
    const entryDir=path.join(this.dir,'entries');if(await fs.realpath(entryDir)!==entryDir)fail('カードフォルダーのリンクは使用できません');
    for(const e of entries){const dest=path.join(entryDir,e.id+'.json'),handle=await fs.open(dest,'wx');added.push(dest);try{await handle.writeFile(JSON.stringify(e,null,2)+'\n');}finally{await handle.close();}}
    if(entries.length){await writeJson(worldFile,{...world,nextOpenNo:nextNo,order:[...((world.order as string[]|undefined)||[]),...entries.map(e=>e.id)]});worldWritten=true;}
    // Board replacement is the commit point; no fallible write follows it.
    await writeJson(path.join(this.dir,'board.json'),next);
   } catch(error) {
    const failures: string[]=[];
    if(worldWritten)try{await fs.writeFile(worldFile,originalWorld);}catch(e){failures.push((e as Error).message);}
    for(const dest of added.reverse())try{await fs.unlink(dest);}catch(e){failures.push((e as Error).message);}
    for(const file of ['world.json','board.json'])await fs.rm(path.join(this.dir,file+'.'+process.pid+'.tmp'),{force:true}).catch(()=>{});
    if(failures.length)throw new AggregateError([error,...failures.map(m=>new Error(m))],'ボードの読み込みに失敗しました。復旧を確認してください');
    throw error;
   }
   return {board:next,entries,mapping,addedItems:imported.items.length,addedIds:imported.items.map(i=>i.id)};
  });
 }
}
module.exports={BoardShare,LIMITS}
export type BoardShareModuleApi = {
  BoardShare: typeof BoardShare;
  LIMITS: typeof LIMITS;
};
;
