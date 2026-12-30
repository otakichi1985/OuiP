// E2EのElectron側。Nodeの `e2e-images.ts` が実機データのコピーと準備を済ませてから起動する。
// ここはコピーを読み、実アプリで切り抜きと設定シートを操作して、画素と保存PNGを確かめる。
'use strict';
// 画面側（renderer/app.ts）の関数と状態。実行するのは文字列にして渡す関数の中なので、ここでは型だけ宣言する。
declare let page: string, kind: string, cur: string | null, cardSize: string;
declare const selectBookTab: (tab: string) => void;
declare const render: () => void;
declare const openEntry: (id: string) => void;
declare const ouip: { load(): Promise<{ entries: Record<string, unknown>[] }> };
declare const refresh: () => Promise<unknown>;

const { app, dialog, nativeImage, screen } = require('electron') as typeof import('electron');
const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const os: typeof import('node:os') = require('node:os');

type El = HTMLElement & { value: string; hidden: boolean; style: CSSStyleDeclaration; open: boolean; requestSubmit(): void; querySelector<E extends Element = HTMLElement>(s: string): E | null; click(): void };
type Ids = { cropId: string; sheetId: string; sheetName: string; realId: string | null };
type RGB = [number, number, number];
type CaptureResult = { step: string; [key: string]: unknown };
type NativeImageLike = ReturnType<typeof nativeImage.createFromPath>;

const root = process.env.OUIP_E2E_ROOT || fs.mkdtempSync(path.join(process.env.OUIP_TEST_TEMP_ROOT || os.tmpdir(), 'ouip-e2e-images-'));
fs.mkdirSync(root, { recursive: true });
const out = path.join(root, 'out');
const dataDir = path.join(root, 'data');
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', path.join(root, 'profile'));

let passes = 0, failures = 0;
const check = (ok: unknown, label: string): void => {
  if (ok) { passes++; console.log('E2E OK: ' + label); }
  else { failures++; console.error('E2E FAILED: ' + label); }
};
const RED: RGB = [220, 40, 40];
const BG: RGB = [18, 21, 28];
const isNear = (a: number[], b: number[], tolerance = 24): boolean => Math.abs(a[0]! - b[0]!) <= tolerance && Math.abs(a[1]! - b[1]!) <= tolerance && Math.abs(a[2]! - b[2]!) <= tolerance;
const sample = (image: NativeImageLike, x: number, y: number): number[] => {
  const size = image.getSize(), bitmap = image.toBitmap();
  const px = Math.min(size.width - 1, Math.max(0, Math.round(x))), py = Math.min(size.height - 1, Math.max(0, Math.round(y)));
  const i = (py * size.width + px) * 4;
  return [bitmap[i + 2]!, bitmap[i + 1]!, bitmap[i]!]; // BGRA
};

