"use strict";
// 外観（自動・ライト・ダーク）と差し色。選択はこの端末だけに覚える。
// 色の役割は共有テーマライブラリの Neutral（2026-12-27）に合わせ、12 トークン（地・面・浮く面・罫線・本文・補助・
// アクセント塗り・アクセント文字・アクセント上の文字・アクセントの薄い面・成功/注意/失敗）で組み立てる。
// 本文より先に読み込み、描く前に当てて、開いた直後の配色のちらつきを防ぐ。
type Theme = 'dark' | 'light';
type Choice = 'auto' | 'light' | 'dark';
type ContrastChoice = 'auto' | 'normal' | 'more';
type ThemeVars = Record<string, string>;
type Base = { id: string; name: string; dark: ThemeVars; light: ThemeVars };
type Preset = { id: string; name: string; dark: string; light: string };
type Accent = { accent: string; ink: string; on: string; soft: string };
type Lch = { L: number; C: number; H: number };
type WinLike = {
  matchMedia?: (query: string) => { matches: boolean; addEventListener(type: string, cb: () => void): void };
  localStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  document?: { documentElement: HTMLElement };
};
export type ThemeApi = {
  resolve(choice: unknown, prefersLight: boolean): Theme;
  create(win: WinLike): ReturnType<typeof create>;
  derive(input: string, theme: string, baseId?: string): string;
  accentSet(accent: string, theme: string, baseId?: string): Accent;
  accentFor(choice: string | null | undefined, theme: string, baseId?: string): Accent | null;
  baseVars(baseId: string, theme: string, highContrast?: boolean): Record<string, string> | null;
  baseOf(id: string): Base;
  groundFor(theme: string, base?: string): { bg: string; surface: string; raise: string; muted: string };
  contrast(a: string, b: string): number;
  apca(text: string, ground: string): number;
  CHOICES: string[];
  CONTRAST: string[];
  PRESETS: Preset[];
  BASES: Base[];
  GROUND: Record<string, { bg: string; surface: string; raise: string; muted: string }>;
  KEY: string; ACCENT_KEY: string; BASE_KEY: string; CONTRAST_KEY: string;
};
let create: (win: WinLike) => {
  read(): string; set(choice: string): string; readAccent(): string; setAccent(choice: string): string;
  readBase(): string; setBase(id: string): string; readContrast(): string; setContrast(v: string): string;
  contrast(a: string, b: string): number; contrastMode(): 'normal' | 'more'; apply(): string;
  accentFor(choice: string, theme: string, baseId?: string): Accent | null; derive(input: string, theme: string, baseId?: string): string;
  baseOf(id: string): Base; CHOICES: string[]; CONTRAST: string[]; PRESETS: Preset[]; BASES: Base[];
};
(function (root: Record<string, unknown>, factory: () => ThemeApi) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OuipTheme = api.create(root as unknown as WinLike);
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function (): ThemeApi {
  const KEY = 'ouip.theme', ACCENT_KEY = 'ouip.accent', BASE_KEY = 'ouip.base', CHOICES: Choice[] = ['auto', 'light', 'dark'];
  // 高コントラストは外観モードではなく、同じモードの変種として別に覚える（auto は OS の設定に従う）。
  const CONTRAST_KEY = 'ouip.contrast', CONTRAST: ContrastChoice[] = ['auto', 'normal', 'more'];
  const STATE = '#39c44b', STATE_WARN = '#ff9440', STATE_DANGER = '#fb5855';
  // ベース色。最初の「ニュートラル」は共有テーマ Neutral の値で、style.css の既定と同じ（試験で一致を確かめる）。
  // ほかのベースは好みで選ぶ追加の色味。どのベースでも、本文・補足・入力の境界・文字用の状態色が基準を満たす。
  const BASES: Base[] = [
    { id: 'neutral', name: 'ニュートラル',
      dark: { bg: '#212326', surface: '#2a2d30', raise: '#35383c', line: '#494c50', canvas: '#1a1c1e', fg: '#dee0e2', muted: '#b6b9bd', 'control-line': '#82878d' },
      light: { bg: '#f3f4f6', surface: '#fdfdfe', raise: '#ebedef', line: '#d1d3d5', canvas: '#eef0f2', fg: '#1d1f22', muted: '#585b5f', 'control-line': '#757a80' } },
    { id: 'walnut', name: 'ウォールナット',
      dark: { bg: '#241c15', surface: '#2e261e', raise: '#393027', line: '#393129', canvas: '#1a1410', fg: '#c3bdb3', muted: '#a9a49b', 'control-line': '#857f79' },
      light: { bg: '#f1ece4', surface: '#e9e4dc', raise: '#e1dbd3', line: '#dcd6cf', canvas: '#faf6f0', fg: '#3b3129', muted: '#615952', 'control-line': '#605a54' } },
    { id: 'beige', name: 'ベージュ',
      dark: { bg: '#14120f', surface: '#1b1814', raise: '#24201b', line: '#2f2a23', canvas: '#100e0b', fg: '#ede7dc', muted: '#ada597', 'control-line': '#80776a' },
      light: { bg: '#f6f2ea', surface: '#fffdf8', raise: '#f1ece3', line: '#e1d9cb', canvas: '#fbf8f2', fg: '#24201a', muted: '#5f584c', 'control-line': '#857c6d' } },
    { id: 'forest', name: 'フォレスト',
      dark: { bg: '#0d1311', surface: '#131a17', raise: '#1a231f', line: '#22302a', canvas: '#0a0f0d', fg: '#e2ebe6', muted: '#9eaca5', 'control-line': '#6c7f76' },
      light: { bg: '#f1f6f3', surface: '#fcfefd', raise: '#e6eee9', line: '#d6e1da', canvas: '#f8fbf9', fg: '#1a221e', muted: '#53615a', 'control-line': '#7a8a82' } },
    { id: 'purple', name: 'パープル',
      dark: { bg: '#121019', surface: '#191622', raise: '#211d2c', line: '#2b2639', canvas: '#0e0c14', fg: '#e8e4f0', muted: '#a8a2b8', 'control-line': '#776f8c' },
      light: { bg: '#f5f3f9', surface: '#fefdff', raise: '#efebf5', line: '#dfd8ea', canvas: '#fbfafd', fg: '#1f1b28', muted: '#5c5669', 'control-line': '#857e94' } },
  ];
  const baseOf = (id: string): Base => BASES.find((b) => b.id === id) || BASES[0]!;
  // 差し色の字を確かめる地（そのベース・配色の地と面）。補足の字が薄い面の上でも読めるように、補足の色も持つ。
  const groundFor = (theme: string, base?: string): { bg: string; surface: string; raise: string; muted: string } => {
    const b = baseOf(base ?? BASES[0]!.id);
    const t = theme === 'light' ? b.light : b.dark;
    return { bg: t.bg!, surface: t.surface!, raise: t.raise!, muted: t.muted! };
  };
  const GROUND = { dark: groundFor('dark'), light: groundFor('light') };
  // 差し色。既定のブルーは共有テーマ Neutral のアクセント（accent-solid / accent-ink / accent-tint）。
  // 飾りの色は塗り（solid）と文字（ink）を別に持ち、配色ごとに手で合わせた値。
  const PRESETS: Preset[] = [
    { id: 'blue', name: 'ブルー', dark: '#3791fc', light: '#1f6fd0' },
    { id: 'teal', name: 'グリーン', dark: '#2fb3a3', light: '#0b7666' },
    { id: 'amber', name: 'アンバー', dark: '#e4ad44', light: '#8c5008' },
    { id: 'violet', name: 'パープル', dark: '#b89dff', light: '#6250ab' },
    { id: 'rose', name: 'ピンク', dark: '#ff8fb1', light: '#a13b5f' },
  ];
  const resolve = (choice: unknown, prefersLight: boolean): Theme => choice === 'light' || choice === 'dark' ? choice : prefersLight ? 'light' : 'dark';

  // ---- 色の計算（sRGB ⇔ OKLab/OKLCh、WCAGのコントラスト比） ----
  const hex = (v: unknown): string | null => /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v).toLowerCase() : null;
  const toRgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const toHex = (rgb: number[]): string => '#' + rgb.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('');
  const lin = (x: number): number => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  const gam = (x: number): number => x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
  function toOklch(h: string): Lch {
    const [r, g, b] = toRgb(h).map(lin) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return { L, C: Math.hypot(A, B), H: Math.atan2(B, A) };
  }
  function fromOklch({ L, C, H }: Lch): number[] {
    const A = C * Math.cos(H), B = C * Math.sin(H);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s].map(gam);
  }
  // 表せない色はクロマを下げてsRGBへ収める（色相と明るさは保つ）。
  function fit(lch: Lch): string {
    let c = lch.C;
    for (let i = 0; i < 40; i++) { const rgb = fromOklch({ ...lch, C: c }); if (rgb.every((x) => x >= -0.001 && x <= 1.001)) return toHex(rgb); c *= 0.9; }
    return toHex(fromOklch({ ...lch, C: 0 }));
  }
  const luminance = (h: string): number => { const [r, g, b] = toRgb(h).map(lin) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a: string, b: string): number => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
  // APCA（WCAG とは別の明暗の読みやすさ）。鮮やかな塗りのボタンに載せる白い文字は、比 4.5 か APCA の Lc 60 で確かめる。
  const apca = (text: string, ground: string): number => {
    const Y = (c: string): number => { const [r, g, b] = toRgb(c).map(lin) as [number, number, number]; const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b; return y > 0.022 ? y : y + (0.022 - y) ** 1.414; };
    const [t, g] = [Y(text), Y(ground)];
    const lc = g > t ? (g ** 0.56 - t ** 0.57) * 1.14 : (t ** 0.62 - g ** 0.65) * 1.14;
    return lc < 0.1 ? 0 : (lc - 0.027) * 100;
  };
  const mix = (a: string, b: string, t: number): string => toHex(toRgb(a).map((x, i) => x * t + toRgb(b)[i]! * (1 - t)));
  const NEED = 4.6; // 4.5に丸めの余裕を足す

  // 塗りから文字色（accent-ink）を作る。暗い地では明るく、明るい地では暗く寄せ、クロマは控えめに抑える。
  function derive(input: string, theme: string, baseId?: string): string {
    const base = toOklch(hex(input) || '#3791fc'), g = groundFor(theme, baseId);
    const dark = theme === 'dark';
    let L = dark ? Math.max(base.L, 0.78) : Math.min(base.L, 0.56);
    const C = Math.min(base.C, dark ? 0.14 : 0.16);
    let out = fit({ L, C, H: base.H });
    for (let i = 0; i < 60; i++) {
      const soft = mix(out, g.surface, theme === 'dark' ? 0.2 : 0.02);
      const ok = dark
        ? contrast(out, g.surface) >= NEED && contrast(out, g.bg) >= NEED && contrast(out, g.raise) >= NEED
        : contrast(out, g.bg) >= NEED && contrast(out, g.raise) >= NEED && contrast(out, '#ffffff') >= NEED && contrast(out, soft) >= NEED;
      if (ok) break;
      L += dark ? 0.01 : -0.01; out = fit({ L, C, H: base.H });
    }
    return out;
  }
  // 塗り・塗り上の文字・薄い面・文字用の差し色の組。
  // 共有テーマ Neutral のアクセント塗り（#3791fc）は白い文字が APCA で Lc 60 を越える。ライトの地では比 3:1 に届かないので、
  // ライトの塗りだけは同じ色相の濃い青（#1f6fd0）にする。
  const isBlue = (accent: string): boolean => ['#3791fc', '#1f6fd0'].includes(accent.toLowerCase());
  function accentSet(accent: string, theme: string, baseId?: string): Accent {
    const g = groundFor(theme, baseId);
    const white = '#ffffff', darkInk = '#14171c';
    // 白い文字が読めれば白（比 4.5 か APCA の Lc 60）、届かなければ濃い色。
    const on = (isBlue(accent) || contrast(accent, white) >= NEED || apca(white, accent) >= 60) ? white : darkInk;
    let t = theme === 'dark' ? 0.2 : 0.16, soft = mix(accent, theme === 'dark' ? g.bg : g.surface, t);
    const ink = derive(accent, theme, baseId);
    while ((contrast(ink, soft) < NEED || (g.muted && contrast(g.muted, soft) < NEED)) && t > 0.02) { t -= 0.02; soft = mix(accent, theme === 'dark' ? g.bg : g.surface, t); }
    return { accent, ink, on, soft };
  }
  // 選択（用意した色のid、または#rrggbb）から、その配色で使う値を決める。既定のブルー（ニュートラル）はnull（CSSの値を使う）。
  function accentFor(choice: string | null | undefined, theme: string, baseId: string = BASES[0]!.id): Accent | null {
    const plain = baseOf(baseId).id === BASES[0]!.id;
    if ((!choice || choice === 'blue') && plain) return null;
    const preset = PRESETS.find((p) => p.id === (choice || 'blue'));
    if (preset) return accentSet(theme === 'light' ? preset.light : preset.dark, theme, baseId);
    return hex(choice) ? accentSet(derive(String(choice), theme, baseId), theme, baseId) : accentFor('blue', theme, baseId);
  }
  // ベースの値をCSSのトークンにする。既定のベースはnull（style.cssの値を使う）。
  // 高コントラストのときは、本文・補足・境界を高コントラスト用の CSS の値に任せる（ベースの値で上書きしない）。
  // ガラス面の半透明の色は、ベースの地と浮き面から作る（Neutral の値のままだと色味が合わない）。
  function baseVars(baseId: string, theme: string, highContrast = false): Record<string, string> | null {
    const b = baseOf(baseId);
    if (b.id === BASES[0]!.id) return null;
    const v = theme === 'light' ? b.light : b.dark;
    const out = Object.fromEntries(Object.entries(v).map(([k, x]) => ['--' + k, x]));
    if (highContrast) {
      for (const k of ['fg', 'muted', 'line', 'control-line']) delete out[k];
      return out;
    }
    const rgb = (h: string): string => toRgb(h).map((x) => Math.round(x * 255)).join(' ');
    out['glass-bar'] = `rgb(${rgb(v.bg!)}/${theme === 'dark' ? '.86' : '.88'})`;
    out['glass'] = `rgb(${rgb(v.raise!)}/${theme === 'dark' ? '.94' : '.96'})`;
    return out;
  }
  const BASE_VARS = ['bg', 'surface', 'raise', 'line', 'canvas', 'fg', 'muted', 'control-line', 'glass-bar', 'glass'].map((k) => '--' + k);

  create = function (win: WinLike) {
    const media = win.matchMedia ? win.matchMedia('(prefers-color-scheme: light)') : { matches: false, addEventListener() {} };
    const contrastMedia = win.matchMedia ? win.matchMedia('(prefers-contrast: more)') : { matches: false, addEventListener() {} };
    const memory: Record<string, string> = {}; // 保存できない環境でも、開いている間は選んだものを保つ。
    const load = (key: string, ok: (v: string) => boolean, fallback: string): string => { if (key in memory) return memory[key]!; try { const v = win.localStorage?.getItem(key) ?? null; if (v !== null && ok(v)) return v; } catch (_) { /* 下へ */ } return fallback; };
    const save = (key: string, value: string): void => { memory[key] = value; try { win.localStorage?.setItem(key, value); } catch (_) { /* 覚えられなくても今回は切り替える */ } };
    const read = (): string => load(KEY, (v) => (CHOICES as string[]).includes(v), 'auto');
    const readAccent = (): string => load(ACCENT_KEY, (v) => PRESETS.some((p) => p.id === v) || !!hex(v), 'blue');
    const readBase = (): string => load(BASE_KEY, (v) => BASES.some((b) => b.id === v), BASES[0]!.id);
    const readContrast = (): string => load(CONTRAST_KEY, (v) => (CONTRAST as string[]).includes(v), 'auto');
    const contrastMode = (): 'normal' | 'more' => { const c = readContrast(); return c === 'auto' ? (contrastMedia.matches ? 'more' : 'normal') : c as 'normal' | 'more'; };
    function apply(): string {
      const choice = read(), el = win.document!.documentElement;
      el.dataset.themeMode = choice; // ボタンのdata-theme-choiceと名前を分ける（htmlが押したボタン扱いにならないように）
      el.dataset.theme = resolve(choice, media.matches);
      el.dataset.mode = el.dataset.theme; // 共有テーマの契約（data-mode）にも揃える
      el.dataset.contrast = contrastMode();
      const base = readBase(), hc = el.dataset.contrast === 'more', set = accentFor(readAccent(), el.dataset.theme!, base), vars = baseVars(base, el.dataset.theme!, hc) || {}, style = el.style;
      el.dataset.base = base;
      if (style) {
        for (const name of BASE_VARS) vars[name] ? style.setProperty(name, vars[name]!) : style.removeProperty(name);
        for (const [name, value] of [['--accent', set?.accent], ['--accent-ink', set?.ink], ['--accent-on', set?.on], ['--accent-soft', set?.soft]] as [string, string | undefined][]) value ? style.setProperty(name!, value) : style.removeProperty(name!);
      }
      return el.dataset.theme!;
    }
    function set(choice: string): string { if ((CHOICES as string[]).includes(choice)) save(KEY, choice); return apply(); }
    function setBase(id: string): string { if (BASES.some((b) => b.id === id)) save(BASE_KEY, id); return apply(); }
    function setAccent(choice: string): string { if (PRESETS.some((p) => p.id === choice) || hex(choice)) save(ACCENT_KEY, hex(choice) || choice); return apply(); }
    function setContrast(v: string): string { if ((CONTRAST as string[]).includes(v)) save(CONTRAST_KEY, v); return apply(); }
    media.addEventListener('change', apply);
    contrastMedia.addEventListener('change', () => { if (readContrast() === 'auto') apply(); });
    apply();
    return { read, set, readAccent, setAccent, readBase, setBase, readContrast, setContrast, contrast, contrastMode, apply, accentFor, derive, baseOf, CHOICES: CHOICES as string[], CONTRAST: CONTRAST as string[], PRESETS, BASES };
  };
  return { resolve, create, derive, accentSet, accentFor, baseVars, baseOf, groundFor, contrast, apca, CHOICES: CHOICES as string[], CONTRAST: CONTRAST as string[], PRESETS, BASES, GROUND, KEY, ACCENT_KEY, BASE_KEY, CONTRAST_KEY };
});
