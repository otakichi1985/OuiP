'use strict';
const test = require('node:test');
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Slides = require<import("../lib/slides.ts").SlidesModuleApi>("../lib/slides.ts");
// 試験は状態・選択・結果を素のオブジェクトで扱うので、境界の呼び出しを型で包む。
type Opts = Record<string, unknown>;
type ChapterCounts = Record<string, number>;
type SlideLike = { chapKey: string; chapLabel?: string; title?: string };
type Model = { chapterCounts: ChapterCounts; slides: SlideLike[]; [key: string]: unknown };
const defaultOptions = (state: unknown): Opts => Slides.defaultOptions(state as never) as unknown as Opts;
const normalizeOptions = (state: unknown, input: unknown): Opts => Slides.normalizeOptions(state as never, input as never) as unknown as Opts;
const slideModel = (state: unknown, input: unknown): Model => Slides.slideModel(state as never, input as never) as unknown as Model;
const renderSlidesHTML = (model: unknown, resolve?: unknown): string => Slides.renderSlidesHTML(model as never, resolve as never);
const availableStatusSets = (state: unknown): unknown => Slides.availableStatusSets(state as never);
const { Store } = require<import("../lib/store.ts").StoreModuleApi>("../lib/store.ts");
const { SlideExport, safeFolderName, X_LIMIT } = require<import("../lib/slide-export.ts").SlideExportModuleApi>("../lib/slide-export.ts");

function makeRichWorld() {
  const orgs = Array.from({ length: 12 }, (_, i) => ({
    id: `org-${(i + 1).toString(16).padStart(4, '0')}`,
    name: `組織${i + 1}`,
    desc: `第${i + 1}組織の説明です。`,
    parentId: i > 0 && i % 4 === 0 ? `org-${i.toString(16).padStart(4, '0')}` : null,
  }));
  const people = Array.from({ length: 39 }, (_, i) => ({
    id: `c-${(i + 1).toString(16).padStart(4, '0')}`,
    kind: '人物',
    name: `人物${i + 1}`,
    reading: `じんぶつ${i + 1}`,
    desc: `人物${i + 1}の詳細説明です。`,
    hue: (i * 29) % 360,
    tags: {
      所属: [`グループ${(i % 12) + 1}`],
      年齢: [String(15 + (i % 30))],
      秘密: ['隠し設定'],
    },
    tagPositions: { 所属: 'below', 年齢: 'below', 秘密: 'hidden' },
    tagUnits: { 年齢: '歳' },
    organizationIds: [orgs[i % 12].id],
    sections: [{ title: '生い立ち', text: `人物${i + 1}の生い立ち` }],
    fields: i === 0 ? [{ key: '本名', open: true, no: 3 }, { key: '好物', open: false, value: 'パン' }] : [],
    stats: { version: 1, card: 'bars', detail: 'bars', items: [{ name: '体力', mode: 'number', min: 0, max: 100, unit: 'pt', value: 50 + (i % 40) }] },
  }));
  const terms = [
    { id: 't-1', kind: '用語', name: '夜霧', desc: '海から上がる霧。', fields: [{ key: '正体', open: true, no: 8 }] },
    { id: 't-2', kind: '用語', name: '霧読み', desc: '霧の濃さを読む技。' },
    { id: 'p-1', kind: '場所', name: '灯台', desc: '西の岬の石造りの灯台。' },
    { id: 'p-2', kind: '場所', name: '港', desc: '町の南の入り江。' },
  ];
  const events = Array.from({ length: 9 }, (_, i) => ({
    id: `e-${i + 1}`,
    kind: '出来事',
    name: `出来事${i + 1}`,
    desc: `歴史上の出来事${i + 1}`,
    year: i === 8 ? { n: null, label: '' } : { n: i < 4 ? 10 + i : 200 + i, label: i < 4 ? '前期' : '後期' },
    refs: [people[0].id, 'p-1'],
    fields: i === 8 ? [{ key: '時期', open: true, no: 7 }] : [],
  }));
  const graphs = [
    {
      id: 'graph-1',
      name: '相関の記録',
      format: 'canvas',
      items: [
        { id: 'di-1', kind: 'entry', ref: people[0].id, x: 40, y: 40, w: 150, h: 56 },
        { id: 'di-2', kind: 'entry', ref: people[1].id, x: 300, y: 40, w: 150, h: 56 },
      ],
      links: [{ id: 'dl-1', a: 'di-1', b: 'di-2', text: '相棒', direction: 'both' }],
    },
  ];
  const maps = [
    { id: 'map-1', name: '岬の地図', image: null, positions: { 'p-1': [200, 150], 'p-2': [500, 320] } },
  ];
  const stories = [
    {
      id: 'st-1',
      title: '霧の向こうの物語',
      kind: '小説',
      status: '執筆中',
      summary: 'ここはあらすじです。外へ出してもよい紹介文。',
      beats: [{ id: 'bt-1', act: '起', title: '霧の夜に出会う', body: 'ネタバレを含むプロット本文SecretBeatBody' }],
      scenes: [{ id: 'sc-1', title: '第一章 灯台にて', body: '本文全文ネタバレSecretSceneBody' }],
    },
  ];
  return {
    world: {
      title: '灯台守の街',
      author: 'おたきち',
      note: '世界の紹介コメントです。',
      calendar: '街暦',
      eras: [{ from: 0, label: '灯台まで' }, { from: 150, label: '灯台の時代' }],
      organizations: orgs,
      graphs,
      maps,
      attributes: [{ id: '所属', type: 'select', options: Array.from({ length: 12 }, (_, i) => `グループ${i + 1}`) }],
      order: people.map(p => p.id),
    },
    entries: [...people, ...terms, ...events],
    stories,
  };
}

