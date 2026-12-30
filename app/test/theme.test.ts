'use strict';
const test = require('node:test');
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const Theme = require<import("../renderer/theme.ts").ThemeApi>("../renderer/theme.ts");

type ThemeOpts = { prefersLight?: boolean; prefersContrast?: boolean; stored?: string | null; storageFails?: boolean };
function fakeWindow({ prefersLight = false, prefersContrast = false, stored = null, storageFails = false }: ThemeOpts = {}) {
  const listeners: ((...args: unknown[]) => void)[] = [], store: Map<string, string> = new Map(stored ? [[Theme.KEY, stored]] : []);
  const media = { matches: prefersLight, addEventListener: (_type: string, fn: (...args: unknown[]) => void) => listeners.push(fn) };
  const contrastMedia = { matches: prefersContrast, addEventListener: (_type: string, fn: (...args: unknown[]) => void) => listeners.push(fn) };
  const win = {
    matchMedia: (query: string) => String(query).includes('contrast') ? contrastMedia : media,
    localStorage: {
      getItem: (key: string): string | null => { if (storageFails) throw Error('blocked'); return store.get(key) ?? null; },
      setItem: (key: string, value: string) => { if (storageFails) throw Error('blocked'); store.set(key, value); },
    },
    document: { documentElement: { dataset: {} as Record<string, string>, style: { props: {} as Record<string, string>, setProperty(k: string, v: string) { this.props[k] = v; }, removeProperty(k: string) { delete this.props[k]; } } } },
  };
  return { win, media, contrastMedia, listeners, store, el: win.document.documentElement };
}

test('自動はOSに従い、ライト・ダークは選んだ方に固定する', () => {
  assert.equal(Theme.resolve('auto', true), 'light');
  assert.equal(Theme.resolve('auto', false), 'dark');
  assert.equal(Theme.resolve('light', false), 'light');
  assert.equal(Theme.resolve('dark', true), 'dark');
  assert.equal(Theme.resolve('おかしな値', true), 'light');
});

test('開いた時点で覚えた外観を当て、OSの切り替えには自動のときだけ追従する', () => {
  const f = fakeWindow({ prefersLight: false });
  const theme = Theme.create(f.win as never);
  assert.equal(f.el.dataset.theme, 'dark'); assert.equal(f.el.dataset.themeMode, 'auto');
  assert.equal(f.el.dataset.mode, 'dark');
  f.media.matches = true; f.listeners.forEach(fn => fn());
  assert.equal(f.el.dataset.theme, 'light', '自動はOSの変化に追従');
  assert.equal(f.el.dataset.mode, 'light');
  theme.set('dark');
  assert.equal(f.store.get(Theme.KEY), 'dark');
  f.listeners.forEach(fn => fn());
  assert.equal(f.el.dataset.theme, 'dark', '固定した外観はOSが明るくても変えない');
  const again = fakeWindow({ prefersLight: true, stored: 'dark' }); Theme.create(again.win as never);
  assert.equal(again.el.dataset.theme, 'dark', '次に開いたときも覚えている');
});

test('知らない値は自動として扱い、保存できない環境でも開いている間は切り替えを保つ', () => {
  const odd = fakeWindow({ prefersLight: true, stored: 'sepia' }); Theme.create(odd.win as never);
  assert.equal(odd.el.dataset.themeMode, 'auto'); assert.equal(odd.el.dataset.theme, 'light');
  const blocked = fakeWindow({ prefersLight: false, storageFails: true });
  const theme = Theme.create(blocked.win as never);
  assert.equal(theme.set('light'), 'light');
  assert.equal(theme.read(), 'light');
  blocked.listeners.forEach(fn => fn());
  assert.equal(blocked.el.dataset.theme, 'light');
});