// 切り抜き画面を実画像で操作する。枠の計算と、保存された切り抜きを返す。
async function cropScenario(entryId: string): Promise<CaptureResult> {
  const $ = (id: string) => document.getElementById(id) as unknown as El;
  const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
  const result: CaptureResult = { step: 'start' };
  try {
    page = 'book'; kind = '人物'; selectBookTab('人物'); render();
    result.step = 'open entry';
    openEntry(entryId); await wait(500);
    result.step = 'open edit';
    document.querySelector<HTMLElement>('[data-edit]')!.click();
    result.step = 'open crop editor';
    document.querySelector<HTMLElement>('[data-edit-crops]')!.click();
  for (let i = 0; i < 60 && !$('viewer').querySelector<HTMLImageElement>('[data-crop-image]')?.naturalWidth; i++) await wait(100);
  await wait(400); // 画像の読み込み後に枠と境界線を描くまで待つ
  const stage = $('viewer').querySelector<HTMLElement>('[data-crop-stage]')!;
  const image = $('viewer').querySelector<HTMLImageElement>('[data-crop-image]')!;
  const bounds = $('viewer').querySelector<HTMLElement>('[data-crop-bounds]')!.getBoundingClientRect();
  const scale = Math.min(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight);
  result.stageImage = { stage: stage.clientHeight, image: image.getBoundingClientRect().height };
  result.bounds = { height: bounds.height, expected: image.naturalHeight * scale };
  {
    // 角を内側へ動かしても、反対側（左上）は動かない。
    const win = $('viewer').querySelector<HTMLElement>('[data-crop-window]')!;
    const handle = win.querySelector<HTMLElement>('[data-crop-handle="se"]')!;
    const beforeW = parseFloat(win.style.width), beforeLeft = parseFloat(win.style.left), beforeTop = parseFloat(win.style.top);
    handle.setPointerCapture = () => {};
    const r = win.getBoundingClientRect();
    handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.right, clientY: r.bottom, pointerId: 8, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { clientX: r.right - 30, clientY: r.bottom - 30, pointerId: 8, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, bubbles: true }));
    result.corner = { shrunk: parseFloat(win.style.width) < beforeW, left: parseFloat(win.style.left) - beforeLeft, top: parseFloat(win.style.top) - beforeTop };
  }
  {
    // 拡大率を変えても、枠の中心は動かない。
    const win = $('viewer').querySelector<HTMLElement>('[data-crop-window]')!;
    const zoom = $('viewer').querySelector<HTMLInputElement>('[data-crop-zoom]')!;
    zoom.value = '250'; zoom.dispatchEvent(new Event('input', { bubbles: true }));
    const before = win.getBoundingClientRect();
    zoom.value = '300'; zoom.dispatchEvent(new Event('input', { bubbles: true }));
    const after = win.getBoundingClientRect();
    result.zoom = { dx: (after.left + after.width / 2) - (before.left + before.width / 2), dy: (after.top + after.height / 2) - (before.top + before.height / 2) };
    zoom.value = '200'; zoom.dispatchEvent(new Event('input', { bubbles: true }));
  }
  {
    // 拡大したまま枠を左上へ寄せる。画像の左上（赤）だけが入る位置にする。
    const win = $('viewer').querySelector<HTMLElement>('[data-crop-window]')!;
    const box = stage.getBoundingClientRect();
    win.setPointerCapture = () => {};
    const r = win.getBoundingClientRect();
    win.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 9, bubbles: true }));
    win.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left - 500, clientY: box.top - 500, pointerId: 9, bubbles: true }));
    win.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, bubbles: true }));
  }
  document.querySelector<HTMLElement>('[data-crop-close]')!.click(); await wait(300);
  $('ef').requestSubmit();
  for (let i = 0; i < 60; i++) {
    const loaded = await ouip.load();
    const found = loaded.entries.find(entry => entry.id === entryId) as unknown as { crops?: { large?: unknown } } | undefined;
    result.saved = found?.crops?.large || null;
    if (result.saved) break;
    await wait(200);
  }
  return result;
  } catch (error) {
    return { ...result, error: String(error && ((error as Error).stack || error)) };
  }
}

