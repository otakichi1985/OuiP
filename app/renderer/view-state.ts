"use strict";
// innerHTMLで描き直す領域の、画面だけの一時状態を守る。保存データは持たない。
// 守りたい要素にはHTMLで印を付ける:
//   data-ui-open="キー"   detailsの開閉をセッション中覚える（openAttrで描く）
//   data-ui-scroll="キー" 描き直しの前後に同じキーがあればスクロール位置を引き継ぐ
//   data-ui-keep="キー"   data-dirtyの付いた入力途中の要素は、描き直しても古い要素をそのまま残す
type ViewStateLike = { openAttr(key: string, fallback?: boolean): string; isOpen(key: string, fallback?: boolean): boolean; remember(el: Element | null | undefined): void; capture(root: ParentNode | null | undefined): { scroll: Map<string, number>; kept: Map<string, Element> }; restore(root: ParentNode | null | undefined, snapshot?: Partial<{ scroll: Map<string, number>; kept: Map<string, Element> }>): void; paint<T extends HTMLElement>(el: T, build: string | (() => string)): T };
export type ViewStateModuleApi = { ViewState: new () => ViewStateLike };
(function (root: Record<string, unknown>, factory: () => ViewStateModuleApi) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ViewState = api.ViewState;
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function () {
  const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const attr = (s: unknown): string => String(s).replace(/[&<>"']/g, (c) => ESC[c]!);
  type Snapshot = { scroll: Map<string, number>; kept: Map<string, Element> };
  class ViewState {
    opens: Map<string, boolean>;
    constructor() {
      this.opens = new Map();
    }
    isOpen(key: string, fallback = true): boolean {
      return this.opens.has(key) ? this.opens.get(key)! : fallback;
    }
    // テンプレートで使う: <details ${view.openAttr(key)}>
    openAttr(key: string, fallback = true): string {
      return `data-ui-open="${attr(key)}"${this.isOpen(key, fallback) ? ' open' : ''}`;
    }
    // toggleイベントから呼ぶ。描き直しを待たずに開閉を覚える。
    remember(el: Element | null | undefined): void {
      const e = el as (HTMLElement & { open?: boolean }) | null | undefined;
      if (e?.dataset && 'uiOpen' in e.dataset) this.opens.set(e.dataset.uiOpen!, !!e.open);
    }
    // 描き直しの前に呼ぶ。toggleイベントより先に描き直しが来ても、今の開閉を取りこぼさない。
    capture(root: ParentNode | null | undefined): Snapshot {
      const scroll = new Map<string, number>(), kept = new Map<string, Element>();
      if (!root) return { scroll, kept };
      for (const el of root.querySelectorAll('[data-ui-open]')) this.remember(el);
      for (const el of root.querySelectorAll<HTMLElement>('[data-ui-scroll]')) scroll.set(el.dataset.uiScroll!, el.scrollTop);
      for (const el of root.querySelectorAll('[data-ui-keep][data-dirty]')) kept.set((el as HTMLElement).dataset.uiKeep!, el);
      return { scroll, kept };
    }
    // 描き直しの後に呼ぶ。入力途中の要素を戻してから、スクロールを戻す。
    restore(root: ParentNode | null | undefined, snapshot: Partial<Snapshot> = {}): void {
      if (!root) return;
      const { scroll, kept } = snapshot;
      for (const el of root.querySelectorAll<HTMLElement>('[data-ui-keep]')) {
        const old = kept?.get(el.dataset.uiKeep!);
        if (old && old !== el) el.replaceWith(old);
      }
      for (const el of root.querySelectorAll<HTMLElement>('[data-ui-scroll]')) {
        if (scroll?.has(el.dataset.uiScroll!)) el.scrollTop = scroll.get(el.dataset.uiScroll!)!;
      }
    }
    // capture → HTMLを作る → innerHTML → restore。buildは開閉を読むので、captureの後に呼ぶ。
    paint<T extends HTMLElement>(el: T, build: string | (() => string)): T {
      const snapshot = this.capture(el);
      el.innerHTML = typeof build === 'function' ? build() : build;
      this.restore(el, snapshot);
      return el;
    }
  }
  return { ViewState };
});