// ボタンの文字は比 4.5:1 か、鮮やかな塗りの白い文字なら APCA の Lc 60 でもよい（共有テーマ Neutral と同じ）。
const readableOn = (set: { on: string; accent: string }) => Theme.contrast(set.on, set.accent) >= 4.5 || (set.on === '#ffffff' && Theme.apca(set.on, set.accent) >= 60);

test('用意したアクセントカラーは、ライトとダークそれぞれの値で字・主ボタン・薄い面の基準を満たす', () => {
  for (const p of Theme.PRESETS) for (const theme of ['dark', 'light']) {
    const set = (Theme.accentFor(p.id, theme, 'walnut') || Theme.accentSet((p as unknown as Record<string, string>)[theme]!, theme))!, g = Theme.groundFor(theme, 'walnut');
    for (const [label, r] of [['地', Theme.contrast(set.ink, g.bg)], ['面', Theme.contrast(set.ink, g.surface)], ['薄い面の上の字', Theme.contrast(set.ink, set.soft)], ['選択の補足', Theme.contrast(g.muted, set.soft)]] as [string, number][])
      assert.ok(r >= 4.5, `${p.name} ${theme} ${label} ${r.toFixed(2)}`);
    assert.ok(readableOn(set), `${p.name} ${theme} 主ボタンの字`);
    assert.ok(Theme.contrast(set.accent, g.bg) >= 3, `${p.name} ${theme} 塗り/地`);
  }
});

test('アクセントの塗りに載せる文字は、白か濃い色のどちらかで読める方を選ぶ', () => {
  for (const color of ['#3791fc', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#808080', '#000000', '#ffffff', '#7a7983']) {
    for (const theme of ['dark', 'light']) {
      const set = Theme.accentFor(color, theme)!, g = Theme.groundFor(theme);
      assert.ok(['#ffffff', '#14171c'].includes(set.on), 'on は白か濃い色');
      assert.ok(readableOn(set), `${color} ${theme} 主ボタンの字 ${Theme.apca(set.on, set.accent).toFixed(1)}`);
      assert.ok(Math.min(Theme.contrast(set.ink, g.bg), Theme.contrast(set.ink, g.surface), Theme.contrast(set.ink, set.soft)) >= 4.5, `${color} ${theme} 薄い面の上の字`);
    }
  }
});

test('カスタムの色は、どんな色でも両方の配色で読める明るさに寄せ、色相は保つ', () => {
  const samples = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#000000', '#ffffff', '#808080', '#b9c324', '#3baef4', '#7a7983'];
  for (let i = 0; i < 300; i++) samples.push('#' + ((i * 2654435761) >>> 8 & 0xffffff).toString(16).padStart(6, '0'));
  for (const color of samples) for (const theme of ['dark', 'light']) {
    const set = Theme.accentFor(color, theme)!, g = Theme.groundFor(theme);
    const worst = Math.min(Theme.contrast(set.ink, g.bg), Theme.contrast(set.ink, g.surface), Theme.contrast(set.ink, set.soft));
    assert.ok(worst >= 4.5, `${color} ${theme} ${worst.toFixed(2)}`);
    assert.ok(readableOn(set), `${color} ${theme} 主ボタンの字`);
  }
  const red = [Theme.derive('#ff0000', 'dark'), Theme.derive('#ff0000', 'light')];
  for (const c of red) { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); assert.ok(r > g && r > b, `赤は赤のまま ${c}`); }
});

