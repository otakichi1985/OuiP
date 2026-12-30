// 開発画面を監視する。renderer の .ts / .css / .html を全部見る。
// ファイルを置き換える保存（一時ファイル→rename）にも対応し、閉じたら監視を外す。
const fs: typeof import("node:fs") = require("node:fs");

function watchRenderer(dir: string, notify: (kind: "css" | "reload") => void, interval = 250): () => void {
  const debounce = Math.max(25, Math.min(500, Number(interval) || 250));
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let watcher: import("node:fs").FSWatcher | null = null;
  const isCode = (name: string): boolean => /\.(?:css|js|ts|html)$/i.test(name);
  const flush = (): void => {
    if (closed || !pending.size) return;
    const changed = [...pending];
    pending.clear();
    notify(changed.some((name) => !/\.css$/i.test(name)) ? "reload" : "css");
  };
  try {
    watcher = fs.watch(dir, { persistent: false }, (_event, filename) => {
      if (closed) return;
      // filename が取れない環境では、安全側で再読み込みにする。
      const name = filename == null ? "" : String(filename);
      if (name && !isCode(name)) return;
      pending.add(name || "unknown.js");
      clearTimeout(timer);
      timer = setTimeout(flush, debounce);
    });
    watcher.on?.("error", () => { /* 監視が切れてもアプリは動かす */ });
  } catch (_) {
    watcher = null;
  }
  return () => {
    closed = true;
    clearTimeout(timer);
    pending.clear();
    try { watcher?.close(); } catch (_) { /* すでに閉じている */ }
  };
}

module.exports = { watchRenderer }
export type DevWatchModuleApi = {
  watchRenderer: typeof watchRenderer;
};
;
