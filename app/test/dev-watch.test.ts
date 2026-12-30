const test = require("node:test");
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { watchRenderer } = require<import("../lib/dev-watch.ts").DevWatchModuleApi>("../lib/dev-watch.ts");

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// 固定の待ち時間だと並列に走るほかの試験で遅れたときに落ちるため、条件が満たされるまで待つ。
async function waitFor(predicate: () => boolean, label: string, timeout = 5000): Promise<void> {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (predicate()) return; await sleep(20); }
  throw Error("Timed out: " + label);
}

test("CSSは差し替え、HTML/JSは再読み込み。あとから足したファイルと置換保存にも対応", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ouip-watch-"));
  for (const name of ["style.css", "index.html", "app.js"]) await fs.writeFile(path.join(dir, name), "initial");
  const events: string[] = [];
  const stop = watchRenderer(dir, (event) => events.push(event), 120);
  try {
    await sleep(300);
    await fs.writeFile(path.join(dir, "style.css"), "changed css");
    await waitFor(() => events.length >= 1, "既存のCSS");
    assert.deepEqual(events, ["css"], "既存のCSSは差し替え");
    // あとから足したファイルも監視する（2026-11-02）。
    await fs.writeFile(path.join(dir, "attributes.css"), "new css");
    await waitFor(() => events.length >= 2, "新しいCSS");
    assert.deepEqual(events, ["css", "css"], "新しいCSSも差し替え");
    await fs.writeFile(path.join(dir, "attributes.js"), "new js");
    await waitFor(() => events.length >= 3, "新しいスクリプト");
    assert.deepEqual(events, ["css", "css", "reload"], "新しいスクリプトは再読み込み");
    await fs.writeFile(path.join(dir, "notes.txt"), "not code");
    await sleep(300);
    assert.equal(events.length, 3, "コード以外のファイルでは動かさない");
    // エディタの置換保存（一時ファイル→rename）も拾う。
    await fs.writeFile(path.join(dir, "temp"), "replacement html");
    await fs.rename(path.join(dir, "temp"), path.join(dir, "index.html"));
    await waitFor(() => events.length >= 4, "置換保存のHTML");
    assert.equal(events.at(-1), "reload", "置換保存されたHTMLは再読み込み");
    await fs.writeFile(path.join(dir, "status-ui.css"), "changed status css");
    await waitFor(() => events.length >= 5, "別のCSS");
    assert.equal(events.at(-1), "css", "別のCSSも差し替え");
    assert.equal(events.length, 5);
    stop();
    await fs.writeFile(path.join(dir, "style.css"), "after stop");
    await sleep(300);
    assert.equal(events.length, 5, "止めたあとは動かさない");
  } finally {
    stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