test('アクセントカラーの選択を覚え、配色に合う値を当てる。既定のブルー（ニュートラル）はCSSの値に任せる', () => {
  const f = fakeWindow({ prefersLight: false });
  const theme = Theme.create(f.win as never), props = f.el.style.props;
  assert.equal(theme.readAccent(), 'blue'); assert.equal(props['--accent'], undefined);
  assert.equal(theme.readBase(), 'neutral');
  theme.setAccent('teal');
  assert.equal(f.store.get(Theme.ACCENT_KEY), 'teal'); assert.equal(props['--accent'], Theme.accentFor('teal', 'dark')!.accent);
  theme.set('light'); assert.equal(props['--accent'], Theme.accentFor('teal', 'light')!.accent, '配色を変えるとその配色の値');
  theme.setAccent('#FF0000'); assert.equal(f.store.get(Theme.ACCENT_KEY), '#ff0000'); assert.equal(props['--accent'], Theme.derive('#ff0000', 'light'));
  theme.setAccent('rgb(1,2,3)'); assert.equal(theme.readAccent(), '#ff0000', '知らない形式は無視');
  theme.setAccent('amber'); assert.equal(props['--accent'], '#8c5008', 'アンバーも選んだ色として当てる（外観はライト）');
  theme.setAccent('blue'); assert.equal(props['--accent'], undefined, 'ブルーは CSS の値（Neutral のアクセント）');
  const again = fakeWindow({ stored: null }); again.store.set(Theme.ACCENT_KEY, 'violet'); Theme.create(again.win as never);
  assert.equal(again.el.style.props['--accent'], Theme.accentFor('violet', 'dark')!.accent, '次に開いたときも覚えている');
});

test('既定のベース（ニュートラル）は共有テーマ Neutral の値で、style.css のトークンと同じ値を持つ', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../renderer/style.css'), 'utf8').replace(/\r\n/g, '\n');
  const grab = (block: string): Record<string, string> => Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(m => [m[1]!, m[2]!.trim()]));
  const dark: Record<string, string> = {};
  for (const m of css.matchAll(/:root\{([^}]*)\}/g)) Object.assign(dark, grab(m[1]!));
  const light: Record<string, string> = { ...dark, ...grab(css.match(/:root\[data-theme="light"\]\{([^}]*)\}/)![1]!) };
  for (const [theme, tokens] of [['dark', dark], ['light', light]] as [string, Record<string, string>][])
    for (const [k, v] of Object.entries((Theme.BASES[0] as unknown as Record<string, Record<string, string>>)[theme]!)) assert.equal(v, tokens[k], `${theme} --${k}`);
  // 共有テーマ Neutral（skills/ui/assets/themes.json、2026-12-27）の値を OKLCH から sRGB に直したもの（余りは丸め）。
  const neutral = {
    dark: { bg: '#212326', surface: '#2a2d30', raise: '#35383c', line: '#494c50', fg: '#dee0e2', muted: '#b6b9bd', accent: '#3791fc', 'accent-on': '#ffffff', 'accent-ink': '#63a8ff', 'accent-soft': '#293d54', 'ok-mark': '#39c44b', 'warn-mark': '#ff9440', 'ng-mark': '#fb5855' },
    // ライトのアクセント塗りだけは、地と 3:1 を保つため同じ色相の濃い青（共有テーマの #3791fc では 2.88）。文字用の accent-ink は Neutral の値。
    light: { bg: '#f3f4f6', surface: '#fdfdfe', raise: '#ebedef', line: '#d1d3d5', fg: '#1d1f22', muted: '#585b5f', accent: '#1f6fd0', 'accent-on': '#ffffff', 'accent-ink': '#1569c4', 'accent-soft': '#dcebff', 'ok-mark': '#39c44b', 'warn-mark': '#ff9440', 'ng-mark': '#fb5855' },
  };
  for (const [theme, tokens] of [['dark', dark], ['light', light]] as [string, Record<string, string>][])
    for (const [name, hex] of Object.entries((neutral as Record<string, Record<string, string>>)[theme]!)) assert.equal(tokens[name], hex, `${theme} --${name} が Neutral と違う`);
});