test('既定値では縦長 4:5 が選ばれ、小説・プロットはネタバレ防止でオフになる', () => {
  const state = makeRichWorld();
  const def = defaultOptions(state);
  assert.equal(def.size, 'portrait');
  assert.equal(Slides.SIZES.portrait.width, 1080);
  assert.equal(Slides.SIZES.portrait.height, 1350);
  assert.equal(def.rosterGrouping, 'tag');
  assert.equal(def.rosterTag, '所属');
  assert.equal(def.author, 'おたきち');
  const map = Object.fromEntries((def.chapters as { key: string; enabled: boolean }[]).map((c) => [c.key, c.enabled]));
  assert.equal(map.cover, true);
  assert.equal(map.roster, true);
  assert.equal(map.pickup, false);
  assert.equal(map.organizations, true);
  assert.equal(map.graphs, true);
  assert.equal(map.maps, true);
  assert.equal(map.timeline, true);
  assert.equal(map.terms, true);
  assert.equal(map.stories, false);
});

test('39人・12グループの名鑑自動分割と個別ピックアップ併用・全章生成が正しく動く', () => {
  const state = makeRichWorld();
  const def = defaultOptions(state);
  const chapters = (def.chapters as { key: string; enabled: boolean }[]).map((c) => ({ ...c, enabled: c.key !== 'stories' }));
  const model = slideModel(state, { ...def, chapters, pickupIds: ['c-0001', 'c-0002'] });

  assert.equal(model.chapterCounts.cover, 1);
  // 12グループ各3〜4人、4:5は最大6人/枚のため各グループ1枚で12枚。
  assert.equal(model.chapterCounts.roster, 12);
  assert.equal(model.chapterCounts.pickup, 2);
  assert.equal(model.chapterCounts.organizations, 4); // 12組織 / 3組織毎枚
  assert.equal(model.chapterCounts.graphs, 1);
  assert.equal(model.chapterCounts.maps, 1);
  assert.equal(model.chapterCounts.timeline, 3); // 2時代 + 未定1
  assert.equal(model.chapterCounts.terms, 1);

  const html = renderSlidesHTML(model);
  for (let i = 1; i <= 39; i++) assert.match(html, new RegExp(`人物${i}`));
  assert.match(html, /A3/);
  assert.match(html, /A7/);
  assert.match(html, /A8/);
  assert.doesNotMatch(html, /隠し設定/, 'カードで非表示のタグは載せない');
  assert.doesNotMatch(html, /SecretBeatBody|SecretSceneBody/, '小説・プロットオフ時は本文を出さない');
  assert.match(html, /default-src 'none'; img-src data:/);
});

