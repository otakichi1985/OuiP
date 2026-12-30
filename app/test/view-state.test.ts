const test = require('node:test');
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { ViewState } = require<import("../renderer/view-state.ts").ViewStateModuleApi>("../renderer/view-state.ts");

// 属性セレクター・replaceWith・innerHTMLだけの軽量DOM。innerHTMLは文字列から事前に用意した子要素へ差し替える。
type FakeEl = { dataset: Record<string, string>; children: FakeEl[]; parent: FakeEl | null; open?: boolean; value?: string; scrollTop?: number; made?: number; innerHTML: string; append(...nodes: FakeEl[]): FakeEl; replaceWith(node: FakeEl): void; all(): FakeEl[]; querySelectorAll(selector: string): FakeEl[]; [key: string]: unknown };
class Node {
  constructor(dataset: Record<string, string> = {}, props: Record<string, unknown> = {}) { (this as unknown as FakeEl).dataset = { ...dataset }; (this as unknown as FakeEl).children = []; (this as unknown as FakeEl).parent = null; Object.assign(this, props); }
  append(...nodes: FakeEl[]): FakeEl { const self = this as unknown as FakeEl; for (const n of nodes) { n.parent = self; self.children.push(n); } return self; }
  replaceWith(node: FakeEl): void { const self = this as unknown as FakeEl; const list = self.parent!.children; node.parent = self.parent; list[list.indexOf(self)] = node; self.parent = null; }
  all(): FakeEl[] { const self = this as unknown as FakeEl; return self.children.flatMap(c => [c, ...c.all()]); }
  querySelectorAll(selector: string): FakeEl[] {
    const self = this as unknown as FakeEl;
    return self.all().filter(n => (selector.match(/\[data-([\w-]+)\]/g) || []).every(part => {
      const key = part.slice(6, -1).replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase());
      return key in n.dataset;
    }));
  }
}
const region = (screens: Record<string, () => FakeEl[]>): FakeEl => { const root = new Node() as unknown as FakeEl; let html = ''; Object.defineProperty(root, 'innerHTML', { get: () => html, set: (v: string) => { html = v; root.children = []; root.append(...screens[v]!()); } }); return root; };

test('openAttrは既定とセッション中の開閉を描き、captureで描き直し前の開閉を覚える', () => {
  const view = new ViewState();
  assert.equal(view.openAttr('facet:人物'), 'data-ui-open="facet:人物" open');
  assert.equal(view.openAttr('timeline', false), 'data-ui-open="timeline"');
  assert.equal(view.openAttr('a"b'), 'data-ui-open="a&quot;b" open');
  const root = new Node().append(new Node({ uiOpen: 'facet:人物' }, { open: false }) as unknown as FakeEl) as unknown as ParentNode;
  view.capture(root);
  assert.equal(view.isOpen('facet:人物'), false);
  assert.equal(view.openAttr('facet:人物'), 'data-ui-open="facet:人物"');
  assert.equal(view.isOpen('facet:用語'), true, '他のキーは既定のまま');
  view.remember({ dataset: { uiOpen: 'facet:人物' }, open: true } as unknown as Element);
  assert.equal(view.isOpen('facet:人物'), true);
  view.remember({ dataset: {}, open: false } as unknown as Element);
  assert.equal((view as unknown as { opens: Map<string, boolean> }).opens.size, 1, '印の無い要素は覚えない');
});

test('paintはcaptureの後にHTMLを作るので、toggle前の閉じた状態がそのまま描かれる', () => {
  const view = new ViewState(), seen: string[] = [];
  const root = region({ first: () => [new Node({ uiOpen: 'detail:c1:tags' }, { open: true }) as unknown as FakeEl], second: () => [] });
  (root as unknown as { innerHTML: string }).innerHTML = 'first';
  root.children[0]!.open = false;
  view.paint(root as unknown as HTMLElement, () => { seen.push(view.openAttr('detail:c1:tags')); return 'second'; });
  assert.deepEqual(seen, ['data-ui-open="detail:c1:tags"']);
});

test('入力途中のdata-ui-keep要素は古い要素ごと残し、未変更なら新しい要素を使う', () => {
  const view = new ViewState();
  let made = 0;
  const root = region({ timeline: () => [new Node().append(new Node({ uiKeep: 'eras' }, { made: ++made }) as unknown as FakeEl) as unknown as FakeEl] });
  (root as unknown as { innerHTML: string }).innerHTML = 'timeline';
  const typed = root.querySelectorAll('[data-ui-keep]')[0];
  view.paint(root as unknown as HTMLElement, 'timeline');
  assert.notEqual(root.querySelectorAll('[data-ui-keep]')[0], typed, '未変更は描き直す');
  const dirty = root.querySelectorAll('[data-ui-keep]')[0]!; dirty.dataset.dirty = '1'; dirty.value = '途中の入力';
  view.paint(root as unknown as HTMLElement, 'timeline');
  const after = root.querySelectorAll('[data-ui-keep]');
  assert.equal(after.length, 1);
  assert.equal(after[0], dirty, '同じ要素（入力・追加行・イベント）を残す');
  assert.equal(after[0].value, '途中の入力');
});

test('スクロールは描き直しの前後に同じキーがある時だけ引き継ぎ、セッションには残さない', () => {
  const view = new ViewState();
  const root = region({ a: () => [new Node({ uiScroll: 'drawer:a' }, { scrollTop: 0 }) as unknown as FakeEl], b: () => [new Node({ uiScroll: 'drawer:b' }, { scrollTop: 0 }) as unknown as FakeEl] });
  (root as unknown as { innerHTML: string }).innerHTML = 'a'; root.children[0]!.scrollTop = 420;
  view.paint(root as unknown as HTMLElement, 'a');
  assert.equal(root.children[0]!.scrollTop, 420, '同じ項目の描き直しは位置を保つ');
  view.paint(root as unknown as HTMLElement, 'b');
  assert.equal(root.children[0]!.scrollTop, 0, '別の項目は先頭から');
  view.paint(root as unknown as HTMLElement, 'a');
  assert.equal(root.children[0].scrollTop, 0, '前に開いた項目の位置を後から戻さない');
});

test('rootが無ければ何もしない', () => {
  const view = new ViewState();
  assert.deepEqual([...view.capture(null).kept.values()], []);
  view.restore(null, view.capture(null));
});