test('どのベースでも、両方の配色で本文・補足・入力の境界・状態色・アクセントカラーが基準を満たす（Neutral と同じ基準）', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../renderer/style.css'), 'utf8');
  const lightBlock = css.slice(css.indexOf(':root[data-theme="light"]{'), css.indexOf('}', css.indexOf(':root[data-theme="light"]{')));
  const tone = (theme: string, name: string): string => new RegExp(`--${name}:(#[0-9a-f]{6});`).exec(theme === 'dark' ? css : lightBlock)![1]!;
  for (const b of Theme.BASES) for (const theme of ['dark', 'light']) {
    const v = (b as unknown as Record<string, Record<string, string>>)[theme]!;
    assert.notEqual(b.dark.bg, b.light.bg);
    for (const s of ['bg', 'surface', 'raise']) {
      const at = (label: string, fg: string, need: number): void => { const r = Theme.contrast(fg, v[s]!); assert.ok(r >= need, `${b.name} ${theme} ${label}/${s} ${r.toFixed(2)}`); };
      at('本文', v.fg, 4.5); at('補足', v.muted, 4.5); at('入力の境界', v['control-line'], 3);
      for (const k of ['warn', 'ok', 'ng']) at(k, tone(theme, k), 4.5);
      // アクセントの文字は、地・面・浮き面の上で確かめる。
      for (const p of Theme.PRESETS) {
        const set = Theme.accentFor(p.id, theme, b.id) || { accent: theme === 'light' ? '#1f6fd0' : '#3791fc', ink: theme === 'light' ? '#1569c4' : '#63a8ff', soft: theme === 'light' ? '#dcebff' : '#293d54', on: '#ffffff' };
        for (const s of ['bg', 'surface', 'raise']) { const r = Theme.contrast(set.ink, v[s]); assert.ok(r >= 4.5, `${b.name} ${theme} ${p.name} 文字/${s} ${r.toFixed(2)}`); }
        assert.ok(Theme.contrast(set.ink, set.soft) >= 4.5, `${b.name} ${theme} ${p.name} 選択の文字 ${Theme.contrast(set.ink, set.soft).toFixed(2)}`);
        assert.ok(Theme.contrast(v.muted, set.soft) >= 4.5, `${b.name} ${theme} ${p.name} 選択の補足 ${Theme.contrast(v.muted, set.soft).toFixed(2)}`);
        assert.ok(readableOn(set), `${b.name} ${theme} ${p.name} 主ボタンの字`);
        at(p.name + ' 塗り/地', set.accent, 3); at(p.name + ' 塗り/面', set.accent, 3);
      }
    }
    for (const color of ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#808080', '#ffffff', '#000000', '#3791fc']) {
      const set = Theme.accentFor(color, theme, b.id)!, g = Theme.groundFor(theme, b.id);
      assert.ok(Math.min(Theme.contrast(set.ink, g.bg), Theme.contrast(set.ink, g.surface), Theme.contrast(set.ink, g.raise), Theme.contrast(set.ink, set.soft)) >= 4.5, `${b.name} ${theme} カスタム ${color} ${set.ink}`);
      assert.ok(readableOn(set), `${b.name} ${theme} カスタム ${color} 主ボタンの字`);
    }
  }
});

