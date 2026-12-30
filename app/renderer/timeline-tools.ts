"use strict";
// 操作中の状態と保存待ちはこの担当だけが持つ。依存先は起動側が渡す。
type TimelineSettings = { order: string[]; sortMode: string; yearPosition?: string; [key: string]: unknown };
type TimelineState = { world: { timeline: unknown; [key: string]: unknown }; entries: { kind: string; [key: string]: unknown }[] };
type TimelineModelApi = {
  settings(value: unknown): TimelineSettings;
  yearOrder(entries: unknown[], order: string[], sortMode: string): string[];
  moveYear(order: string[], key: string, target: string, after: boolean): string[];
};
type WriteQueueApi = {
  write<T>(fn: () => Promise<T>, opts?: { key?: string }): Promise<T>;
  idle(): Promise<void>;
};
type WritesModule = { WriteQueue: new () => WriteQueueApi };
type TimelineControl = { attr: string; value: string };
type TimelineTarget = Pick<Window, 'addEventListener' | 'removeEventListener' | 'dispatchEvent'>;
type TimelineDeps = {
  document: Document;
  window: TimelineTarget;
  getState: () => TimelineState;
  updateWorld(patch: Record<string, unknown>): Promise<unknown>;
  refresh(): Promise<unknown>;
  toast(message: string): void;
  writes?: WriteQueueApi;
};
type ListenerRecord = { target: EventTarget; type: string; fn: EventListener; capture: boolean };
type TimelineControllerApi = { waitForSave(): Promise<void>; focus(control: TimelineControl | null | undefined): void; enqueue(change: (settings: TimelineSettings, order: string[]) => TimelineSettings | null | undefined, control?: TimelineControl | null): Promise<void>; reorder(key: string, target: string, after: boolean, control?: TimelineControl | null): Promise<void>; clearDrag(): void; dropTarget(ev: Event): HTMLElement | null; on(target: EventTarget, type: string, fn: (ev: any) => void, capture?: boolean): void; install(): TimelineControllerApi; destroy(): void };
type TimelineToolsApi = { TimelineController: new (deps: TimelineDeps) => TimelineControllerApi };
// module.exports に載るのは factory を呼んだあとの API。
export type TimelineToolsModuleApi = TimelineToolsApi;
export type TimelineToolsFactory = (model: TimelineModelApi, Writes: WritesModule) => TimelineToolsApi;
(function (root: Record<string, unknown>, factory: TimelineToolsFactory) {
  const isNode = typeof module === 'object' && module.exports;
  const model: TimelineModelApi = isNode ? require('./timeline-model.ts') as TimelineModelApi : root.TimelineModel as TimelineModelApi;
  const Writes: WritesModule = isNode ? require('./write-queue.ts') as WritesModule : { WriteQueue: root.WriteQueue as new () => WriteQueueApi };
  const api = factory(model, Writes);
  if (isNode) module.exports = api;
  else root.TimelineTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function (model: TimelineModelApi, Writes: WritesModule): TimelineToolsApi {
  const interactive = 'button,a,input,select,textarea,label,summary,[contenteditable]:not([contenteditable="false"]),[role="button"],[data-drag]';

  class TimelineController implements TimelineControllerApi {
    document: Document;
    window: TimelineTarget;
    getState: () => TimelineState;
    updateWorld: (patch: Record<string, unknown>) => Promise<unknown>;
    refresh: () => Promise<unknown>;
    toast: (message: string) => void;
    writes: WriteQueueApi;
    saveError: unknown;
    dragKey: string | null;
    dragOriginBlocked: boolean;
    listeners: ListenerRecord[];
    constructor({ document, window, getState, updateWorld, refresh, toast, writes }: TimelineDeps) {
      this.document = document;
      this.window = window;
      this.getState = getState;
      this.updateWorld = updateWorld;
      this.refresh = refresh;
      this.toast = toast;
      this.writes = writes || new Writes.WriteQueue();
      this.saveError = null;
      this.dragKey = null;
      this.dragOriginBlocked = false;
      this.listeners = [];
    }
    async waitForSave(): Promise<void> {
      // 待機中に追加された操作も待つ。失敗を履歴保存で見落とさない。
      await this.writes.idle();
      if (this.saveError) throw this.saveError;
    }
    focus(control: TimelineControl | null | undefined): void {
      if (!control) return;
      const el = [...this.document.querySelectorAll<HTMLElement>(`[${control.attr}]`)].find(b => b.getAttribute(control.attr) === control.value);
      const fallback = (el as HTMLButtonElement | undefined)?.disabled ? [...this.document.querySelectorAll<HTMLElement>('[data-timeline-year]')].find(b => b.dataset.timelineYear === control.value) : el;
      fallback?.focus({ preventScroll: true });
      fallback?.scrollIntoView({ block: 'nearest' });
    }
    enqueue(change: (settings: TimelineSettings, order: string[]) => TimelineSettings | null | undefined, control?: TimelineControl | null): Promise<void> {
      return this.writes.write(async () => {
        try {
          // 全出来事と直前の保存結果から計算。検索中の非表示年も残す。
          const state = this.getState(), settings = model.settings(state.world.timeline);
          const order = model.yearOrder(state.entries.filter(e => e.kind === '出来事'), settings.order, settings.sortMode);
          const next = change(settings, order);
          if (!next) return;
          await this.updateWorld({ timeline: next });
          await this.refresh(); // 描き直しではViewStateが暦の入力途中のフォームを残す。
          this.saveError = null;
          this.focus(control);
        } catch (e) {
          this.saveError = e;
          this.toast('年表の表示設定を保存できませんでした: ' + String((e as Error).message || e));
          throw e;
        }
      }, { key: 'timeline' });
    }
    reorder(key: string, target: string, after: boolean, control?: TimelineControl | null): Promise<void> {
      return this.enqueue((settings, order) => {
        const next = model.moveYear(order, key, target, after);
        if (next.every((k, i) => k === order[i])) return null;
        return { ...settings, order: next, sortMode: 'manual' };
      }, control);
    }
    clearDrag(): void {
      this.dragKey = null;
      this.dragOriginBlocked = false;
      this.document.querySelectorAll('.timeline-layout .year-group').forEach(el => el.classList.remove('timeline-dragging', 'timeline-drop-before', 'timeline-drop-after'));
    }
    dropTarget(ev: Event): HTMLElement | null {
      return ((ev.target as Element | null)?.closest?.('.timeline-layout [data-timeline-year]') as HTMLElement | null) ?? null;
    }
    on(target: EventTarget, type: string, fn: (ev: any) => void, capture = false): void {
      target.addEventListener(type, fn as EventListener, capture);
      this.listeners.push({ target, type, fn: fn as EventListener, capture });
    }
    install(): TimelineControllerApi {
      if (this.listeners.length) return this;
      const doc = this.document;
      this.on(doc, 'change', ev => {
        const target = ev.target as HTMLInputElement;
        if (target.matches('[data-timeline-sort]')) {
          const sortMode = target.value;
          if (['asc', 'desc', 'manual'].includes(sortMode)) {
            this.enqueue(settings => ({ ...settings, sortMode }), { attr: 'data-timeline-sort', value: '' });
          }
          return;
        }
        if (!target.matches('[data-timeline-position]')) return;
        const yearPosition = target.value;
        if (!['side', 'top'].includes(yearPosition)) return;
        this.enqueue(settings => ({ ...settings, yearPosition }), { attr: 'data-timeline-position', value: '' });
      });
      this.on(doc, 'click', ev => {
        const button = (ev.target as Element | null)?.closest?.('button') as HTMLButtonElement | null;
        if (!button || button.disabled) return;
        const up = button.dataset.timelineUp, down = button.dataset.timelineDown;
        const key = up || down;
        if (!key) return;
        const visible = [...doc.querySelectorAll<HTMLElement>('.tl [data-timeline-year]')].map(el => el.dataset.timelineYear || '');
        const target = visible[visible.indexOf(key) + (up ? -1 : 1)];
        if (target) this.reorder(key, target, !!down, { attr: up ? 'data-timeline-up' : 'data-timeline-down', value: key });
      });
      // draggableな祖先がtargetになる場合も、押し始めた場所を確認する。
      this.on(doc, 'pointerdown', ev => {
        this.dragOriginBlocked = !!(this.dropTarget(ev) && (ev.target as Element | null)?.closest?.(interactive));
      }, true);
      // captureと専用MIMEで、ボードのドラッグと分離する。
      this.on(doc, 'dragstart', ev => {
        const de = ev as DragEvent;
        const group = this.dropTarget(de);
        if (!group) return;
        de.stopImmediatePropagation();
        if (this.dragOriginBlocked || (de.target as Element | null)?.closest?.(interactive)) {
          de.preventDefault();
          return;
        }
        this.dragKey = group.dataset.timelineYear || '';
        de.dataTransfer!.setData('text/x-ouip-timeline-year', this.dragKey);
        de.dataTransfer!.effectAllowed = 'move';
        group.classList.add('timeline-dragging');
      }, true);
      this.on(doc, 'dragover', ev => {
        const de = ev as DragEvent;
        if (!this.dragKey) return;
        de.stopImmediatePropagation();
        doc.querySelectorAll('.timeline-drop-before,.timeline-drop-after').forEach(el => el.classList.remove('timeline-drop-before', 'timeline-drop-after'));
        const target = this.dropTarget(de);
        if (!target || target.dataset.timelineYear === this.dragKey) return;
        de.preventDefault();
        de.dataTransfer!.dropEffect = 'move';
        const rect = target.getBoundingClientRect();
        target.classList.add(de.clientY >= rect.top + rect.height / 2 ? 'timeline-drop-after' : 'timeline-drop-before');
      }, true);
      this.on(doc, 'drop', ev => {
        const de = ev as DragEvent;
        if (!this.dragKey) return;
        de.preventDefault(); de.stopImmediatePropagation();
        const target = this.dropTarget(de), key = this.dragKey;
        if (target) {
          const rect = target.getBoundingClientRect();
          this.reorder(key, target.dataset.timelineYear || '', de.clientY >= rect.top + rect.height / 2, { attr: 'data-timeline-year', value: key });
        }
        this.clearDrag();
      }, true);
      this.on(doc, 'dragend', () => { if (this.dragKey) this.clearDrag(); }, true);
      this.on(doc, 'keydown', ev => { if ((ev as KeyboardEvent).key === 'Escape' && this.dragKey) this.clearDrag(); });
      this.on(this.window, 'blur', () => this.clearDrag());
      return this;
    }
    destroy(): void {
      for (const { target, type, fn, capture } of this.listeners) target.removeEventListener(type, fn, capture);
      this.listeners = [];
      this.clearDrag();
    }
  }
  return { TimelineController };
});