test('正方形・一覧順・組織順での名鑑分割と、小説・プロットオン時の本文非出力を確認する', () => {
  const state = makeRichWorld();
  const def = defaultOptions(state);
  const sq = slideModel(state, {
    ...def,
    size: 'square',
    rosterGrouping: 'order',
    chapters: [{ key: 'roster', enabled: true }, { key: 'stories', enabled: true }],
  });
  // 39人 / 4人毎枚（正方形）= 10枚
  assert.equal(sq.chapterCounts.roster, 10);
  assert.equal(sq.chapterCounts.stories, 1);
  const html = renderSlidesHTML(sq);
  assert.match(html, /霧の向こうの物語/);
  assert.match(html, /ここはあらすじです/);
  assert.match(html, /霧の夜に出会う/);
  assert.match(html, /第一章 灯台にて/);
  assert.doesNotMatch(html, /SecretBeatBody/);
  assert.doesNotMatch(html, /SecretSceneBody/);
});

test('章の並び順変更がスライドの出力順に反映される', () => {
  const state = makeRichWorld();
  const model = slideModel(state, {
    chapters: [
      { key: 'maps', enabled: true },
      { key: 'cover', enabled: true },
    ],
  });
  assert.deepEqual(model.slides.map(s => s.chapKey), ['maps', 'cover']);
  const html = renderSlidesHTML(model);
  assert.ok(html.indexOf('data-chap-key="maps"') < html.indexOf('data-chap-key="cover"'));
});

test('不正な入力はすべて拒否する', () => {
  const state = makeRichWorld();
  assert.throws(() => normalizeOptions(state, null), /不正/);
  assert.throws(() => normalizeOptions(state, []), /不正/);
  assert.throws(() => normalizeOptions(state, { size: 'a4' }), /縦横比/);
  assert.throws(() => normalizeOptions(state, { chapters: [{ key: 'unknown', enabled: true }] }), /未対応の章/);
  assert.throws(() => normalizeOptions(state, { chapters: [{ key: 'cover', enabled: true }, { key: 'cover', enabled: false }] }), /重複/);
  assert.throws(() => normalizeOptions(state, { rosterGrouping: 'random' }), /まとめ方/);
  assert.throws(() => normalizeOptions(state, { rosterGrouping: 'tag', rosterTag: '存在しないタグ' }), /タグ/);
  assert.throws(() => normalizeOptions(state, { pickupIds: ['c-nope'] }), /見つかりません/);
  assert.throws(() => normalizeOptions(state, { author: 'あ'.repeat(201) }), /200文字/);
});

test('書き出し先フォルダーは創作データ内を拒否し、衝突時は連番サフィックスで上書きを防ぐ', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ouip-slides-save-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const data = path.join(root, 'data');
  const out = path.join(root, 'out');
  await fs.mkdir(out);
  const store = new Store(data);
  await store.init();
  const exporter = new SlideExport({ store, dir: data, electron: {} });

  const png = (n: number) => Buffer.alloc(n, 1);
  await assert.rejects(exporter.save(data, [png(10)], [{ chapKey: 'cover' } as never], '世界'), /フォルダー外/);
  const insideSub = path.join(data, 'entries');
  await assert.rejects(exporter.save(insideSub, [png(10)], [{ chapKey: 'cover' } as never], '世界'), /フォルダー外/);

  const fixedDate = new Date('2026-11-26T00:00:00Z');
  assert.equal(safeFolderName('灯台守/街:1*', fixedDate), '灯台守_街_1_-slides-20261126');

  const first = await exporter.save(out, [png(10), png(X_LIMIT + 1)], [{ chapKey: 'cover' }, { chapKey: 'roster' }] as never, '灯台守の街', fixedDate) as unknown as { folder: string; files: string[]; folderName: string; overX: number; over20: number };
  assert.equal(first.folderName, '灯台守の街-slides-20261126');
  assert.deepEqual(first.files, ['01_表紙.png', '02_人物名鑑.png']);
  assert.equal(first.overX, 1);
  assert.equal(first.over20, false);

  const many = Array.from({ length: 23 }, () => png(8));
  const second = await exporter.save(out, many, many.map(() => ({ chapKey: 'roster' })) as never, '灯台守の街', fixedDate) as unknown as { folderName: string; files: string[]; over20: number };
  assert.equal(second.folderName, '灯台守の街-slides-20261126-2');
  assert.equal(second.files.length, 23);
  assert.equal(second.files[0], '01_人物名鑑.png');
  assert.equal(second.files[22], '23_人物名鑑.png');
  assert.equal(second.over20, true);
  assert.equal((await fs.readFile(path.join(first.folder, '01_表紙.png'))).length, 10, '1回目の出力は上書きされない');
});