// コピーした実データのキャラでも、切り抜き画面が同じ大きさで開けるかを見る。
// 下書きは保存せず、閉じる（コピーを変えない）。
async function realCropScenario(entryId: string): Promise<CaptureResult> {
  const $ = (id: string) => document.getElementById(id) as unknown as El;
  const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
  const result: CaptureResult = { step: 'start' };
  try {
    $('drawer').hidden = true; cur = null; page = 'book'; kind = '人物'; selectBookTab('人物'); render();
    result.step = 'open entry';
    openEntry(entryId); await wait(500);
    result.step = 'open edit';
    document.querySelector<HTMLElement>('[data-edit]')!.click();
    result.step = 'open crop editor';
    document.querySelector<HTMLElement>('[data-edit-crops]')!.click();
    for (let i = 0; i < 80 && !$('viewer').querySelector<HTMLImageElement>('[data-crop-image]')?.naturalWidth; i++) await wait(100);
    await wait(400);
    const stage = $('viewer').querySelector<HTMLElement>('[data-crop-stage]')!;
    const image = $('viewer').querySelector<HTMLImageElement>('[data-crop-image]')!;
    const bounds = $('viewer').querySelector<HTMLElement>('[data-crop-bounds]')?.getBoundingClientRect();
    const scale = image && stage ? Math.min(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight) : 0;
    result.image = { width: image?.naturalWidth || 0, height: image?.naturalHeight || 0 };
    result.stageImage = { stage: stage?.clientHeight || 0, image: image?.getBoundingClientRect().height || 0 };
    result.bounds = { height: bounds?.height || 0, expected: (image?.naturalHeight || 0) * scale };
    {
      // 実画像でも、拡大率を変えて枠の中心が動かない。
      const win = $('viewer').querySelector<HTMLElement>('[data-crop-window]')!;
      const zoom = $('viewer').querySelector<HTMLInputElement>('[data-crop-zoom]')!;
      zoom.value = '150'; zoom.dispatchEvent(new Event('input', { bubbles: true }));
      const before = win.getBoundingClientRect();
      zoom.value = '200'; zoom.dispatchEvent(new Event('input', { bubbles: true }));
      const after = win.getBoundingClientRect();
      result.zoom = { dx: (after.left + after.width / 2) - (before.left + before.width / 2), dy: (after.top + after.height / 2) - (before.top + before.height / 2) };
    }
    result.step = 'close';
    document.querySelector<HTMLElement>('[data-crop-close]')!.click(); await wait(300);
    document.querySelector<HTMLElement>('#drawer .editor-actions [data-entry]')?.click(); await wait(300);
    document.querySelector<HTMLElement>('#drawer .editor-toolbar [data-close]')?.click(); await wait(200);
    return result;
  } catch (error) {
    return { ...result, error: String(error && ((error as Error).stack || error)) };
  }
}

// 大カードを描き、画像の枠の位置を返す。
async function cardRect(entryId: string): Promise<{ x: number; y: number; width: number; height: number; style: string }> {
  const $ = (id: string) => document.getElementById(id) as unknown as El;
  const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
  $('drawer').hidden = true; cur = null; page = 'book'; kind = '人物'; selectBookTab('人物'); render(); scrollTo(0, 0);
  try { localStorage.setItem('ouip.cardSize.人物', 'large'); } catch (_) {}
  cardSize = 'large'; render(); scrollTo(0, 0);
  const image = document.querySelector<HTMLImageElement>(`[data-entry="${entryId}"] .face img`);
  for (let i = 0; i < 60 && (!image || !image.naturalWidth); i++) await wait(100);
  const face = document.querySelector<HTMLElement>(`[data-entry="${entryId}"] .face`)!;
  face.scrollIntoView({ block: 'center' });
  await wait(150);
  const r = face.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height, style: image?.getAttribute('style') || '' };
}

// 設定シートの見本を作り、保存まで進む。
async function sheetScenario(entryId: string): Promise<{ preview: { width: number; height: number; status: string }; toast: string; error: string }> {
  const $ = (id: string) => document.getElementById(id) as unknown as El;
  const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
  $('drawer').hidden = true; cur = null; page = 'book'; kind = '人物'; selectBookTab('人物'); render();
  $('share-menu').open = true;
  $('image-export-btn').click();
  await wait(300);
  document.querySelector<HTMLElement>(`[data-share-person="${entryId}"]`)!.click();
  const image = () => document.querySelector<HTMLImageElement>('#sheet-pages img');
  for (let i = 0; i < 160 && !image()?.naturalWidth; i++) await wait(250);
  const preview = { width: image()?.naturalWidth || 0, height: image()?.naturalHeight || 0, status: $('sheet-status')?.textContent || '' };
  $('sheet-form').requestSubmit();
  let toast = '', error = '';
  for (let i = 0; i < 240; i++) {
    toast = $('toast')?.textContent || '';
    error = document.querySelector<HTMLElement>('#sheet-form [role="alert"]')?.textContent || '';
    if (toast.includes('書き出しました') || error) break;
    await wait(250);
  }
  return { preview, toast, error };
}