test('高コントラストは、どのベースでも本文 7:1・補足 4.5:1・境界 3:1 を満たす（ベースの値で上書きしない）', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../renderer/style.css'), 'utf8');
  const grab = (block: string): Record<string, string> => Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
  const lightBlock = css.match(/:root\[data-theme="light"\]\{([^}]*)\}/)![1]!;
  const darkHc = grab(css.match(/:root\[data-contrast="more"\]\{([^}]*)\}/)![1]!);
  const lightHc = { ...grab(lightBlock), ...grab(css.match(/:root\[data-theme="light"\]\[data-contrast="more"\]\{([^}]*)\}/)![1]!) };
  for (const b of Theme.BASES) for (const theme of ['dark', 'light']) {
    const v = (b as unknown as Record<string, Record<string, string>>)[theme]!;
    const hc = theme === 'light' ? lightHc : darkHc;
    // 高コントラストのとき、baseVars は fg・muted・line・control-line を返さない（HC の CSS 値が効く）。
    const vars = Theme.baseVars(b.id, theme, true);
    if (b.id !== Theme.BASES[0]!.id) {
      assert.ok(vars, `${b.name} ${theme} baseVars`);
      for (const k of ['fg', 'muted', 'line', 'control-line']) assert.equal(vars[k], undefined, `${b.name} ${theme} ${k} を上書きしない`);
    }
    for (const s of ['bg', 'surface', 'raise']) {
      const r1 = Theme.contrast(hc.fg!, v[s]!); assert.ok(r1 >= 7, `${b.name} ${theme} HC 本文/${s} ${r1.toFixed(2)}`);
      const r2 = Theme.contrast(hc.muted!, v[s]!); assert.ok(r2 >= 4.5, `${b.name} ${theme} HC 補足/${s} ${r2.toFixed(2)}`);
      const r3 = Theme.contrast(hc['control-line']!, v[s]!); assert.ok(r3 >= 3, `${b.name} ${theme} HC 境界/${s} ${r3.toFixed(2)}`);
    }
  }
});

test('ベースを変えるとガラス面の半透明も、そのベースの地と浮き面の色味になる', () => {
  const vars = Theme.baseVars('walnut', 'dark')!;
  assert.ok(vars['glass-bar'] && vars['glass'], 'glass の値を返す');
  assert.notEqual(vars['glass-bar'], Theme.baseVars('neutral', 'dark')?.['glass-bar'] ?? 'rgb(33 35 38/.86)', 'Neutral の値のままにしない');
  assert.match(vars['glass-bar']!, /^rgb\(36 28 21\//, 'ウォールナットの地から作る');
});

test('ベースカラーを覚えて当て、既定に戻すとCSSの値に任せる', () => {
  const f = fakeWindow({ prefersLight: false });
  const theme = Theme.create(f.win as never), props = f.el.style.props;
  assert.equal(theme.readBase(), 'neutral'); assert.equal(props['--bg'], undefined); assert.equal(f.el.dataset.base, 'neutral');
  theme.setBase('beige');
  assert.equal(f.store.get(Theme.BASE_KEY), 'beige'); assert.equal(props['--bg'], Theme.baseOf('beige').dark.bg);
  assert.ok(props['--accent'], '既定のアクセントカラーでも、ベースに合わせて薄い面を作り直す');
  theme.set('light'); assert.equal(props['--bg'], Theme.baseOf('beige').light.bg);
  theme.setBase('unknown'); assert.equal(theme.readBase(), 'beige', '知らないベースは無視');
  theme.setBase('neutral'); assert.equal(props['--bg'], undefined); assert.equal(props['--accent'], undefined);
});

test('高コントラストは外観モードと別に覚え、自動のときだけOSの設定に従う', () => {
  const f = fakeWindow({ prefersContrast: false });
  const theme = Theme.create(f.win as never);
  assert.equal(theme.readContrast(), 'auto');
  assert.equal(f.el.dataset.contrast, 'normal', 'OSが標準なら normal');
  f.contrastMedia.matches = true; f.listeners.forEach(fn => fn());
  assert.equal(f.el.dataset.contrast, 'more', '自動はOSの高コントラストに追従する');
  theme.setContrast('normal');
  assert.equal(f.store.get(Theme.CONTRAST_KEY), 'normal');
  assert.equal(f.el.dataset.contrast, 'normal', '自分で選んだ後はOSの設定に従わない');
  f.contrastMedia.matches = false; f.listeners.forEach(fn => fn());
  assert.equal(f.el.dataset.contrast, 'normal');
  theme.setContrast('more');
  assert.equal(f.el.dataset.contrast, 'more', '高コントラストを選ぶとOSが標準でも more');
  assert.equal(theme.readContrast(), 'more', '次に開いたときも覚えている');
  theme.setContrast('おかしな値');
  assert.equal(theme.readContrast(), 'more', '知らない値は無視');
});
