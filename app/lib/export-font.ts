'use strict';
export type {};
// 書き出し（閲覧用HTML・スライド・設定シート）に埋め込む Gen Interface JP Variable の @font-face。
// 書き出し先の端末に書体が無くても同じ見た目になるよう、サブセット（app/share/fonts/。fontTools.subset で作成）を data URI で埋め込む。
// 対象: Gen Interface JP Variable 0.9.0（SIL OFL 1.1。app/share/fonts/LICENSE）。
// 太さは 100〜800 を 1 ファイルで扱い、光学サイズ（opsz）は font-optical-sizing: auto に任せる。
const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const FONT_DIR = path.join(__dirname, '../share/fonts');
const FILE = 'gen-interface-jp-export-variable.woff2';
let cached: string | null = null;
function fontFacesCSS(): string {
  if (cached !== null) return cached;
  const b64 = fs.readFileSync(path.join(FONT_DIR, FILE)).toString('base64');
  cached = `@font-face{font-family:"Gen Interface JP Variable";src:url(data:font/woff2;base64,${b64}) format("woff2");font-weight:100 800;font-style:normal;font-display:swap;ascent-override:82%;descent-override:11%;line-gap-override:0%}`;
  return cached;
}
// Sashimi UI の配布 CSS（無改変で同梱、app/share/sashimi/sui-bundle.css）。書き出しに埋め込む。
let cachedSui: string | null = null;
function sashimiCSS(): string {
  if (cachedSui !== null) return cachedSui;
  cachedSui = fs.readFileSync(path.join(__dirname, '../share/sashimi/sui-bundle.css'), 'utf8').replace(/\r\n?/g, '\n');
  return cachedSui;
}
module.exports = { fontFacesCSS, sashimiCSS };
export type ExportFontModuleApi = {
  fontFacesCSS: typeof fontFacesCSS;
  sashimiCSS: typeof sashimiCSS;
};
;
