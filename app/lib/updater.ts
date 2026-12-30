"use strict";
export type {};
const fs: typeof import('node:fs/promises') = require('node:fs/promises');
const path: typeof import('node:path') = require('node:path');
const crypto: typeof import('node:crypto') = require('node:crypto');
const { execFile } = require('node:child_process') as typeof import('node:child_process');
const { promisify } = require('node:util') as typeof import('node:util');
const exec = promisify(execFile);
type PackageInfo = { product?: string; version?: string; platform?: string; arch?: string; name?: string; token?: string; pid?: number };
async function readPkg(file: string): Promise<PackageInfo> { const raw: unknown = JSON.parse(await fs.readFile(file, 'utf8')); return raw as PackageInfo; }
const REPO = 'otakichi1985/OuiP';
const MAX = 600 * 1024 * 1024;
const psQuote = (value: unknown): string => "'" + String(value).replace(/'/g, "''") + "'";
const encodePS = (value: string): string => Buffer.from(value, 'utf16le').toString('base64');

type ReleaseAsset = { name: string; size: number; digest?: string; browser_download_url?: string };
type Release = { tag_name: string; draft?: boolean; prerelease?: boolean; body?: string; assets?: ReleaseAsset[] };
type Pending = { version: string; notes: string; asset: { name: string; size: number; digest: string; browser_download_url: string } };
type Info = {
  current: string;
  supported: boolean;
  backup: string | null;
  kind?: string;
  version?: string;
  notes?: string;
};
type UpdaterOptions = {
  root: string;
  cache: string;
  current: string;
  supported: boolean;
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>;
};

function version(v: string): number[] {
  const m = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(v);
  if (!m) throw Error('バージョン表記が不正です');
  return m.slice(1).map(Number);
}
function newer(a: string, b: string): boolean {
  const x = version(a), y = version(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
}
function releaseAsset(release: Release, current: string): Pending | null {
  if (release.draft || release.prerelease) throw Error('正式版ではありません');
  const v = version(release.tag_name).join('.');
  if (!newer(v, current)) return null;
  const name = `ouip-win-x64-v${v}.zip`, asset = release.assets?.find((a) => a.name === name);
  if (!asset || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest || '') || !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > MAX) throw Error('検証可能な更新用ZIPがありません');
  if (!asset.browser_download_url?.startsWith(`https://github.com/${REPO}/releases/download/${release.tag_name}/`)) throw Error('配布元が不正です');
  return { version: v, notes: String(release.body || ''), asset: asset as Pending['asset'] };
}
function checkNames(text: string): void {
  const names = text.split(/\r?\n/).filter(Boolean);
  if (!names.length || names.some((n) => !n.startsWith('OuiP/') || n.includes('\\') || n.split('/').some((p) => p === '..' || p === '.') || /[:\x00-\x1f]/.test(n))) throw Error('更新ZIPの構成が不正です');
  if (!names.includes('OuiP/OuiP.exe') || !names.includes('OuiP/.ouip-package.json')) throw Error('更新ZIPにアプリがありません');
}
class Updater {
  root: string;
  cache: string;
  current: string;
  supported: boolean;
  fetcher: (url: string, init?: RequestInit) => Promise<Response>;
  pending: Pending | null;
  staged: string | null;
  busy: boolean;
  checking: Promise<Info> | null;
  constructor({ root, cache, current, supported, fetcher = fetch }: UpdaterOptions) {
    this.root = root; this.cache = cache; this.current = current; this.supported = supported; this.fetcher = fetcher;
    this.pending = null; this.staged = null; this.busy = false; this.checking = null;
  }
  async info(): Promise<Info> {
    let backup: string | null = null;
    try {
      const m = await readPkg(path.join(this.root + '.previous', '.ouip-package.json'));
      if (m.product === 'OuiP' && m.version) backup = m.version;
    } catch { /* 前の版が無い */ }
    return { current: this.current, supported: this.supported, backup, ...(this.pending ? { kind: this.staged ? 'ready' : 'available', version: this.pending.version, notes: this.pending.notes } : {}) };
  }
  async check(): Promise<Info> {
    if (this.checking) return this.checking;
    if (this.busy) throw Error('更新の処理中です');
    if (this.staged) return this.info();
    this.busy = true;
    this.checking = this.checkRelease();
    try { return await this.checking; } finally { this.checking = null; this.busy = false; }
  }
  async checkRelease(): Promise<Info> {
    this.pending = null; this.staged = null;
    if (!this.supported) return { ...await this.info(), kind: 'unsupported' };
    const r = await this.fetcher(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { 'Accept': 'application/vnd.github+json', 'User-Agent': 'OuiP', 'X-GitHub-Api-Version': '2022-11-28' }, signal: AbortSignal.timeout(20000) });
    if (r.status === 404) return { ...await this.info(), kind: 'unpublished' };
    if (!r.ok) throw Error(`更新の確認に失敗しました（HTTP ${r.status}）`);
    const body: unknown = await r.json(); this.pending = releaseAsset(body as Release, this.current);
    return { ...await this.info(), kind: this.pending ? 'available' : 'current', ...(this.pending ? { version: this.pending.version, notes: this.pending.notes } : {}) };
  }
  async download(): Promise<{ version: string }> {
    if (this.busy) throw Error('更新の処理中です');
    if (!this.pending) throw Error('先に更新を確認してください');
    const pending = this.pending;
    if (this.staged) return { version: pending.version };
    this.busy = true;
    let stage = '';
    try {
      await fs.mkdir(this.cache, { recursive: true });
      stage = await fs.mkdtemp(path.join(path.dirname(this.root), '.ouip-stage-'));
      const zip = path.join(stage, 'update.zip'), r = await this.fetcher(pending.asset.browser_download_url, { signal: AbortSignal.timeout(180000) });
      if (!r.ok || !r.body) throw Error('更新のダウンロードに失敗しました');
      const h = crypto.createHash('sha256'), file = await fs.open(zip, 'wx');
      let size = 0;
      try {
        for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
          size += chunk.length;
          if (size > MAX || size > pending.asset.size) throw Error('更新ファイルが大きすぎます');
          h.update(chunk);
          let offset = 0;
          while (offset < chunk.length) { const { bytesWritten } = await file.write(chunk, offset, chunk.length - offset); if (!bytesWritten) throw Error('更新ファイルを書き込めません'); offset += bytesWritten; }
        }
      } finally { await file.close(); }
      if (size !== pending.asset.size || h.digest('hex') !== pending.asset.digest.slice(7).toLowerCase()) throw Error('更新ファイルのSHA256が一致しません');
      const tar = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'tar.exe');
      const listing = await exec(tar, ['-tf', zip], { windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
      checkNames(listing.stdout);
      // links are never allowed in a runtime archive.
      const detailed = await exec(tar, ['-tvf', zip], { windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
      if (detailed.stdout.split(/\r?\n/).some((l) => l && !['-', 'd'].includes(l[0]!))) throw Error('更新ZIPにリンクが含まれています');
      try {
        await exec(tar, ['-xf', zip, '-C', stage], { windowsHide: true, timeout: 240000, maxBuffer: 4 * 1024 * 1024 });
      } catch (error) {
        const e = error as { stderr?: string; stdout?: string; killed?: boolean; code?: string };
        const detail = [e.stderr, e.stdout].filter(Boolean).join('\n').trim();
        const message = e.killed ? 'ZIPの展開が4分以内に完了しませんでした。' : '更新ZIPを展開できませんでした。';
        throw Error(message + ' 空き容量と書き込み権限を確認してください。' + (detail ? '\n' + detail : ''), { cause: error });
      }
      const candidate = path.join(stage, 'OuiP');
      const m = await readPkg(path.join(candidate, '.ouip-package.json'));
      if (m.product !== 'OuiP' || m.version !== pending.version || m.platform !== 'win32' || m.arch !== 'x64') throw Error('更新対象が一致しません');
      const pkg = await readPkg(path.join(candidate, 'resources', 'app', 'package.json'));
      if (pkg.name !== 'ouip' || pkg.version !== m.version) throw Error('更新のバージョンが一致しません');
      this.staged = candidate; return { version: m.version };
    } catch (e) {
      await fs.appendFile(path.join(this.cache, 'update.log'), `${new Date().toISOString()} download failed: ${(e as Error).stack || e}\n`).catch(() => {});
      if (stage) await fs.rm(stage, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
      throw e;
    } finally { this.busy = false; }
  }
  async launchSwap(rollback = false): Promise<void> {
    if (this.busy) throw Error('更新の処理中です');
    if (!this.supported) throw Error('配布版だけで更新できます');
    const candidate = rollback ? this.root + '.previous' : this.staged;
    if (!candidate) throw Error('更新をダウンロードしてください');
    const m = await readPkg(path.join(candidate, '.ouip-package.json'));
    if (m.product !== 'OuiP') throw Error('入れ替えるアプリが不正です');
    this.busy = true;
    let attempt = '';
    try {
      const cache = path.resolve(this.cache), root = path.resolve(this.root), staged = path.resolve(candidate);
      const inside = (parent: string, child: string): boolean => { const rel = path.relative(parent, child); return !rel || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel)); };
      if (inside(root, cache) || inside(staged, cache)) throw Error('更新の作業場所は実行フォルダーの外に必要です');
      await fs.mkdir(cache, { recursive: true });
      attempt = await fs.mkdtemp(path.join(cache, 'swap-'));
      const config = path.join(attempt, 'swap.json'), script = path.join(attempt, 'swap.ps1'), ready = path.join(attempt, 'ready.json'), commit = path.join(attempt, 'commit'), cancel = path.join(attempt, 'cancel');
      const token = crypto.randomBytes(16).toString('hex'), log = path.join(cache, 'update.log');
      await fs.writeFile(config, JSON.stringify({ root, candidate: staged, pid: process.pid, rollback, version: m.version, log, ready, commit, cancel, token }));
      await fs.copyFile(path.join(__dirname, 'update-swap.ps1'), script);
      const ps = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      // Start-Process supplies a genuinely independent Windows worker. Direct
      // detached spawn can exit without executing PS; its cwd also locks root.
      const worker = `$ErrorActionPreference='Stop'; try { & ${psQuote(script)} -Config ${psQuote(config)} } catch { [IO.File]::AppendAllText(${psQuote(log)}, [DateTime]::UtcNow.ToString('o')+' worker failed: '+$_.Exception.Message+[Environment]::NewLine); exit 1 }`;
      const launcher = `$ErrorActionPreference='Stop'; $p=Start-Process -FilePath ${psQuote(ps)} -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',${psQuote(encodePS(worker))}) -WorkingDirectory ${psQuote(cache)} -WindowStyle Hidden -PassThru; Write-Output $p.Id`;
      const result = await exec(ps, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePS(launcher)], { cwd: cache, windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 });
      const workerPid = Number(result.stdout.trim());
      if (!Number.isSafeInteger(workerPid) || workerPid < 1) throw Error('交換処理のプロセスを確認できません');
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        try {
          const ack = await readPkg(ready);
          if (ack.token !== token || ack.pid !== workerPid) throw Error('交換処理の開始確認が一致しません');
          await fs.writeFile(commit, token);
          return;
        } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw Error('交換処理が開始しませんでした。アプリは閉じません。');
    } catch (error) {
      if (attempt) await fs.writeFile(path.join(attempt, 'cancel'), 'cancel').catch(() => {});
      await fs.appendFile(path.join(this.cache, 'update.log'), `${new Date().toISOString()} launch failed: ${(error as Error).stack || error}\n`).catch(() => {});
      throw Error(`${(error as Error).message}\n更新ログ: ${path.join(this.cache, 'update.log')}`, { cause: error });
    } finally { this.busy = false; }
  }
}module.exports = { Updater, version, newer, releaseAsset, checkNames }
export type UpdaterModuleApi = {
  Updater: typeof Updater;
  version: typeof version;
  newer: typeof newer;
  releaseAsset: typeof releaseAsset;
  checkNames: typeof checkNames;
};
;