// 概要スライドの見本を作り、フォルダーへの連番 PNG 書き出しまで進む。
async function slideScenario(): Promise<{ preview: { width: number; height: number; countText: string; statusText: string; appError: string }; toast: string; error: string }> {
  const $ = (id: string) => document.getElementById(id) as unknown as El;
  const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
  $('drawer').hidden = true; cur = null; page = 'world'; render();
  $('share-menu').open = true;
  $('slide-export-btn').click();
  const image = () => document.querySelector<HTMLImageElement>('#slide-stage .slide-preview-img');
  for (let i = 0; i < 160 && !image()?.naturalWidth; i++) {
    if ($('slide-count-pill')?.textContent === '作成失敗' || !$('app-error')?.hidden) break;
    await wait(250);
  }
  const preview = {
    width: image()?.naturalWidth || 0,
    height: image()?.naturalHeight || 0,
    countText: $('slide-count-pill')?.textContent || '',
    statusText: $('slide-status-text')?.textContent || '',
    appError: $('app-error')?.hidden ? '' : ($('app-error-text')?.textContent || ''),
  };
  let toast = '', error = '';
  if (preview.width) {
    $('slide-export-form').requestSubmit();
    for (let i = 0; i < 240; i++) {
      toast = $('toast')?.textContent || '';
      error = document.querySelector<HTMLElement>('#slide-export-form [role="alert"]')?.textContent || '';
      if (toast.includes('連番 PNG を書き出しました') || error || $('slide-count-pill')?.textContent === '書き出し失敗') break;
      await wait(250);
    }
  }
  return { preview, toast, error };
}

let driver: import('electron').BrowserWindow | null = null;
const shownWindows: { id: number; title: string; visible: boolean; bounds: import('electron').Rectangle }[] = [];
app.on('browser-window-created', (_event, win) => {
  win.on('show', () => {
    if (win.isDestroyed()) return;
    try { shownWindows.push({ id: win.id, title: win.getTitle(), visible: win.isVisible(), bounds: win.getBounds() }); } catch (_) {}
  });
  if (driver) return;
  driver = win;
});

