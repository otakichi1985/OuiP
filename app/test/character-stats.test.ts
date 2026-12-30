'use strict';
const test=require('node:test'), assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs=require('node:fs/promises'), os=require('node:os'), path=require('node:path'), vm=require('node:vm');
const Stats=require<import("../renderer/character-stats.ts").CharacterStatsApi>("../renderer/character-stats.ts");
const {Store,writeJson}=require<import("../lib/store.ts").StoreModuleApi>("../lib/store.ts");
const {BoardShare}=require<import("../lib/board-share.ts").BoardShareModuleApi>("../lib/board-share.ts");
const {History}=require<import("../lib/history.ts").HistoryModuleApi>("../lib/history.ts");
type Item = { name: string; mode: string; min?: number; max?: number; unit?: string; levels?: string[]; value: number | string | null; show?: string };
type LooseStats = { version?: number; card: string; detail: string; items: Item[]; blocks?: unknown[]; tags?: unknown };
type LooseEntry = Record<string, unknown> & { id: string; stats?: unknown; tags?: unknown; kind?: string };
type LoosePayload = { entries: LooseEntry[] };
type ShareLoose = { exportPayload(...args: unknown[]): Promise<LoosePayload>; importPayload(...args: unknown[]): Promise<{ entries: Record<string, unknown>[] }> };
type Fixture = { dir: string; store: InstanceType<typeof Store>; receiver: InstanceType<typeof Store>; share: ShareLoose; incoming: ShareLoose };
type Draft = ReturnType<typeof Stats.createDraft>;
type MockElement = { value?: string; innerHTML?: string; textContent?: string };
type MockField = { value: string; dataset: Record<string, string>; closest: () => MockRow | null; matches: () => boolean; focus(): void };
type MockRow = { dataset: Record<string, string>; groups: { dataset: Record<string, string>; hidden: boolean }[]; fields: Record<string, MockField>; querySelectorAll(): unknown[]; querySelector(selector: string): MockField | undefined };
const normalize = (input: unknown, previous?: unknown): LooseStats => Stats.normalize(input, previous) as unknown as LooseStats;
const fromDraft = (d: Draft): LooseStats => Stats.fromDraft(d) as unknown as LooseStats;
const number=(name: string = '体力', value: number | null = 50): Item =>({name,mode:'number',min:0,max:100,unit:'pt',value});
const rough=(name: string = '集中', value: number = 2): Item =>({name,mode:'rough',levels:[...Stats.LEVELS],value});
const stats=(): LooseStats => normalize({card:'bars',detail:'radar',items:[number(),rough(),number('速さ',null)]});

