'use strict';
// Explicit allowlist export; never initialize or publish a repository.
const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const pkg: import('./package.ts').PackageModuleApi = require('./package.ts');
const { root, app, dist, files, reset } = pkg;
// 型の絞り込みを伝える assert は、名前を別に宣言しないと利用できない（TS2775）。
const assert: typeof pkg.assert = pkg.assert;
function prepare(outputName: string = (JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')) as { version: string }).version): void {
  // LICENSE は 2026-11-18 に外した（ライセンス未定）。置いたときだけ公開ソースに含める。
  const selections = [...(fs.existsSync(path.join(root, 'LICENSE')) ? ['LICENSE'] : []), 'THIRD_PARTY_NOTICES.md', 'README.md', 'RELEASE_NOTES.md', 'scripts/package.ts', 'scripts/prepare-dev-runtime.ts', 'scripts/set-exe-resources.ps1', 'scripts/prepare-public.ts', 'scripts/make-test-env.ts',
    'app/main.ts', 'app/preload.js', 'app/package.json', 'app/package-lock.json', 'app/tsconfig.json'];
  for (const dir of ['lib', 'renderer', 'share', 'test', 'types']) {
    for (const file of files(path.join(app, dir))) {
      // 同梱アイコン（Lucide）のライセンス全文は、表示義務のため公開ソースにも含める。
      // アーカイブ試験の説明も、試験の実行方法に要るため含める（2026-10-24確認・秘密情報なし）。
      // 書き出しに埋め込む書体（share/fonts）と Sashimi UI（share/sashimi）のライセンス・版も同じく含める。
      assert(/\.(js|cjs|mjs|ts|tsx|html|css|json|ps1|svg|woff2)$/.test(file) || `${dir}/${file}` === 'renderer/icons-LICENSE.txt' || `${dir}/${file}` === 'test/archive/README.md' || `${dir}/${file}`.startsWith('renderer/fonts/') || [`share/fonts/LICENSE`, `share/sashimi/LICENSE`, `share/sashimi/VERSION`].includes(`${dir}/${file}`), `Review new source type before export: app/${dir}/${file}`);
      selections.push(`app/${dir}/${file}`);
    }
  }
  // Refuse suspicious paths/content rather than silently altering source code.
  const forbidden = /(^|\/)(node_modules|context|docs|prototype|\.git|AGENTS\.md|assets|pb_data|credentials?|\.env(?:\..*)?)(\/|$)/i;
  const personalPath = new RegExp('(?:[A-Z]:[\\\\/]+Users[\\\\/]+[^\\\\/\\s"\'<>]+|/(?:Users|home)/[^/\\s"\'<>]+)', 'i');
  const credential = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16})\b|(?:password|api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["'][^"'\s]{12,}["']/i;
  for (const rel of selections) {
    assert(!forbidden.test(rel), `Private file refused: ${rel}`);
    const abs = path.join(root, rel);
    assert(fs.lstatSync(abs).isFile() && !fs.lstatSync(abs).isSymbolicLink(), `Not a regular source file: ${rel}`);
    // 同梱書体の woff2 は文字ではなく二進。ファイル名と大きさだけを確かめ、文字の検査は通さない。
    if (/\.woff2$/.test(rel)) {
      assert(fs.statSync(abs).size > 0, `Empty font refused: ${rel}`);
      continue;
    }
    const text = fs.readFileSync(abs, 'utf8');
    assert(!text.includes('\0'), `Binary file refused: ${rel}`);
    assert(!personalPath.test(text), `Personal absolute path detected: ${rel}`);
    assert(!credential.test(text), `Possible credential detected: ${rel}`);
  }
  assert(/^v?\d+\.\d+\.\d+$/.test(outputName), 'Use a version name like 0.3.3');
  const publicDir = path.join(dist, 'public');
  const output = path.join(publicDir, outputName);
  assert(!fs.existsSync(path.join(output, '.git')), 'public-source is now a release repository. Preserve it; export to a new staging path before publishing another version.');
  reset(output, publicDir);
  for (const rel of selections) {
    const dest = path.join(output, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(root, rel), dest);
  }
  assert(JSON.stringify(files(output).sort()) === JSON.stringify(selections.sort()), 'Export manifest mismatch');
  console.log(JSON.stringify({ output, files: selections.length, manifest: selections }, null, 2));
}
if (require.main === module) { try { prepare(process.argv[2]!); } catch (error) { console.error((error as Error).message); process.exitCode = 1; } }
module.exports = { prepare };
