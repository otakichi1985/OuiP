'use strict';
// 色のアクセシビリティ（projects/ouip/UI_CONVENTIONS.md）のうち、値で確かめられる所を見る。
// 2026-12-29 改訂: 配色は共有テーマ Neutral の 12 トークン。文字用の差し色（accent-ink）と、アクセントの塗りに載せる文字（accent-on）を分ける。
// 実画面の見え方と色覚の体感は UI回帰の画面写真とおたきちの確認で補う。
const test = require('node:test');
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs = require('node:fs');
const path = require('node:path');
const Theme = require<import("../renderer/theme.ts").ThemeApi>("../renderer/theme.ts");

const CSS = ['style.css', 'character-stats.css', 'diagram-editor.css', 'status-ui.css', 'timeline-tools.css']
  .map((name) => fs.readFileSync(path.join(__dirname, '../renderer', name), 'utf8')).join('\n');
const block = (start: string): Record<string, string> => {
  const i = CSS.indexOf(start);
  assert.ok(i >= 0, start + ' が無い');
  const j = CSS.indexOf('\n}', i);
  return Object.fromEntries([...CSS.slice(i, j).matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const DARK = block(':root{');
const LIGHT = block(':root[data-theme="light"]{');
const DARK_HC = block(':root[data-contrast="more"]{');
const LIGHT_HC = block(':root[data-theme="light"][data-contrast="more"]{');
const base = (theme: string, getter: Record<string, string>, name: string): string => getter[name] || (theme === 'light' ? LIGHT : DARK)[name]!;

test('高コントラストは、本文7:1・補足4.5:1・境界3:1・アクセントの上の文字4.5:1を満たす', () => {
  for (const theme of ['dark', 'light']) {
    const hc = theme === 'light' ? LIGHT_HC : DARK_HC;
    const b = theme === 'light' ? LIGHT : DARK;
    const bg = hc.bg || b.bg!;
    const surface = hc.surface || b.surface!;
    const at = (label: string, fg: string, against: string, need: number): void => {
      const r = Theme.contrast(fg, against);
      assert.ok(r >= need, `${theme} ${label} ${r.toFixed(2)} < ${need}`);
    };
    at('本文', hc.fg, bg, 7);
    at('補足', hc.muted, bg, 4.5);
    at('入力の境界', hc['control-line'], surface, 3);
    at('アクセントカラー', base(theme, hc, 'accent'), bg, 3);
    // アクセントの塗りの上は、比 4.5:1 か、白なら APCA の Lc 60 でもよい（共有テーマ Neutral と同じ）。
    { const on = hc['accent-on'] || b['accent-on']!, fill = base(theme, hc, 'accent');
      assert.ok(Theme.contrast(on, fill) >= 4.5 || (on === '#ffffff' && Theme.apca(on, fill) >= 60), `${theme} アクセントの上の文字 ${Theme.apca(on, fill).toFixed(1)}`); }
    at('アクセントの文字/面', base(theme, hc, 'accent-ink'), surface, 4.5);
    for (const name of ['ok', 'warn', 'ng']) at(name, base(theme, hc, name), bg, 4.5);
  }
});

// 通常の配色も、実際に隣り合う組で測る（2026-11-02）。2026-12-29 に 12 トークンへ整理した。
// アクセントの塗りに載せる文字（accent-on）は、比 4.5:1 か、白なら APCA の Lc 60 でもよい（共有テーマ Neutral と同じ）。
test('通常の配色も、本文・補足・境界・選択・状態色が基準を満たす', () => {
  for (const [theme, t] of [['dark', DARK], ['light', LIGHT]] as [string, Record<string, string>][]) {
    const at = (label: string, fg: string, against: string, need: number): void => {
      const r = Theme.contrast(fg, against);
      assert.ok(r >= need, `${theme} ${label} ${r.toFixed(2)} < ${need}`);
    };
    at('本文/地', t.fg, t.bg, 7);
    at('本文/面', t.fg, t.surface, 4.5);
    at('本文/浮き面', t.fg, t.raise, 4.5);
    at('補足/地', t.muted, t.bg, 4.5);
    at('補足/面', t.muted, t.surface, 4.5);
    at('補足/浮き面', t.muted, t.raise, 4.5);
    at('操作の境界/入力の面', t['control-line'], t.raise, 3);
    at('操作の境界/面', t['control-line'], t.surface, 3);
    at('アクセント/地', t.accent, t.bg, 3);
    at('アクセント/面', t.accent, t.surface, 3);
    // アプリのアクセントの塗りに白を載せるのは Neutral と同じ（比は 3.1 だが APCA で Lc 60 を越える）。
    assert.ok(Theme.contrast(t['accent-on'], t.accent) >= 4.5 || (t['accent-on'] === '#ffffff' && Theme.apca(t['accent-on'], t.accent) >= 60), `${theme} アクセントの上の文字 ${Theme.apca(t['accent-on'], t.accent).toFixed(1)}`);
    at('アクセントの文字/地', t['accent-ink'], t.bg, 4.5);
    at('アクセントの文字/面', t['accent-ink'], t.surface, 4.5);
    at('選択の文字', t['accent-ink'], t['accent-soft'], 4.5);
    at('選択の補足', t.muted, t['accent-soft'], 4.5);
    for (const [label, name] of [['成功', 'ok'], ['注意', 'warn'], ['失敗', 'ng']]) {
      at(label + '/地', t[name], t.bg, 4.5);
      at(label + '/面', t[name], t.surface, 4.5);
      at(label + '/薄い面', t[name], t[name + '-soft'], 4.5);
    }
  }
});

test('書体は共有書体ライブラリの既定（Gen Interface JP Variable 単独）を同梱し、役割の大きさと太さを決める', () => {
  assert.match(CSS, /--body:"Gen Interface JP Variable","BIZ UDPGothic","Yu Gothic UI",sans-serif/);
  assert.match(CSS, /--display:"Gen Interface JP Variable","BIZ UDPGothic","Yu Gothic UI",sans-serif/);
  assert.match(CSS, /--body-light:"Gen Interface JP Variable","BIZ UDPGothic","Yu Gothic UI",sans-serif/);
  assert.doesNotMatch(CSS, /"Inter"/, '英数字用の Inter は重ねない（Gen Interface JP に内包）');
  assert.match(CSS, /\.desc,\.entry-section p\{font-family:var\(--body-light\);font-weight:400;line-height:1\.75\}/);
  assert.match(CSS, /body\{[^}]*font-size:var\(--fs-body\)/);
  for (const token of ['--fs-display:30px', '--fs-title:24px', '--fs-heading:18px', '--fs-body:15px', '--fs-ui:14px', '--fs-small:13px', '--fs-label:12px']) {
    assert.ok(CSS.includes(token), token + ' が無い');
  }
  const html = fs.readFileSync(path.join(__dirname, '../renderer/index.html'), 'utf8');
  assert.match(html, /<link rel="stylesheet" href="fonts\.css">/, '同梱書体の読み込みが無い');
  assert.doesNotMatch(html, /node_modules\/@fontsource/, '旧い書体の読み込みが残っている');
  const fontsCss = fs.readFileSync(path.join(__dirname, '../renderer/fonts.css'), 'utf8');
  assert.match(fontsCss, /font-family:"Gen Interface JP Variable"/, '可変版 1 ファイルで太さを賄う');
  assert.match(fontsCss, /font-weight:100 800/, '可変版の太さの範囲（100〜800）を指定する');
  assert.match(fontsCss, /ascent-override:82%/, '上下の枠を共有書体ライブラリの既定（ascent 82%）に揃える');
  assert.match(fontsCss, /descent-override:11%/, '上下の枠を共有書体ライブラリの既定（descent 11%）に揃える');
  assert.doesNotMatch(fontsCss, /font-family:"Inter"/, 'Inter の @font-face は持たない');
  for (const file of ['fonts.css', 'fonts/gen-interface-jp-variable/LICENSE']) {
    assert.ok(fs.existsSync(path.join(__dirname, '../renderer', file)), file + ' が無い');
  }
  assert.equal(fs.existsSync(path.join(__dirname, '../renderer/fonts/inter')), false, 'Inter の同梱は残さない');
  assert.equal(fs.existsSync(path.join(__dirname, '../renderer/fonts/gen-interface-jp')), false, '静体 4 ファイルの同梱は残さない');
});

// 色覚の再設計は後日（2026-10-29 にテーマカラーを元へ戻したため）。ここでは、
// 色の値ではなく、高コントラストの比と、文字・和欧の指定だけを見る。
test('文字は12px未満を使わず、和欧の間と見出しの字詰めを指定する', () => {
  const small = [...CSS.matchAll(/font-size:(\d+)px/g)].map((m) => Number(m[1])).filter((n) => n < 12);
  assert.deepEqual(small, [], '12px未満の文字がある');
  assert.match(CSS, /text-autospace:normal/, '和欧の間を空ける指定が無い');
  assert.match(CSS, /\.logo,\.wtitle\{font-feature-settings:"palt"\}/, '見出しの字詰めが無い');
});
