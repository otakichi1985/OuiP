// ソースから起動するOuiPの実行環境。ソース/データを移さず、Windowsの保護設定も変更しない。
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');

async function hash(file: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}
type Entry = { name: string; size: number; sourceMtimeMs: number };
async function inventory(root: string, relative = ''): Promise<Entry[]> {
  const files: Entry[] = [];
  for (const entry of await fs.readdir(path.join(root, relative), { withFileTypes: true })) {
    const name = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw Error('実行環境にリンクが含まれています: ' + name);
    if (entry.isDirectory()) files.push(...await inventory(root, name));
    else if (entry.isFile()) {
      const stat = await fs.stat(path.join(root, name));
      files.push({ name, size: stat.size, sourceMtimeMs: stat.mtimeMs });
    }
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
}
type Manifest = { type?: string; version?: string; files: { name: string; size: number; sourceMtimeMs: number; sha256: string; cacheMtimeMs: number }[] };
async function validCache(dir: string, source: Entry[], version: string): Promise<boolean> {
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(dir, '.ouip-dev-runtime.json'), 'utf8')) as unknown as Manifest;
    if (manifest.type !== 'ouip-dev-runtime' || manifest.version !== version || manifest.files.length !== source.length) return false;
    for (let i = 0; i < source.length; i++) {
      const expected = source[i]!, saved = manifest.files[i]!;
      if (expected.name !== saved.name || expected.size !== saved.size || expected.sourceMtimeMs !== saved.sourceMtimeMs) return false;
      const stat = await fs.stat(path.join(dir, expected.name));
      if (stat.size !== saved.size || stat.mtimeMs !== saved.cacheMtimeMs) return false;
    }
    const executable = manifest.files.find(file => file.name === 'electron.exe');
    return !!executable && await hash(path.join(dir, 'electron.exe')) === executable.sha256;
  } catch { return false; }
}
type PrepareOptions = { sourceDir: string; cacheRoot: string };
type Prepared = { executable: string; version: string; prepared: boolean; backup?: string | null };
async function prepareRuntime({ sourceDir: rawSourceDir, cacheRoot: rawCacheRoot }: PrepareOptions): Promise<Prepared> {
  const sourceDir = path.resolve(rawSourceDir), cacheRoot = path.resolve(rawCacheRoot);
  const version = (await fs.readFile(path.join(sourceDir, 'version'), 'utf8')).trim();
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version)) throw Error('Electronの版情報が不正です');
  const files = await inventory(sourceDir);
  if (!files.some(f => f.name === 'electron.exe') || !files.some(f => f.name === 'resources' + path.sep + 'default_app.asar')) throw Error('Electronの実行環境が不足しています');
  const destination = path.join(cacheRoot, version), executable = path.join(destination, 'electron.exe');
  if (await validCache(destination, files, version)) return { executable, version, prepared: false };
  await fs.mkdir(cacheRoot, { recursive: true });
  const stage = path.join(cacheRoot, '.staging-' + randomUUID());
  let backup = null;
  try {
    // 新規ファイルへ内容をコピー。権限の一括変更や保護の解除は行わない。
    await fs.mkdir(stage);
    const copied: (Entry & { sha256: string; cacheMtimeMs: number })[] = [];
    for (const file of files) {
      const source = path.join(sourceDir, file.name), target = path.join(stage, file.name);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.copyFile(source, target);
      const sha256 = await hash(source);
      if (await hash(target) !== sha256) throw Error('実行環境のコピー検証に失敗: ' + file.name);
      copied.push({ ...file, sha256, cacheMtimeMs: (await fs.stat(target)).mtimeMs });
    }
    if (JSON.stringify(files) !== JSON.stringify(await inventory(sourceDir))) throw Error('準備中にElectronが変更されました。もう一度起動してください');
    await fs.writeFile(path.join(stage, '.ouip-dev-runtime.json'), JSON.stringify({ type: 'ouip-dev-runtime', version, files: copied }, null, 2));
    // 別の起動が先に準備できたときは、その検証済みコピーを使う。
    if (await validCache(destination, files, version)) return { executable, version, prepared: false };
    try {
      await fs.access(destination);
      if (await validCache(destination, files, version)) return { executable, version, prepared: false };
      backup = destination + '.previous-' + Date.now() + '-' + randomUUID().slice(0, 8);
      await fs.rename(destination, backup);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && !await validCache(destination, files, version)) throw error;
      if (code !== 'ENOENT') return { executable, version, prepared: false };
    }
    try { await fs.rename(stage, destination); }
    catch (error) {
      if (await validCache(destination, files, version)) return { executable, version, prepared: false, backup };
      if (backup) await fs.rename(backup, destination);
      throw error;
    }
    return { executable, version, prepared: true, backup };
  } finally {
    // stageはこの呼出しがcacheRoot直下に生成したUUID名だけ。既存runtimeは消さない。
    if (path.dirname(stage) !== cacheRoot || !path.basename(stage).startsWith('.staging-')) throw Error('不正な一時パス');
    await fs.rm(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
if (require.main === module) {
  const cacheRoot = path.join(process.env.LOCALAPPDATA || '', 'OuiP', 'dev-runtime');
  if (!process.env.LOCALAPPDATA) { console.error('LOCALAPPDATAが見つかりません'); process.exitCode = 1; }
  else prepareRuntime({ sourceDir: path.resolve(__dirname, '../app/node_modules/electron/dist'), cacheRoot })
    .then(async result => { await fs.writeFile(path.join(cacheRoot, 'prepare.log'), JSON.stringify({ ok: true, ...result }, null, 2)); })
    .catch(async (error: Error) => {
      console.error(error.message); process.exitCode = 1;
      try { await fs.mkdir(cacheRoot, { recursive: true }); await fs.writeFile(path.join(cacheRoot, 'prepare.log'), JSON.stringify({ ok: false, error: error.message }, null, 2)); } catch {}
    });
}
module.exports = { prepareRuntime };
