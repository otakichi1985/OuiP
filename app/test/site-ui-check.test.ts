'use strict';
// 書き出した閲覧用 HTML に、共通の画面検査（projects2027/tools/ui-check/runner.ts。avoid: true 既定）を当てる。
// ヘッドレス Chromium（Playwright）で幅 375px と 1440px を測り、崩れ・避ける型（decor-frame など）・低コントラスト・押す対象を確かめる。
// 前提: projects2027/tools/browser に Playwright と専用 Chromium が入っていること（無ければ不合格）。
const test = require('node:test') as typeof import('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs: typeof import('node:fs/promises') = require('node:fs/promises');
const fsp: typeof import('node:fs') = require('node:fs');
const os: typeof import('node:os') = require('node:os');
const path: typeof import('node:path') = require('node:path');
const { pathToFileURL } = require('node:url') as typeof import('node:url');
const { Store } = require<import('../lib/store.ts').StoreModuleApi>('../lib/store.ts');
const { SiteExport } = require<import('../lib/site-export.ts').SiteExportModuleApi>('../lib/site-export.ts');

type Finding = { rule: string; selector: string; evidence: unknown };
type Row = { theme?: string; width?: number; scenario?: string; error?: string; findings?: Finding[] };
type Result = { ok: boolean; exitCode: number; checked: number; failed: number; rows: Row[] };
type Runner = (options: Record<string, unknown>) => Promise<Result>;

// 共通ランナーと専用 Chromium は隣の projects2027 に置く（ouip には持ち込まない）。
const SHARED_ROOT = path.resolve(__dirname, '../../../../projects2027');
const RUNNER = path.join(SHARED_ROOT, 'tools', 'ui-check', 'runner.ts');

async function loadRunner(): Promise<Runner | null> {
  if (!fsp.existsSync(RUNNER)) return null;
  try {
    const mod: unknown = await (import(pathToFileURL(RUNNER).href) as Promise<unknown>);
    const runner = mod && typeof mod === 'object' && 'runUiCheck' in mod ? (mod as { runUiCheck?: unknown }).runUiCheck : undefined;
    return typeof runner === 'function' ? runner as Runner : null;
  } catch {
    return null;
  }
}

test('書き出した閲覧用 HTML は 375px と 1440px で崩れ・avoid 型・低コントラストがない（テンプレート 3 種）', async (t) => {
  const runUiCheck = await loadRunner();
  if (!runUiCheck) {
    t.skip('共通 ui-check が読めない（projects2027/tools/ui-check/runner.ts）');
    return;
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ouip-site-ui-check-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new Store(dir); await store.init();
  await store.updateWorld({ title: '星渡りの港', note: '灯台と渡り舟をめぐる物語です。', calendar: '街暦' });
  const a = await store.saveEntry({ kind: '人物', name: '灯', reading: 'あかり', desc: '灯台を守る人物。長い説明がカードの中で折り返して収まるかを見るための文章をここに入れておきます。', tags: { 所属: ['灯台守'], 状態: ['存命'] } });
  const b = await store.saveEntry({ kind: '人物', name: '霧', desc: '港の記録係。' });
  const p = await store.saveEntry({ kind: '場所', name: '北の港', desc: '港。' });
  const graph = await store.saveDiagram('graphs', { name: '仲間', members: [a.id, b.id], positions: { [a.id]: [200, 200], [b.id]: [500, 250] } });
  const base = { title: '試験', includeIntro: true, entryIds: [a.id, b.id, p.id], organizationIds: [], graphIds: [graph.id], mapIds: [] };
  for (const template of ['standard', 'light', 'paper']) {
    const html = await new SiteExport({ store, dir }).build({ ...base, template });
    const file = path.join(dir, 'site-' + template + '.html');
    await fs.writeFile(file, html, 'utf8');
    const res = await runUiCheck({
      label: 'ouip-site-' + template,
      baseUrl: pathToFileURL(dir).href,
      startPath: '/' + path.basename(file),
      views: [{ w: 375, h: 812 }, { w: 1440, h: 900 }],
      themes: ['dark'],
      checks: { uiCheckOptions: { avoid: true } },
      scenarios: [{ name: '概要', run: '' }],
      timeoutMs: 60000,
    });
    const problems = res.rows.filter((r) => r.error || (r.findings && r.findings.length)).map((r) => `${r.width}px ${r.error ?? JSON.stringify(r.findings)}`);
    assert.ok(res.checked >= 2, `${template}: 2 画面を測る（測った数 ${res.checked}）`);
    assert.equal(res.failed, 0, `${template} は ui-check に合格する: ${problems.join(' / ')}`);
  }
});

test('書き出しの見た目は Neutral の明暗と Gen Interface JP を埋め込み、Sashimi UI の部品を使う', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ouip-site-theme-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new Store(dir); await store.init();
  const a = await store.saveEntry({ kind: '人物', name: '灯', desc: '説明', tags: { 所属: ['灯台守'] } });
  const build = (template?: string) => new SiteExport({ store, dir }).build({ title: '試験', includeIntro: false, entryIds: [a.id], organizationIds: [], graphIds: [], mapIds: [], ...(template ? { template } : {}) });
  const standard = await build();
  assert.match(standard, /:root\{color-scheme:dark;--bg:#212326;--surface:#2a2d30;--raise:#35383c;/, '標準は Neutral の暗い配色');
  assert.match(standard, /--body:"Gen Interface JP Variable","BIZ UDPGothic","Yu Gothic UI",sans-serif;--display:"Gen Interface JP Variable"/, '書体は Gen Interface JP Variable 単独');
  assert.doesNotMatch(standard, /Shippori Mincho|IBM Plex/, '旧い「画廊の壁」の書体は残さない');
  const light = await build('light');
  assert.match(light, /:root\[data-template="light"\]\{color-scheme:light;--bg:#f3f4f6;--surface:#fdfdfe;/, 'light は Neutral の明るい配色');
  const paper = await build('paper');
  assert.match(paper, /:root\[data-template="paper"\]\{color-scheme:light;--bg:#f6f2e8;/, 'paper は紙の配色');
  assert.match(paper, /--body:"Yu Mincho"/, 'paper の本文だけ明朝（端末の書体）にする');
  for (const html of [standard, light, paper]) {
    assert.match(html, /font-family:"Gen Interface JP Variable";src:url\(data:font\/woff2;base64,/, 'Gen Interface JP Variable を data URI の @font-face で埋め込む');
    assert.match(html, /font-weight:100 800/, '埋め込む可変版は太さ 100〜800 を持つ');
    assert.match(html, /ascent-override:82%;descent-override:11%;line-gap-override:0%/, '上下の枠を共有書体の既定に揃える');
    assert.match(html, /font-src data:/, 'CSP で埋め込み書体を許す');
    assert.match(html, /\.sui-button\{/, 'Sashimi UI の CSS を埋め込む');
    assert.match(html, /class="sui-button sui-tertiary" data-card-size="small"/, '表示の切替は Sashimi UI のボタン');
    assert.match(html, /class="sui-input" type="search" data-search/, '検索欄は Sashimi UI の入力欄');
    assert.match(html, /class="sui-checkbox"[^>]*data-filter-key=/, '絞り込みのチェックは Sashimi UI のチェック欄');
    assert.match(html, /--field-outline:transparent/, '入力欄に 1px の枠を足さない（避ける型 decor-frame）');
  }
  // Sashimi UI の同梱物（MIT）の版とライセンス、埋め込み書体のライセンスを同じフォルダーに置く。
  assert.ok(fsp.existsSync(path.join(__dirname, '../share/sashimi/LICENSE')));
  assert.ok(fsp.existsSync(path.join(__dirname, '../share/sashimi/VERSION')));
  assert.ok(fsp.existsSync(path.join(__dirname, '../share/fonts/LICENSE')));
});