test('読めない画像は除いて続け、呼び出し側へ知らせる', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ouip-slides-skip-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const data = path.join(root, 'data');
  const store = new Store(data);
  await store.init();
  const rel = await store.importEditedImage(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]));
  await store.updateWorld({ title: '欠損画像の世界', image: rel });
  await fs.rm(path.join(data, rel));
  const exporter = new SlideExport({ store, dir: data, electron: {} });
  const { model, skipped, resolveAsset } = await exporter.model({ chapters: [{ key: 'cover', enabled: true }] });
  assert.equal(skipped.length, 1);
  assert.equal(resolveAsset(rel), null);
  const html = renderSlidesHTML(model, resolveAsset);
  assert.match(html, /欠損画像の世界/);
});

test('個別ピックアップの名前横にアイコンが入り、名鑑でもアイコンのみの人物を表示できる', () => {
  const iconPng = 'assets/icon-only.png';
  const bodyPng = 'assets/body.png';
  const state = {
    world: { title: 'テスト世界' },
    entries: [
      { id: 'c-1', kind: '人物', name: '青葉', reading: 'あおば', image: bodyPng, icon: iconPng, tags: {} },
      { id: 'c-2', kind: '人物', name: '白露', icon: iconPng, tags: {} },
    ],
    stories: [],
  };
  const model = slideModel(state, {
    chapters: [{ key: 'roster', enabled: true }, { key: 'pickup', enabled: true }],
    pickupIds: ['c-1'],
  });
  const html = renderSlidesHTML(model, (rel: string) => 'data:image/png;base64,' + Buffer.from(rel).toString('base64'));
  assert.match(html, /class="sl-pickup-title-row"><span class="sl-char-icon sl-char-icon-hero"/);
  assert.match(html, /class="sl-char-icon sl-char-icon-head" hidden/);
  assert.match(html, new RegExp(Buffer.from(iconPng).toString('base64')));
});