test('Node純粋APIとbrowser globalはDOMなしで読込できる',async()=>{
  const code=await fs.readFile(path.join(__dirname,'../renderer/character-stats.ts'),'utf8');
  const sandbox: { CharacterStats?: { normalize?: unknown; renderCard?(): string } } = {};vm.runInNewContext(require('node:module').stripTypeScriptTypes(code),sandbox);
  assert.equal(typeof sandbox.CharacterStats?.normalize,'function');
  assert.equal(sandbox.CharacterStats?.renderCard?.(), '');
  assert.equal(normalize(undefined),undefined);
});
test('部分更新・明示解除・全置換・旧未指定を区別し前の入力を変更しない',()=>{
  const before=stats(), snapshot=structuredClone(before);
  assert.deepEqual(normalize(undefined,before),before);
  assert.deepEqual(normalize({card:'hidden'},before),{...before,card:'hidden'});
  assert.deepEqual(normalize({items:[]},before).items,[]);
  assert.deepEqual(normalize(null,before).items,[]);
  assert.deepEqual(before,snapshot);
  assert.notEqual(normalize(undefined,before),before);
});
test('finite・min<max・範囲・型・未知キーは不正値を黙殺せず拒否',()=>{
  for(const patch of [{min:NaN},{max:Infinity},{value:-Infinity},{min:100},{max:0},{value:101},{value:-1},{value:'50'},{value:''},{min:null},{unit:null},{unit:123},{mode:'invalid'},{extra:1}])
    assert.throws(()=>normalize({items:[{...number(),...patch}]}),/ステータス/);
  for(const patch of [{card:null},{detail:'unknown'},{version:2},{items:null},{extra:true}]) assert.throws(()=>normalize({...stats(),...patch}));
  assert.equal(normalize({items:[number('体力',0)]}).items[0].value,0);
  assert.equal(normalize({items:[number('体力',null)]}).items[0].value,null);
});
test('段階は2〜9個の固有名、整数選択。項目と文字の上限を共有と揃える',()=>{
  for(const patch of [{levels:[]},{levels:['低い']},{levels:Array(10).fill('高い')},{levels:['高い','高い']},{levels:['','高い']},{value:1.5},{value:-1},{value:5},{value:'2'},{min:0}])
    assert.throws(()=>normalize({items:[{...rough(),...patch}]}));
  assert.throws(()=>normalize({items:[number('a'.repeat(1001))]}));
  assert.throws(()=>normalize({items:[number('同名'),rough(' 同名 ')]}),/重複/);
  assert.throws(()=>normalize({items:Array.from({length:201},(_,i)=>number('s'+i))}),/200/);
  assert.equal(normalize({items:Array.from({length:200},(_,i)=>number('s'+i))}).items.length,200);
  assert.throws(()=>normalize({items:Array(1)}));
  assert.throws(()=>normalize({items:[{...rough(),levels:Array(2)}]}));
});
test('共有validateは省略やnull・undefined・未知キーを拒否する',()=>{
  const input=stats();assert.deepEqual(Stats.validate(input),input);
  for(const k of ['version','card','detail','items']){const bad=structuredClone(input);delete (bad as unknown as Record<string, unknown>)[k];assert.throws(()=>Stats.validate(bad));}
  for(const k of ['name','mode','min','max','unit','value']){const bad=structuredClone(input);delete (bad.items[0] as unknown as Record<string, unknown>)[k];assert.throws(()=>Stats.validate(bad));}
  for(const patch of [{version:null},{card:null},{items:[{...number(),value:undefined}]},{items:[{...number(),unit:null}]}]) assert.throws(()=>Stats.validate({...input,...patch}));
  assert.throws(()=>Stats.validate(null));
  assert.throws(()=>normalize(JSON.parse('{"__proto__":{},"items":[]}')));
});
test('draft読取は空欄とゼロを区別、未確定文字を保持し保存時だけ拒否',()=>{
  const draft=Stats.createDraft(stats());assert.deepEqual(fromDraft(draft),stats());
  draft.items[0].numberValue=' ';assert.equal(fromDraft(draft).items[0].value,null);
  draft.items[0].numberValue='0';assert.equal(fromDraft(draft).items[0].value,0);
  draft.items[0].numberValue='-';
  let next=Stats.addItem(draft,'気力');next=Stats.reorder(next,0,1);
  assert.equal(next.items[1].numberValue,'-');assert.equal(draft.items[0].numberValue,'-');assert.throws(()=>fromDraft(next));
  for(const raw of ['NaN','Infinity','0x10','1,000','1e999']) {draft.items[0].numberValue=raw;assert.throws(()=>fromDraft(draft));}
  draft.items[0].numberValue='1e1';assert.equal(fromDraft(draft).items[0].value,10);
});
test('候補再利用は定義だけ。タグと二重保存せずキーボード並べ替えも非破壊',()=>{
  const choices=Stats.candidates([{stats:stats(),tags:{体力:['50']}},{stats:stats()}] as unknown as { stats?: unknown }[]);assert.equal(choices.length,3);assert.equal(choices[0].value,null);
  const draft=Stats.addItem(Stats.createDraft(undefined),choices[0].name,choices[0]);assert.equal(draft.items[0].numberValue,'');
  assert.equal(fromDraft(draft).tags,undefined);
  assert.throws(()=>Stats.addItem(draft,'体力'),/重複/);
  let prevented=false;const moved=Stats.reorderByKey(Stats.createDraft(stats()),1,{altKey:true,key:'ArrowUp',preventDefault(){prevented=true;}} as unknown as KeyboardEvent);
  assert.equal(moved!.items[0].name,'集中');assert.equal(prevented,true);
  assert.equal(Stats.reorderByKey(draft,0,{key:'ArrowUp',altKey:false} as unknown as KeyboardEvent),null);
});


