"use strict";
export type {};
import type { BrowserWindow as BrowserWindowType, IpcMainInvokeEvent, NativeImage, OpenDialogOptions, SaveDialogOptions, WebContents } from "electron";
// OuiP の入れ物。常駐しない: ウィンドウを閉じたら終わる。多重起動はせず、起動済みなら前に出す。
const electron: typeof import("electron") = require("electron");
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, nativeImage, nativeTheme } = electron;
const path: typeof import("node:path") = require("node:path");
const fs: typeof import("node:fs") = require("node:fs");
const crypto: typeof import("node:crypto") = require("node:crypto");
const { pathToFileURL } = require("node:url") as typeof import("node:url");
const { stripTypeScriptTypes } = require("node:module") as typeof import("node:module");
import type { StoreApi as StoreType, HistoryApi as HistoryType, UpdaterApi as UpdaterType } from "./types/lib-api.ts";
const { Store } = require("./lib/store.ts") as { Store: new (dir: string) => StoreType };
const { History } = require("./lib/history.ts") as { History: new (dir: string) => HistoryType };
const AppIcon = require("./lib/app-icon.ts") as { pngBuffer(size?: number): Buffer };

// データの場所: 既定は「ドキュメント\OuiP」。--data=<フォルダー> で差し替え（試験用）
const dataArg = process.argv.find((a) => a.startsWith("--data="));
const shotArg = process.argv.find((a) => a.startsWith("--shot="));
const dev = process.argv.includes("--dev");
// 通常版とは起動枠とChromiumの保存領域を分ける。
if (dev) app.setPath("userData", path.join(app.getPath("appData"), "OuiP-dev"));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win: BrowserWindowType | null = null;
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  // 画面の HTML・CSS・画像・.ts を配る。.ts は型だけを空白へ置き換えて返す（行と桁がずれず、ブラウザーのエラー位置が使える）。
  protocol.registerSchemesAsPrivileged([
    { scheme: "ouip-data", privileges: { standard: true, secure: true, supportFetchAPI: true } },
    { scheme: "ouip-app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);

  app.whenReady().then(async () => {
    const { ensureFixture, devDirectory, ensureMigrationSample } = require('./lib/dev-fixture.ts') as {
      ensureFixture(dir: string): Promise<boolean>;
      devDirectory(opts: { documents: string; dev?: boolean; explicit?: string; selection?: string }): string;
      ensureMigrationSample(dir: string, opts?: { reset?: boolean }): Promise<boolean>;
    };
    const selectionFile = path.join(app.getPath('userData'), 'dev-dataset.json');
    let selection = 'fixture';
    if (dev && !dataArg) {
      try {
        const saved: unknown = JSON.parse(await fs.promises.readFile(selectionFile, 'utf8'));
        const savedSelection = (saved as { selection?: unknown }).selection;
        if (savedSelection === 'personal' || savedSelection === 'migration') selection = savedSelection;
      } catch(error) { if((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    const dir = devDirectory({documents:app.getPath('documents'),dev,explicit:dataArg?.slice(7),selection});
    if (dev && !dataArg && selection === 'fixture') await ensureFixture(dir);
    if (dev && !dataArg && selection === 'migration') await ensureMigrationSample(dir);
    const store = new Store(dir);
    const hist = new History(dir);
    await store.init();
    await hist.init();
    if (!(await hist.head())) await hist.save("はじめ");

    // 地図の背景などデータのフォルダー内の画像だけを見せる
    protocol.handle("ouip-data", (req: Request) => {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "");
      const abs = path.resolve(dir, rel);
      if (!abs.startsWith(path.resolve(dir, "assets") + path.sep)) return new Response("forbidden", { status: 403 });
      return net.fetch(pathToFileURL(abs).toString());
    });
    // 画面（renderer）のファイルを配る。.ts は型を取り除いてから渡す。
    const rendererDir = path.join(__dirname, "renderer");
    const MIME: Record<string, string> = {
      ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
      ".ts": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
      ".webp": "image/webp", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
    };
    protocol.handle("ouip-app", (req: Request) => {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "");
      const abs = path.resolve(rendererDir, rel);
      if (abs !== rendererDir && !abs.startsWith(rendererDir + path.sep)) return new Response("forbidden", { status: 403 });
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return new Response("not found", { status: 404 });
      const ext = path.extname(abs).toLowerCase();
      const type = MIME[ext] ?? "application/octet-stream";
      if (ext === ".ts") {
        try { const body = stripTypeScriptTypes(fs.readFileSync(abs, "utf8")); return new Response(body, { headers: { "content-type": type, "cache-control": "no-store" } }); }
        catch (error) { console.error(`[main] strip failed: ${rel}: ${(error as Error).message}`); return new Response(`throw new Error(${JSON.stringify("TypeScript を読めません: " + rel + ": " + (error as Error).message)});`, { status: 200, headers: { "content-type": "text/javascript; charset=utf-8" } }); }
      }
      return new Response(fs.readFileSync(abs), { headers: { "content-type": type, "cache-control": "no-store" } });
    });

    const h = (name: string, fn: (...args: unknown[]) => unknown): void => { ipcMain.handle(name, (_ev: IpcMainInvokeEvent, ...args: unknown[]) => fn(...args)); };
    // 一時JSONのrenameと履歴の走査を競合させず、同じ時点の表示を返す。
    h("load", () => store.serial(async () => ({ ...(await store.load()), dataDir: dir, changes: (await hist.changes()).length })));
    h("updateWorld", (p) => store.updateWorld(p as Record<string, unknown>));
    h("saveEntry", (e) => store.saveEntry(e as Record<string, unknown>));
    h("saveAttribute", (a) => store.saveAttribute(a as Record<string, unknown>));
    h("saveAttributes", (l) => store.saveAttributes(l));
    h("deleteAttribute", (id) => store.deleteAttribute(id));
    h("mergeAttribute", (s, t) => store.mergeAttribute(s, t));
    h("saveAttributeViews", (l) => store.saveAttributeViews(l));
    h("moveEntry", (id, which, pos) => store.moveEntry(String(id), String(which), pos));
    h("deleteEntry", (id) => store.deleteEntry(String(id)));
    h("saveStory", (story) => store.saveStory(story));
    h("deleteStory", (id) => store.deleteStory(String(id)));
    h("reorderStories", (order) => store.reorderStories(order));
    h("saveRelations", (l) => store.saveRelations(l as Record<string, unknown>[] | undefined));
    h("saveBoard", (b) => store.saveBoard(b as { items?: Record<string, unknown>[]; links?: Record<string, unknown>[] }));
    const { BoardShare, LIMITS } = require('./lib/board-share.ts') as {
      BoardShare: new (opts: { store: StoreType; dir: string; nativeImage: unknown }) => {
        exportPayload(selected: unknown, info: { kept?: number }): Promise<Record<string, unknown>>;
        preview(payload: unknown): Promise<{ board: unknown; entries: (Record<string, unknown> & { id: string; kind: string; name: string; duplicate: boolean })[]; images: { path: string; dataURL: string }[] }>;
        importPayload(payload: unknown, opts: { choices?: Record<string, unknown>; place?: string | null }): Promise<unknown>;
      };
      LIMITS: { json: number };
    };
    const boardShare = new BoardShare({ store, dir, nativeImage });
    const { SiteExport } = require('./lib/site-export.ts') as {
      SiteExport: new (opts: { store: StoreType; dir: string; nativeImage: unknown }) => {
        build(selection: unknown, info: { kept?: number; skipped?: unknown[]; bytes?: number; warn?: boolean }, onProgress: (p: { phase: string; done: number; total: number }) => void): Promise<string>;
        write(file: string, html: string): Promise<{ saved: true }>;
      };
    };
    const siteExport = new SiteExport({store,dir,nativeImage});
    h('exportSite', async selection => {
      const info: { kept?: number; skipped?: unknown[]; bytes?: number; warn?: boolean } = {}, html = await siteExport.build(selection, info, progress => {
        if (win && !win.isDestroyed()) win.webContents.send('export-progress', progress);
      });
      if (info.warn) {
        const answer = await dialog.showMessageBox(win!, {
          type: 'warning', title: '書き出しサイズの確認', message: `書き出すHTMLは約${Math.ceil((info.bytes ?? 0) / 1024 / 1024)}MBになります。`,
          detail: '画像を多く含むため、閲覧する端末によっては開くのに時間がかかる場合があります。書き出しますか。',
          buttons: ['書き出す', 'やめる'], defaultId: 0, cancelId: 1,
        });
        if (answer.response !== 0) return null;
      }
      const r = await dialog.showSaveDialog(win!, {title:'閲覧用ページ（HTML）を書き出す', defaultPath:'OuiP-閲覧用.html', filters:[{name:'閲覧専用HTML',extensions:['html']}]});
      if(r.canceled || !r.filePath) return null;
      return { ...(await siteExport.write(r.filePath,html)), kept: info.kept || 0, skipped: info.skipped || [], bytes: info.bytes, warn: !!info.warn };
    });
    // キャラの画像の書き出し（SNS向け）。画面からはキャラのIDと選んだ項目だけを受け取る。
    const { SheetExport } = require('./lib/sheet-export.ts') as {
      SheetExport: new (opts: { store: StoreType; dir: string; electron: Record<string, unknown> }) => {
        defaults(id: string): Promise<unknown>;
        render(id: string, options: unknown): Promise<{ pngs: Buffer[]; overflow?: number; skipped?: unknown[]; model: { name: string } }>;
        save(file: string, pngs: Buffer[]): Promise<Record<string, unknown>>;
      };
    };
    const sheetExport = new SheetExport({ store, dir, electron: { BrowserWindow, nativeImage, screen: electron.screen } });
    h('sheetDefaults', (id) => sheetExport.defaults(String(id)));
    h('previewSheet', async (id, options) => {
      const r = await sheetExport.render(String(id), options);
      return { pages: r.pngs.map(png => 'data:image/png;base64,' + png.toString('base64')), sizes: r.pngs.map(png => png.length), overflow: r.overflow, skipped: r.skipped || [] };
    });
    h('exportSheet', async (id, options) => {
      const r = await sheetExport.render(String(id), options);
      const safe = r.model.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 60) || 'キャラ';
      const d = await dialog.showSaveDialog(win!, { title: '画像を保存', defaultPath: safe + '-画像.png', filters: [{ name: 'PNG画像', extensions: ['png'] }] });
      if (d.canceled || !d.filePath) return null;
      return { ...(await sheetExport.save(d.filePath, r.pngs)), pages: r.pngs.length, overflow: r.overflow, skipped: r.skipped || [] };
    });
    const { SlideExport } = require('./lib/slide-export.ts') as {
      SlideExport: new (opts: { store: StoreType; dir: string; electron: Record<string, unknown> }) => {
        defaults(): Promise<unknown>;
        render(options: unknown, onProgress?: (p: { phase: string; done: number; total: number }) => void): Promise<{ model: { chapterCounts: unknown; world: string }; pngs: Buffer[]; sizes: number[]; slides: { pageNo?: number; chapKey: string; chapLabel: string; title: string }[]; overflow: number; skipped?: unknown[]; over20: boolean; overX: number }>;
        checkDestination(dir: string): Promise<unknown>;
        save(parent: string, pngs: Buffer[], slides: { pageNo?: number; chapKey: string; chapLabel: string; title: string }[], world: string): Promise<Record<string, unknown>>;
      };
    };
    const slideExport = new SlideExport({ store, dir, electron: { BrowserWindow, nativeImage, screen: electron.screen } });
    h('slideDefaults', () => slideExport.defaults());
    h('previewSlides', async (options) => {
      const r = await slideExport.render(options, progress => {
        if (win && !win.isDestroyed()) win.webContents.send('export-progress', progress);
      });
      return {
        pages: r.pngs.map(png => 'data:image/png;base64,' + png.toString('base64')),
        sizes: r.sizes,
        slides: r.slides,
        chapterCounts: r.model.chapterCounts,
        overflow: r.overflow,
        skipped: r.skipped || [],
        over20: r.over20,
        overX: r.overX,
      };
    });
    h('exportSlides', async (options) => {
      const d = await dialog.showOpenDialog(win!, { title: '概要スライドの保存先フォルダーを選ぶ', properties: ['openDirectory', 'createDirectory'] });
      if (d.canceled || !d.filePaths[0]) return null;
      await slideExport.checkDestination(d.filePaths[0]);
      const r = await slideExport.render(options, progress => {
        if (win && !win.isDestroyed()) win.webContents.send('export-progress', progress);
      });
      if (!r.pngs.length) return null;
      return {
        ...(await slideExport.save(d.filePaths[0], r.pngs, r.slides, r.model.world)),
        pages: r.pngs.length,
        overflow: r.overflow,
        skipped: r.skipped || [],
      };
    });
    h('exportBoardFile', async () => {
      const info: { kept?: number } = {}, payload = await boardShare.exportPayload(undefined, info);
      const r = await dialog.showSaveDialog(win!, { title: 'ボードを書き出す', defaultPath: 'OuiP-board.ouip-board', filters: [{ name: 'OuiP ボード', extensions: ['ouip-board'] }] });
      if (r.canceled || !r.filePath) return null;
      if (path.resolve(r.filePath).startsWith(dir + path.sep)) throw Error('創作データのフォルダー外へ書き出してください');
      await fs.promises.writeFile(r.filePath, JSON.stringify(payload));
      return { saved: true, kept: info.kept || 0 };
    });
    // 受け取ったファイルは、まず見るだけで開く。選んだ分だけを後でimportBoardSelectionで書く。
    let pendingBoard: { token: string; bytes: Buffer } | null = null;
    h('openBoardFile', async () => {
      const r = await dialog.showOpenDialog(win!, { title: 'ボードを読み込む', properties: ['openFile'], filters: [{ name: 'OuiP ボード', extensions: ['ouip-board'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      const handle = await fs.promises.open(r.filePaths[0], 'r');
      let bytes: Buffer;
      try {
        if ((await handle.stat()).size > LIMITS.json) throw Error('ボードのファイルは30MB以下にしてください');
        bytes = Buffer.alloc(LIMITS.json + 1);
        let used = 0, count: number;
        while (used < bytes.length && (count = (await handle.read(bytes, used, bytes.length-used)).bytesRead)) used += count;
        if (used > LIMITS.json) throw Error('ボードのファイルは30MB以下にしてください');
        bytes = bytes.subarray(0, used);
      } finally { await handle.close(); }
      const token = crypto.randomUUID();
      const preview = await boardShare.preview(bytes);
      pendingBoard = { token, bytes };
      return { token, fileName: path.basename(r.filePaths[0]), ...preview };
    });
    h('importBoardSelection', async (token, choices) => {
      if (!pendingBoard || pendingBoard.token !== token) throw Error('ボードのファイルを開き直してください');
      const { bytes } = pendingBoard;
      const result = await boardShare.importPayload(bytes, { choices: choices as Record<string, unknown>, place: 'right' });
      pendingBoard = null;
      return result;
    });
    h('closeBoardFile', (token) => { if (pendingBoard?.token === token) pendingBoard = null; return true; });
    h('saveBoardPNG', async bytes => {
      if (!(bytes instanceof Uint8Array) || bytes.length > 30*1024*1024) throw Error('画像の大きさが不正です');
      const buffer = Buffer.from(bytes), image = nativeImage.createFromBuffer(buffer), size = image.getSize();
      if (!buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || image.isEmpty() || size.width*size.height > 16000000) throw Error('PNG画像の大きさが不正です');
      const r = await dialog.showSaveDialog(win!, { title: 'ボードを画像に保存', defaultPath: 'OuiP-board.png', filters: [{ name: 'PNG画像', extensions: ['png'] }] });
      if (r.canceled || !r.filePath) return null;
      if (path.resolve(r.filePath).startsWith(dir + path.sep)) throw Error('創作データのフォルダー外へ書き出してください');
      await fs.promises.writeFile(r.filePath, buffer);
      return { saved: true };
    });
    h("saveDiagram", (type, d) => store.saveDiagram(type as "maps" | "graphs", d as Record<string, unknown>));
    h("readImage", (rel) => {
      const abs = path.resolve(dir, String(rel));
      if (!abs.startsWith(path.resolve(dir,"assets") + path.sep) || !/\.(png|jpg|jpeg|webp)$/i.test(abs)) throw new Error("画像の場所が不正");
      if (fs.statSync(abs).size > 20 * 1024 * 1024) throw new Error("画像は20MB以下にしてください");
      const type = path.extname(abs).slice(1).replace("jpg","jpeg");
      return `data:image/${type};base64,${fs.readFileSync(abs).toString("base64")}`;
    });
    h("deleteDiagram", (type, id) => store.deleteDiagram(type as "maps" | "graphs", String(id)));
    h("importEditedImage", (bytes) => {
      if (!(bytes instanceof Uint8Array) || bytes.length > 20 * 1024 * 1024) throw new Error("画像は20MB以下にしてください");
      const image = nativeImage.createFromBuffer(Buffer.from(bytes));
      const size = image.getSize();
      if (image.isEmpty() || size.width * size.height > 16000000) throw new Error("画像の大きさが不正");
      return store.importEditedImage(bytes);
    });
    h("changes", () => store.serial(() => hist.changes()));
    h("save", (msg) => store.serial(() => hist.save(String(msg))));
    // ステータスの移行。書き換える前に今の状態を履歴に残す（未保存の変更があれば「ステータス移行の前」として保存。なければ直前の保存が移行前の状態）。
    h("migrateStatus", async (plan) => {
      const before = await store.serial(() => hist.save("ステータス移行の前"));
      const result = await store.migrateStatus(plan);
      return { ...result, checkpoint: before ? "saved" : "head" };
    });
    h("log", () => hist.log());
    h("diffFiles", (oid) => hist.diffFiles(String(oid)));
    h("readAt", (oid, f) => hist.readAt(String(oid), String(f)));
    h("restore", (oid, label) =>
      store.serial(async () => {
        // 保存していない変更は、戻す前に時点として残す（消さない）
        await hist.save("戻す前の自動保存");
        return hist.restore(String(oid), String(label));
      })
    );
    h("pickMapImage", async () => {
      const r = await dialog.showOpenDialog(win!, { title: "地図の画像", properties: ["openFile"], filters: [{ name: "画像", extensions: ["png", "jpg", "jpeg"] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      checkImageFile(r.filePaths[0]);
      return store.importMapImage(r.filePaths[0]);
    });
    h("openDataDir", () => shell.openPath(dir));
    function checkImageFile(src: string): void {
      if (fs.statSync(src).size > 20 * 1024 * 1024) throw new Error("画像は20MB以下にしてください");
      if (nativeImage.createFromPath(src).isEmpty()) throw new Error("画像を読み込めませんでした");
    }
    const pickImage = async (): Promise<string | null> => {
      const r = await dialog.showOpenDialog(win!, { title: "画像を選ぶ", properties: ["openFile"], filters: [{ name: "画像", extensions: ["png", "jpg", "jpeg"] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      const src = r.filePaths[0];
      checkImageFile(src);
      return store.importImage(src);
    };
    h("pickCharacterImage", pickImage);
    h("pickImage", pickImage);
    h("devMode", () => dev);
    // 検証用データを最初の状態に戻す（検証用の印があるフォルダーだけ）。
    h('devResetSample', async () => {
      if (!dev || dataArg || selection !== 'migration') throw Error('検証用データを開いているときだけ作り直せます');
      const rebuilt = await store.serial(() => ensureMigrationSample(dir, { reset: true }));
      if (!rebuilt) throw Error('検証用の印がないフォルダーなので作り直しません');
      return true; // 画面の読み直しは画面側で行う
    });
    h('devDataInfo', () => ({available:dev && !dataArg,current:dataArg?'explicit':selection}));
    h('devDataSelection', async value => {
      if (!dev || dataArg) throw Error('通常の開発版でのみ変更できます');
      if (!['fixture','personal','migration'].includes(String(value))) throw Error('データを選択してください');
      const { writeJson } = require('./lib/store.ts') as { writeJson(file: string, data: unknown): Promise<void> };
      await writeJson(selectionFile,{selection:value});
      return value;
    });
    const { Updater } = require("./lib/updater.ts") as { Updater: new (opts: { root: string; cache: string; current: string; supported: boolean }) => UpdaterType };
    const runtimeRoot = path.dirname(process.execPath);
    let packaged = false;
    try { const m: unknown = JSON.parse(fs.readFileSync(path.join(runtimeRoot, ".ouip-package.json"), "utf8")); const info = m as { product?: string; version?: string }; packaged = info.product === "OuiP" && info.version === app.getVersion(); } catch { /* 配布版でない */ }
    const updater = new Updater({ root: runtimeRoot, cache: path.join(app.getPath("userData"), "updates"), current: app.getVersion(), supported: packaged && !dev && !dataArg && process.platform === "win32" && process.arch === "x64" });
    h("updateInfo", () => updater.info());
    // One lookup per app process, including renderer reloads. Unsupported modes
    // return locally and never contact GitHub.
    let startupUpdate: Promise<unknown> | undefined;
    h("startupUpdate", () => startupUpdate ||= updater.check().then((info: unknown) => info, (error: unknown) => ({ current: app.getVersion(), supported: updater.supported, kind: "error", error: String((error as Error).message || error) })));
    h("checkUpdate", () => updater.check());
    h("downloadUpdate", () => updater.download());
    h("applyUpdate", async (rollback = false) => {
      if (typeof rollback !== "boolean") throw Error("更新操作が不正です");
      await store.serial(() => hist.save(rollback ? "旧版へ戻す前の保存" : "更新前の保存"));
      // データ形式が変わる更新にも備え、アプリの履歴とは別に一式を退避。
      const backup = path.join(app.getPath("userData"), "data-backups", Date.now().toString());
      await fs.promises.cp(dir, backup, { recursive: true });
      await updater.launchSwap(rollback);
      app.quit();
    });
    h("devReload", async () => {
      if (!dev) return;
      await store.serial(() => Promise.resolve());
      if (win && !win.isDestroyed()) win.webContents.reloadIgnoringCache();
    });

    const packagedIcon = (): NativeImage => {
      const ico = path.join(path.dirname(process.execPath), "OuiP.ico");
      const image = app.isPackaged && fs.existsSync(ico) ? nativeImage.createFromPath(ico) : null;
      return image && !image.isEmpty() ? image : nativeImage.createFromBuffer(AppIcon.pngBuffer(256));
    };
    win = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 720,
      minHeight: 520,
      // 配布版は exe と同じ場所の OuiP.ico（大きさごとの絵）を使い、タスクバーや Alt+Tab の小さな表示でもぼやけないようにする。
      icon: packagedIcon(),
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#0f1115" : "#f5f6f8", // 描く前の地。外観が自動のときに合う色（端末ごとの選択はrendererが当てる）
      title: "OuiP",
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    if (shotArg) win.webContents.on("console-message", (event: { message: string }) => console.log(event.message));
    win.webContents.on("will-navigate", (e: { preventDefault(): void }) => e.preventDefault());
    await win.loadURL("ouip-app://app/index.html");
    if (dev) {
      const { watchRenderer } = require("./lib/dev-watch.ts") as { watchRenderer(dir: string, notify: (kind: string) => void): () => void };
      const stop = watchRenderer(path.join(__dirname, "renderer"), (change) => {
        if (win && !win.isDestroyed()) win.webContents.send("dev-change", change);
      });
      win.on("closed", stop);
      app.on("will-quit", stop);
    }

    // 確認用: --shot=<出力先.png> で画面写真を撮って終わる。--page などは画面側で読む
    if (shotArg) {
      await new Promise((r) => setTimeout(r, 1200));
      const script = process.argv.find((a) => a.startsWith("--do="));
      if (script) {
        await win.webContents.executeJavaScript(decodeURIComponent(script.slice(5)));
        await new Promise((r) => setTimeout(r, 800));
      }
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.resolve(shotArg.slice(7)), img.toPNG());
      app.quit();
    }
  });

  app.on("window-all-closed", () => app.quit());
}
