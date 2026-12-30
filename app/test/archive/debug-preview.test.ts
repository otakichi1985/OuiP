'use strict';
// 旧デバッグ用の試験。中身がなく、現在の仕様の検証ではないためアーカイブした。
// 現在の検証には含めない（`node --test test/*.test.js` はこのフォルダーを読まない）。
const test = require('node:test') as typeof import('node:test');
test('debug（アーカイブ）', () => {});