test('16:9の個別ピックアップでは選んだステータス1種を画像横へ配置し本文との重複を防ぎ、レーダー切替もできる', () => {
  const state = {
    world: {
      title: '比較世界',
      statusConcepts: [
        {
          id: 'st-battle',
          name: '戦闘能力',
          card: 'bars',
          detail: 'bars',
          items: [
            { id: 'si-1', name: '攻撃', mode: 'number', min: 0, max: 100, unit: '' },
            { id: 'si-2', name: '防御', mode: 'number', min: 0, max: 100, unit: '' },
            { id: 'si-3', name: '速度', mode: 'number', min: 0, max: 100, unit: '' },
            { id: 'si-4', name: '知力', mode: 'number', min: 0, max: 100, unit: '' },
          ],
        },
        {
          id: 'st-life',
          name: '日常',
          card: 'bars',
          detail: 'bars',
          items: [
            { id: 'si-5', name: '家事', mode: 'number', min: 0, max: 10, unit: '' },
          ],
        },
      ],
    },
    entries: [{
      id: 'c-hero',
      kind: '人物',
      name: '蓮',
      tags: {},
      statusSets: [
        { set: 'st-battle', values: { 'si-1': 80, 'si-2': 65, 'si-3': 90, 'si-4': 70 }, hidden: [] },
        { set: 'st-life', values: { 'si-5': 8 }, hidden: [] },
      ],
    }],
    stories: [],
  };

  assert.deepEqual(availableStatusSets(state), [
    { id: 'st-battle', name: '戦闘能力' },
    { id: 'st-life', name: '日常' },
  ]);

  const radarModel = slideModel(state, {
    size: 'landscape',
    chapters: [{ key: 'pickup', enabled: true }],
    pickupIds: ['c-hero'],
    pickupHeroStats: 'st-battle',
    pickupHeroStatsFormat: 'radar',
  });
  const radarHTML = renderSlidesHTML(radarModel);
  assert.match(radarHTML, /sl-pickup-hero-stats is-radar/);
  assert.match(radarHTML, /戦闘能力/);
  assert.match(radarHTML, /<svg class="cs-radar"/);
  // 選んだ「戦闘能力」は本文側の .b-stats から除かれ、2種目の「日常（家事）」だけが本文へ残る。
  const [, pickupHost] = radarHTML.split('pickup-source');
  assert.match(pickupHost, /家事/);
  assert.doesNotMatch(pickupHost.split('sl-pickup-hero-stats')[1].split('</aside>')[1], /攻撃/);

  const noneModel = slideModel(state, {
    size: 'landscape',
    chapters: [{ key: 'pickup', enabled: true }],
    pickupIds: ['c-hero'],
    pickupHeroStats: 'none',
  });
  assert.doesNotMatch(renderSlidesHTML(noneModel), /<aside class="sl-pickup-hero-stats/);

  const portraitModel = slideModel(state, {
    size: 'portrait',
    chapters: [{ key: 'pickup', enabled: true }],
    pickupIds: ['c-hero'],
    pickupHeroStats: 'st-battle',
    pickupHeroStatsFormat: 'radar',
  });
  assert.doesNotMatch(renderSlidesHTML(portraitModel), /<aside class="sl-pickup-hero-stats/);

  assert.throws(() => normalizeOptions(state, { pickupHeroStats: 'st-missing' }), /ステータス/);
  assert.throws(() => normalizeOptions(state, { pickupHeroStatsFormat: 'pie' }), /表示形式/);

  // 短い説明文は16:9ヒーロー左欄（画像＋説明）に入り、本文側と重複しない。長文や未入力時はタグ先頭または本文側へ回る。
  const withShortDesc = {
    ...state,
    entries: [{
      ...state.entries[0],
      desc: '短い説明1行目\n短い説明2行目',
      tags: { 所属: ['白夜隊'], 年齢: ['21'] },
    }],
  };
  const shortHTML = renderSlidesHTML(slideModel(withShortDesc, {
    size: 'landscape',
    chapters: [{ key: 'pickup', enabled: true }],
    pickupIds: ['c-hero'],
    pickupHeroStatsFormat: 'radar',
  })).split('pickup-source')[1];
  assert.match(shortHTML, /class="sl-pickup-hero-desc">短い説明1行目/);
  assert.doesNotMatch(shortHTML, /class="b-text desc"/);
  assert.match(shortHTML, /白夜隊/);

  const noDescManyTags = {
    ...state,
    entries: [{
      ...state.entries[0],
      desc: '',
      tags: { 所属: ['白夜隊'], 年齢: ['21'], 身長: ['170cm'], 性別: ['男性'] },
    }],
  };
  const tagHTML = renderSlidesHTML(slideModel(noDescManyTags, {
    size: 'landscape',
    chapters: [{ key: 'pickup', enabled: true }],
    pickupIds: ['c-hero'],
    pickupHeroStatsFormat: 'radar',
  })).split('pickup-source')[1];
  assert.match(tagHTML, /class="sl-pickup-hero-tags"/);
  assert.match(tagHTML.split('</aside>')[0], /白夜隊/);
  assert.doesNotMatch(tagHTML.split('</aside>')[1], /白夜隊/);
  assert.match(tagHTML.split('</aside>')[1], /男性/);
});