async function run(win: import('electron').BrowserWindow, ids: Ids): Promise<void> {
  const js = (code: string): Promise<unknown> => win.webContents.executeJavaScript(code) as Promise<unknown>;
  if (win.webContents.isLoading()) await new Promise<void>(resolve => win.webContents.once('did-finish-load', resolve));
  win.setContentSize(1280, 900);
  win.webContents.setBackgroundThrottling(false);
  // 試験所有のウィンドウ。描画は止めない。OUIP_UI_AT=x,y があればそこへ（おたきちが主モニター・液タブを使っているとき）。
  const at = (process.env.OUIP_UI_AT || '').split(',').map(Number);
  const display = screen.getPrimaryDisplay();
  if (at.length === 2 && at.every(Number.isFinite)) win.setPosition(at[0]!, at[1]!);
  else win.setPosition(display.bounds.x, display.bounds.y + display.bounds.height + 100);
  win.setFocusable(false);
  win.showInactive();
  await new Promise<void>(resolve => setTimeout(resolve, 1500));
  await js('refresh()');
  await new Promise<void>(resolve => setTimeout(resolve, 300));

  const crop = await js(`(${cropScenario.toString()})(${JSON.stringify(ids.cropId)})`) as unknown as CaptureResult & { error?: string; stageImage?: { stage: number; image: number }; bounds?: { height: number; expected: number }; corner?: { shrunk: boolean; left: number; top: number }; zoom?: { dx: number; dy: number }; saved?: { zoom: number; x: number; y: number } };
  if (crop.error) throw new Error('切り抜き画面: ' + crop.step + ': ' + crop.error);
  check(crop.stageImage && Math.abs(crop.stageImage.stage - crop.stageImage.image) <= 1, '切り抜き画面の画像がステージの大きさ');
  check(crop.bounds && Math.abs(crop.bounds.height - crop.bounds.expected) <= 1.5, '切り抜きの境界線が表示中の画像と一致');
  check(crop.corner?.shrunk, '角を動かすと枠が小さくなる');
  check(crop.corner && Math.abs(crop.corner.left) <= 1 && Math.abs(crop.corner.top) <= 1, '角を動かしても反対の角が動かない');
  check(crop.zoom && Math.abs(crop.zoom.dx) <= 1 && Math.abs(crop.zoom.dy) <= 1, '拡大しても枠の中心が動かない');
  check(crop.saved && Math.abs(crop.saved.zoom - 2) < 0.01 && crop.saved.x < 1 && crop.saved.y < 1, '拡大して左上へ寄せた切り抜きが保存される');

  const card = await js(`(${cardRect.toString()})(${JSON.stringify(ids.cropId)})`) as unknown as { x: number; y: number; width: number; height: number; style: string };
  check(card.width > 0 && card.height > 0, '大カードの画像枠が表示される');
  const cardShot = await win.webContents.capturePage({ x: Math.round(card.x), y: Math.round(card.y), width: Math.round(card.width), height: Math.round(card.height) });
  const points = [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].map(([fx, fy]) => sample(cardShot, cardShot.getSize().width * fx!, cardShot.getSize().height * fy!));
  check(points.every(color => isNear(color, RED)), '大カードに画像の左上（赤）だけが出る');

  if (ids.realId) {
    const real = await js(`(${realCropScenario.toString()})(${JSON.stringify(ids.realId)})`) as unknown as CaptureResult & { error?: string; image: { width: number; height: number }; stageImage: { stage: number; image: number }; bounds: { height: number; expected: number }; zoom?: { dx: number; dy: number } };
    if (real.error) throw new Error('実データの切り抜き画面: ' + real.step + ': ' + real.error);
    check(real.image.width > 0 && real.image.height > 0, `実データ（${ids.sheetName}）の絵が切り抜き画面に表示される（${real.image.width}×${real.image.height}）`);
    check(Math.abs(real.stageImage.stage - real.stageImage.image) <= 1, '実データでも切り抜き画面の画像がステージの大きさ');
    check(Math.abs(real.bounds.height - real.bounds.expected) <= 1.5, '実データでも切り抜きの境界線が表示中の画像と一致');
    check(real.zoom && Math.abs(real.zoom.dx) <= 1 && Math.abs(real.zoom.dy) <= 1, '実データでも拡大で枠の中心が動かない');
  }

  const sheet = await js(`(${sheetScenario.toString()})(${JSON.stringify(ids.sheetId)})`) as unknown as { preview: { width: number; height: number; status: string }; toast: string; error: string };
  check(sheet.preview.width === 1080 && sheet.preview.height === 1080, '設定シートの見本が1080角');
  check(sheet.toast.includes('書き出しました') && !sheet.error, `設定シートを保存できる（${ids.sheetName}）`);

  const files = fs.readdirSync(out).filter(name => name.endsWith('.png'))
    .sort((a, b) => (Number((a.match(/-(\d+)\.png$/) || [])[1]) || 1) - (Number((b.match(/-(\d+)\.png$/) || [])[1]) || 1));
  check(files.length >= 2, `長い文章の設定シートが複数ページになる（${files.length}枚）`);
  const pages = files.map(name => nativeImage.createFromPath(path.join(out, name)));
  check(pages.every(image => image.getSize().width === 1080 && image.getSize().height === 1080), '保存した各ページが1080角');
  check(pages.length && [[100, 70], [300, 70], [100, 300]].every(([x, y]) => !isNear(sample(pages[0]!, x!, y!), BG, 6)), '保存した1枚目の上部に絵がある（空白でない）');

  // 概要スライド（連番 PNG）の実データ E2E
  const slideOut = path.join(root, 'slides-out');
  fs.mkdirSync(slideOut, { recursive: true });
  const prevOpen = dialog.showOpenDialog;
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [slideOut] });
  let slides: { preview: { width: number; height: number; countText: string; statusText: string; appError: string }; toast: string; error: string };
  try {
    slides = await js(`(${slideScenario.toString()})()`) as unknown as typeof slides;
  } finally {
    dialog.showOpenDialog = prevOpen;
  }
  check(slides.preview.width === 1080 && slides.preview.height === 1350, `概要スライドの見本が1080×1350 (${slides.preview.countText}: ${slides.preview.statusText} ${slides.preview.appError})`);
  check(slides.toast.includes('連番 PNG を書き出しました') && !slides.error, '概要スライドを保存できる');
  const slideDirs = fs.readdirSync(slideOut).filter(n => fs.statSync(path.join(slideOut, n)).isDirectory());
  check(slideDirs.length === 1, `概要スライド用のフォルダーが作られる（${slideDirs[0] || 'なし'}）`);
  const slideFiles = slideDirs.length
    ? fs.readdirSync(path.join(slideOut, slideDirs[0]!)).filter(n => n.endsWith('.png')).sort()
    : [];
  check(slideFiles.length >= 2, `概要スライドが複数枚書き出される（${slideFiles.length}枚）`);
  const slideImages = slideFiles.map(n => nativeImage.createFromPath(path.join(slideOut, slideDirs[0]!, n)));
  check(slideImages.every(img => img.getSize().width === 1080 && img.getSize().height === 1350), '概要スライドの全ページが1080×1350');
  const SLIDE_BG: RGB = [36, 28, 21];
  const slideSamples = slideImages.length ? [[120, 60], [260, 110], [920, 80], [300, 300], [540, 420], [540, 750], [300, 1050]].filter(([x, y]) => !isNear(sample(slideImages[0]!, x!, y!), SLIDE_BG, 6)) : [];
  check(slideSamples.length >= 3, `概要スライド1枚目が空白でない（非背景点 ${slideSamples.length}/7）`);

  // 見本も保存も、ウィンドウを出さずに撮る（2026-10-27）。試験のウィンドウのほかに何も表示されない。
  const others = shownWindows.filter(item => item.id !== win.id);
  check(!others.length, `画像の書き出しで、ほかのウィンドウが表示されない（${others.map(item => item.title).join('、') || 'なし'}）`);
}

// 保存ダイアログは模擬。設定シートのPNGだけを一時フォルダーへ書く。
dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(out, '設定シート.png') });
dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });

// データはNode側（e2e-images.ts）が実機データのコピーとして用意済み。ここでは読むだけ。
const ids = JSON.parse(fs.readFileSync(path.join(root, 'ids.json'), 'utf8')) as unknown as Ids;
// main.ts は --data= で保存先を差し替える。渡さないと利用者の通常データを開いてしまう。
process.argv.push('--data=' + dataDir);
require('../main.ts');
const timer = setInterval(async () => {
  if (!driver) return;
  clearInterval(timer);
  try {
    await run(driver, ids);
  } catch (error) {
    failures++;
    console.error('E2E FAILED: ' + ((error as Error).stack || error));
  }
  console.log(`E2E SUMMARY: pass=${passes} fail=${failures}`);
  try { driver.destroy(); } catch (_) {}
  app.exit(failures ? 1 : 0);
}, 250);
setTimeout(() => { console.error('E2E TIMEOUT'); app.exit(2); }, 180000);