test('複数表示形式は可視テキストを併記し、大まかの実数を露出しない',()=>{
  const data=stats();
  for(const format of ['bars','radar','dots','text']) {
    const html=Stats.renderCard({...data,card:format});
    assert.match(html,/体力/);assert.match(html,/50pt/);assert.match(html,/標準/);
    assert.match(html,/数値/);assert.match(html,/段階/);assert.match(html,/aria-label="未設定"/);
    assert.doesNotMatch(html,/NaN|Infinity|undefined/);
  }
  assert.equal(Stats.renderCard({...data,card:'hidden'}),'');
  assert.match(Stats.renderDetail({...data,card:'hidden'}),/ステータス/);
  const html=Stats.renderCard({items:[rough('印象',3)]});
  assert.match(html,/やや高い/);assert.doesNotMatch(html,/>3</);
  assert.match(html,/cs-seg/,'大まかは選んだ段階まで塗る区切り棒');
  const blank=Stats.renderCard({items:[number('未記入',null)]});
  assert.match(blank,/cs-empty/);assert.doesNotMatch(blank,/width:0/);
  assert.match(Stats.renderCard({items:[number('零',0)]}),/width:0%/);
});
test('レーダーは少項目・過多を棒へ、未設定を原点で結ばず点と空欄で示す',()=>{
  for(const count of [1,2,13]) {
    const html=Stats.renderDetail({detail:'radar',items:Array.from({length:count},(_,i)=>number('軸'+i))});
    assert.match(html,/3〜12/);assert.doesNotMatch(html,/<svg/);
  }
  const html=Stats.renderDetail(stats());assert.match(html,/<svg/);assert.doesNotMatch(html,/class="cs-radar-fill"/);
  assert.equal((html.match(/class="cs-radar-point/g)??[]).length,2);
  assert.match(Stats.renderDetail({detail:'radar',items:[number(),rough(),number('速さ')]}),/cs-radar-fill/);
});
test('レーダーの横向きの軸ラベルは外側へ寄せ、値を改行して図と重ねない',()=>{
  const items=[0,1,2,3].map((i)=>({name:'軸'+i,mode:'number',min:0,max:10,unit:'',value:5}));
  const html=Stats.renderDetail({detail:'radar',items});
  assert.equal((html.match(/text-anchor="start"/g) || []).length,1,'右向きの軸は右寄せ');
  assert.equal((html.match(/text-anchor="end"/g) || []).length,1,'左向きの軸は左寄せ');
  assert.equal((html.match(/dy="1.2em"/g) || []).length,2,'横向きの2軸の値は改行して添える');
  assert.equal(((html.match(/dx="4"/g) || []).length)+((html.match(/dy="1.2em"/g) || []).length),4,'全軸に値が付く');
});
test('HTML/属性/SVGエスケープと極端なfinite範囲も安全',()=>{
  const name='</text><script>alert(1)</script>', unit='" onmouseover="alert(1)';
  const data=normalize({detail:'radar',items:[{...number(name),unit},rough('<img src=x>'),number('c')]});
  for(const html of [Stats.renderCard(data),Stats.renderDetail(data),Stats.renderEditor(Stats.createDraft(data),{candidates:data.items})]) {
    assert.doesNotMatch(html,/<script>|<img| onmouseover="/);assert.match(html,/&lt;/);
  }
  const huge={...number(),min:-Number.MAX_VALUE,max:Number.MAX_VALUE,value:0};
  assert.equal(Stats.ratio(huge),0.5);
  assert.doesNotMatch(Stats.renderDetail({detail:'radar',items:[huge,{...huge,name:'b'},{...huge,name:'c'}]}),/NaN|Infinity/);
  const tiny={...number(),min:0,max:Number.MIN_VALUE,value:Number.MIN_VALUE};assert.equal(Stats.ratio(tiny),1);
  const editor=Stats.renderEditor(Stats.createDraft(data));assert.match(editor,/<label>/);assert.match(editor,/role="alert"/);assert.match(editor,/Alt＋↑/);
  assert.doesNotMatch(editor,/cs-graph/,'無段階のドラッグでは値を決めない（値は欄と段階で決める）');
});
test('項目ごとの表示形式を保存・検証し、表示に反映する',()=>{
  const data=normalize({card:'bars',detail:'bars',items:[
    {...number('体力'),show:'dots'},{...number('速さ'),show:'hidden'},
    {...number('魔力'),show:'radar'},{...number('運'),show:'radar'},{...number('守り'),show:'radar'},number('攻撃')]});
  assert.equal(data.items[0].show,'dots');
  assert.deepEqual(Stats.validate(data),data);
  assert.throws(()=>normalize({items:[{...number(),show:'unknown'}]}),/表示形式/);
  const round=Stats.createDraft(data);round.items[0].show='text';assert.equal(fromDraft(round).items[0].show,'text');
  const html=Stats.renderDetail(data);
  assert.match(html,/cs-dots/,'ドットで出す項目');
  assert.doesNotMatch(html,/速さ/,'非表示の項目は出さない');
  assert.match(html,/cs-radar/,'レーダーの項目どうしをまとめて描く');
  const noGauge=Stats.renderDetail(normalize({detail:'text',items:[{...number('体力'),show:'bars'}]}));
  assert.match(noGauge,/cs-track/,'項目ごとに既定より優先する');
});
async function fixture(t: { after(fn: () => unknown): void }): Promise<Fixture> {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ouip-stats-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const store=new Store(path.join(dir,'source')), receiver=new Store(path.join(dir,'receiver'));
  await store.init();await receiver.init();return {dir,store,receiver,share:new BoardShare({store}) as unknown as ShareLoose,incoming:new BoardShare({store:receiver}) as unknown as ShareLoose};
}
async function seed(f: Fixture) {
  const entry=await f.store.saveEntry({kind:'人物',name:'観測者',tags:{所属:['港']}});
  // 保存の親統合前でも既存JSON/履歴/共有の経路を実検証。通常データは触らない。
  await writeJson(f.store.p('entries',entry.id+'.json'),{...entry,stats:stats()});
  await f.store.saveBoard({items:[{id:'b-stats',type:'entry',ref:entry.id,x:0,y:0}],links:[]});return entry;
}
test('ブロック複数の保存・検証・旧単体から1ブロック化・上限・表示',()=>{
  const a=stats(), b=normalize({card:'hidden',detail:'bars',items:[rough('気力',1)]});
  const multi={version:1,blocks:[a,b]};
  assert.deepEqual(Stats.validateBlocks(multi),multi);
  assert.equal(Stats.blockList(multi).length,2);assert.equal(Stats.itemsOf(multi).length,4);
  // 旧単体・配列・null・undefined。
  assert.deepEqual(Stats.blockList(a),[a]);
  assert.deepEqual(Stats.normalizeBlocks(a),{version:1,blocks:[a]});
  assert.deepEqual(Stats.normalizeBlocks([a]),{version:1,blocks:[a]});
  assert.deepEqual(Stats.normalizeBlocks(null),{version:1,blocks:[]});
  assert.equal(Stats.normalizeBlocks(undefined),undefined);
  const prev={version:1,blocks:[a]};
  assert.deepEqual(Stats.normalizeBlocks(undefined,prev),prev);
  // 旧JSONの単体を書き換えずに1ブロック化する（表示は複数ブロックを束ねて1節に）。
  assert.deepEqual(Stats.validateBlocks(a),{version:1,blocks:[a]});
  assert.equal(Stats.blockList(undefined).length,0);
  for(const bad of [{version:2,blocks:[]},{version:1,extra:1},{version:1,blocks:Array(11).fill(a)},{version:1,blocks:[a,{version:2,card:'bars',detail:'bars',items:[]}]}])
    assert.throws(()=>Stats.normalizeBlocks(bad),/ステータス/);
  assert.throws(()=>Stats.validateBlocks({version:1,extra:1}));
  // 2ブロックの表示はcs-blockで束ねる。片方が空（全項目hidden等）なら束ねない。
  // 2ブロックとも見えるときはcs-blockで束ねる。見えないブロックは打ち捨てて束ねない（1ブロックと同じ見た目）。
  const two=Stats.renderCard({version:1,blocks:[{...a,card:'bars'},{card:'bars',detail:'bars',items:[rough('気力',1)]}]});
  assert.deepEqual((two.match(/cs-block/g)??[]).length,2);
  assert.doesNotMatch(Stats.renderCard({version:1,blocks:[{card:'hidden',detail:'hidden',items:[{...number('体力'),show:'hidden'}]}]}) + Stats.renderDetail({version:1,blocks:[]}),/cs-block/);
  assert.match(Stats.renderDetail({version:1,blocks:[a,b]}),/cs-block/);
});
test('共有の明示許可・往復・旧共有の未指定互換・タグ不複製',async t=>{
  const f=await fixture(t);await seed(f);const payload=await f.share.exportPayload();
  assert.deepEqual(payload.entries[0].stats,{version:1,blocks:[stats()]});assert.deepEqual(payload.entries[0].tags,{所属:['港']});
  const result=await f.incoming.importPayload(JSON.stringify(payload));assert.deepEqual(result.entries[0].stats,{version:1,blocks:[stats()]});
  assert.deepEqual((await f.receiver.load()).entries[0].stats,{version:1,blocks:[stats()]});
  // ブロック複数の共有もそのまま往復する。
  await f.store.saveEntry({id:payload.entries[0].id,kind:'人物',name:'観測者',stats:{version:1,blocks:[stats(),{card:'hidden',detail:'bars',items:[rough('気力',1)]}]}});
  const two=await f.share.exportPayload();const back=await f.incoming.importPayload(JSON.stringify(two));
  const got=(await f.receiver.load()).entries.find(e=>e.id===back.entries[0].id) as unknown as { stats: { blocks: unknown[] } };
  assert.equal(got.stats.blocks.length,2);assert.deepEqual(got.stats.blocks[1],{version:1,card:'hidden',detail:'bars',items:[rough('気力',1)]});
  delete payload.entries[0].stats;
  const legacy=await f.incoming.importPayload(payload);assert.equal(Object.hasOwn(legacy.entries[0],'stats'),false);
  // 旧共有の旧単体statsは1ブロックへ正規化して受け取る。
  const legacyPayload=await f.share.exportPayload();delete legacyPayload.entries[0].stats;legacyPayload.entries[0].stats=stats();
  const migrated=await f.incoming.importPayload(JSON.stringify(legacyPayload));
  assert.deepEqual(migrated.entries[0].stats,{version:1,blocks:[stats()]});
});
test('共有の不正statsは入力側も出力側も拒否、受取データ/履歴は不変',async t=>{
  const f=await fixture(t), entry=await seed(f), payload=await f.share.exportPayload();
  const history=new History(f.receiver.dir);await history.init();await history.save('受取前');const head=await history.head();
  const before=await f.receiver.load();
  const cases=[{}, {...stats(),card:'wrong'}, {...stats(),items:[{...number(),value:101}]}, {...stats(),items:[{...rough(),value:1.5}]}, {...stats(),items:[{...number(),extra:1}]}, {version:1,blocks:[stats(),null]}, {version:1,blocks:Array(11).fill(stats())}, {version:2,blocks:[]}, {version:1,extra:1}];
  for(const invalid of cases) {const bad=structuredClone(payload);bad.entries[0].stats=invalid;assert.throws(()=>f.incoming.importPayload(bad),/ステータス|blocks|版/);}
  assert.deepEqual(await f.receiver.load(),before);assert.equal(await history.head(),head);
  // stats:nullは「表示なし」へ正規化して受け取る。
  const empty=structuredClone(payload);empty.entries[0].stats=null;
  assert.deepEqual((await f.incoming.importPayload(empty)).entries[0].stats,{version:1,blocks:[]});
  const wrong=structuredClone(payload);wrong.entries[0].kind='場所';assert.throws(()=>f.incoming.importPayload(wrong),/人物カード専用/);
  const nonfinite=structuredClone(payload);(nonfinite.entries[0] as unknown as { stats: { blocks: { items: { value: number }[] }[] } }).stats.blocks[0]!.items[0]!.value=Infinity;assert.throws(()=>f.incoming.importPayload(nonfinite));
  await writeJson(f.store.p('entries',entry.id+'.json'),{...entry,stats:{...stats(),items:[{...number(),value:101}]}});
  await assert.rejects(f.share.exportPayload(),/範囲/);
});
test('既存JSONのstatsを履歴保存・読出・変更・復元でそのまま保持',async t=>{
  const f=await fixture(t),entry=await seed(f),history=new History(f.store.dir);await history.init();
  const oid=await history.save('ステータス');
  assert.deepEqual((JSON.parse((await history.readAt(oid!, 'entries/' + entry.id + '.json'))!) as unknown as { stats: unknown }).stats,stats());
  await writeJson(f.store.p('entries',entry.id+'.json'),{...entry,stats:normalize({card:'hidden',items:[rough('気力',4)]})});
  await history.save('変更');await (history.restore as unknown as (o: string) => Promise<unknown>)(oid!);
  assert.deepEqual((await f.store.load()).entries[0].stats,stats());
});

// DOMイベントの小さな模擬。実ブラウザーのレイアウト/フォーカス描画は親UI試験で確認。
type MockRoot = {
  ownerDocument: { defaultView: { CustomEvent: new (type: string, init: Record<string, unknown>) => { type: string; [key: string]: unknown } } };
  addEventListener: (type: string, fn: (ev: Record<string, unknown>) => void) => void;
  removeEventListener: (type: string) => void;
  dispatchEvent: () => void;
  contains: () => boolean;
  querySelectorAll: () => MockRow[];
  querySelector: (selector: string) => MockElement | undefined;
  error: { textContent: string };
  status: { textContent: string };
  preview: { innerHTML: string };
  innerHTML: string;
};
function editorDOM() {
  const listeners=new Map<string, (ev: Record<string, unknown>) => void>();
  let fields: Record<string, MockField> = {}, rows: MockRow[] = [], markup = '', renders = 0, focus = '';
  const decode=(s: string)=>s.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
  function controls(html: string, row: MockRow | null): Record<string, MockField> {
    const found: Record<string, MockField> = {};
    const re=/<(input|select|textarea)\b([^>]*?data-cs-(field|setting|add-name|candidate)(?:="([^"]*)")?[^>]*)>([\s\S]*?)(?:<\/\1>|(?=<label|<button|<\/label))/g;
    for(const m of html.matchAll(re)) {
      const key=m[3]!+(m[4]?'='+m[4]:'');let value='';
      if(m[1]==='input') value=decode(/value="([^"]*)"/.exec(m[2]!)?.[1]??'');
      else if(m[1]==='textarea') value=decode(m[5]!);
      else {const opts=[...m[5]!.matchAll(/<option value="([^"]*)"([^>]*)>/g)];value=decode((opts.find(o=>o[2]!.includes('selected'))??opts[0])?.[1]??'');}
      const dataset: Record<string, string> = m[3]==='field' ? { csField: m[4]! } : {};
      found[key]={value,dataset,closest:()=>row,matches:()=>true,focus(){focus=key;}};
    }
    return found;
  }
  const root: MockRoot = {
    ownerDocument:{defaultView:{CustomEvent:class{ type: string; [key: string]: unknown; constructor(type: string, init: Record<string, unknown>) { this.type = type; Object.assign(this, init); }}}},
    addEventListener:(type,fn)=>listeners.set(type,fn),removeEventListener:type=>listeners.delete(type),dispatchEvent(){},contains:()=>true,
    querySelectorAll:()=>rows,
    querySelector(selector) {
      const match=/data-cs-row="(\d+)"/.exec(selector);if(match && rows[Number(match[1])])return rows[Number(match[1])]!.querySelector(selector);
      if(selector==='[data-cs-error]')return root.error;
      if(selector==='[data-cs-status]')return root.status;
      if(selector==='[data-cs-preview]')return root.preview;
      const key=/\[data-cs-(field|setting|add-name|candidate)(?:="([^"]*)")?\]/.exec(selector);return key ? fields[key[1]!+(key[2]?'='+key[2]:'')] : undefined;
    },error:{textContent:''},status:{textContent:''},preview:{innerHTML:''},
    set innerHTML(html: string) {
      markup=html;renders++;rows=[];
      for(const m of html.matchAll(/<fieldset[^>]*data-cs-row="(\d+)"[^>]*>([\s\S]*?)<\/fieldset>/g)) {
        const row: MockRow = {dataset:{csRow:m[1]!},groups:[{dataset:{csMode:'number'},hidden:false},{dataset:{csMode:'rough'},hidden:false}],fields:{},querySelectorAll(){return this.groups;},querySelector(selector: string){const k=/data-cs-field="([^"]*)"/.exec(selector)?.[1];return k === undefined ? undefined : this.fields['field='+k];}};
        row.fields=controls(m[2]!,row);rows.push(row);
      }
      fields=controls(html.replace(/<fieldset[\s\S]*?<\/fieldset>/g,''),null);
    },get innerHTML(){return markup;}
  };
  const fire = (type: string, target: unknown, extra: Record<string, unknown> = {}) => { listeners.get(type)?.({ type, target, ...extra }); };
  return {root,listeners,get rows(){return rows;},get renders(){return renders;},get focus(){return focus;},fire,
    action(action: string,index?: number){const button={dataset:{csAction:action},closest(selector: string){return selector==='[data-cs-action]'?button:(index===undefined?null:rows[index]??null);}};fire('click',button);}};
}
test('編集DOM模擬: inputで再描画せず未保存入力、追加名、候補、モードを保持',()=>{
  const dom=editorDOM(), drafts: Draft[] = [];
  const mounted=Stats.mountEditor(dom.root as unknown as HTMLElement,stats(),{candidates:[number('気力')],onDraft:(d: Draft)=>drafts.push(d)});
  const input=dom.rows[0].fields['field=numberValue'];input.value='-';dom.fire('input',input);
  assert.equal(dom.renders,1);assert.equal(drafts.at(-1)!.items[0]!.numberValue,'-');
  dom.root.querySelector('[data-cs-add-name]')!.value='未追加';dom.root.querySelector('[data-cs-candidate]')!.value='0';
  const mode=dom.rows[0].fields['field=mode'];mode.value='rough';dom.fire('change',mode);
  assert.equal(dom.renders,1);assert.equal(dom.rows[0].groups[0].hidden,true);
  mounted.refresh();assert.equal(mounted.getDraft().items[0].numberValue,'-');assert.equal(mounted.getDraft().addName,'未追加');assert.equal(mounted.getDraft().candidate,'0');
  dom.action('reuse');assert.equal(mounted.getDraft().items.length,4);assert.equal(mounted.getDraft().items[3].numberValue,'');
  const target=dom.rows[0].fields['field=name'];let prevented=false;
  dom.fire('keydown',target,{altKey:true,key:'ArrowDown',preventDefault(){prevented=true;}});
  assert.equal(prevented,true);assert.equal(mounted.getDraft().items[1].numberValue,'-');
  const saved=mounted.getDraft();mounted.destroy();assert.equal(dom.listeners.size,0);
  const remounted=Stats.mountEditor(dom.root as unknown as HTMLElement,undefined,{draft:saved});assert.equal(remounted.getDraft().items[1].numberValue,'-');remounted.destroy();
});
test('編集DOM模擬: 入力中に見本を更新し、不正な入力では案内に変える',()=>{
  const dom=editorDOM();
  const mounted=Stats.mountEditor(dom.root as unknown as HTMLElement,stats(),{});
  assert.match(dom.root.preview.innerHTML,/data-cs-preview-for="card"/);
  assert.match(dom.root.preview.innerHTML,/data-cs-preview-for="detail"/);
  assert.match(dom.root.preview.innerHTML,/気力|体力/, '項目名が見本に出る');
  assert.match(dom.root.preview.innerHTML,/カード表示の見本（[^）]+）/, '見本にグラフの種類を添える');
  const value=dom.rows[0].fields['field=numberValue'];value.value='abc';dom.fire('input',value);
  assert.match(dom.root.preview.innerHTML,/入力を直すと/,'不正な値では見本を出さない');
  value.value='50';dom.fire('input',value);
  assert.match(dom.root.preview.innerHTML,/data-cs-preview-for="card"/,'直すと見本が戻る');
  mounted.destroy();
});
test('編集DOM模擬: 読取エラーを可視表示し、削除は確認してから実行',()=>{
  const dom=editorDOM();let approved=false;
  const mounted=Stats.mountEditor(dom.root as unknown as HTMLElement,stats(),{confirmRemove:()=>approved});
  dom.rows[0].fields['field=numberValue'].value='Infinity';assert.throws(()=>mounted.read());assert.match(dom.root.error.textContent,/数値/);
  dom.action('remove',0);assert.equal(mounted.getDraft().items.length,3);
  approved=true;dom.action('remove',0);assert.equal(mounted.getDraft().items.length,2);
  assert.equal((mounted.read() as unknown as { items: { mode: string }[] }).items[0]!.mode,'rough');mounted.destroy();
});


test('段階数ボタン: 段階名の欄を改行で区切ったn行にそろえる', () => {
  assert.equal(Stats.resizeLevels('低\n中\n高', 2), '低\n中');
  assert.equal(Stats.resizeLevels('低\r\n高', 4), '低\n高\n\n');
  assert.ok(!Stats.resizeLevels('a\nb', 3).includes(String.fromCharCode(92)), '文字のバックスラッシュを入れない');
});
