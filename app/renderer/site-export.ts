"use strict";
// 掲載選択はこのフォームにだけ保持。本体が再検証して許可した値だけを出力する。
declare const $: (id: string) => HTMLElement;
declare const esc: (value: unknown) => string;
declare const toast: (message: string) => void;
declare const UIAccess: { reportError(message: string, form?: Element | null): void };
declare const S: { world: Record<string, unknown>; entries: { id: string; kind: string; name: string }[]; stories?: { id: string; title: string; kind: string }[] };
declare const ndrag: unknown;
declare const freeGraphDrag: unknown;
declare const timelineController: { waitForSave(): Promise<unknown> };
declare const storyUI: { waitForSave?(): Promise<unknown> } | undefined;
declare const Icons: { icon(name: string): string; decorate(root: ParentNode): void };

type SiteState = typeof S;
type SiteApi = {
  onExportProgress?: (cb: (p: { phase: string; done: number; total: number } | null) => void) => () => void;
  exportSite?: (selection: Record<string, unknown>) => Promise<{ saved?: boolean; kept?: number; skipped?: { label: string }[] } | null>;
};
type SiteDeps = {
  document: Document;
  $: (id: string) => HTMLElement;
  esc: (value: unknown) => string;
  api: SiteApi;
  toast: (message: string) => void;
  reportError: (message: string, form?: Element | null) => void;
  getState: () => SiteState;
  isEditing: () => boolean;
  waitForSaves: () => Promise<void>;
};
type SiteExportUI = { open(pre?: Record<string, string[]> | null): void; update(): void };
export type SiteExportFactory = { createSiteExportUI(deps: SiteDeps): SiteExportUI };
(function (root: Record<string, unknown>, factory: () => SiteExportFactory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SiteExportUI = api.createSiteExportUI({
    document, $, esc, api: root.ouip as SiteApi, toast,
    reportError: (message, form) => UIAccess.reportError(message, form),
    getState: () => S,
    isEditing: () => !!(ndrag || freeGraphDrag),
    waitForSaves: async () => { await timelineController.waitForSave(); if (typeof storyUI !== 'undefined' && storyUI?.waitForSave) await storyUI.waitForSave(); },
  });
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function (): SiteExportFactory {
  function createSiteExportUI({ document, $, esc, api, toast, reportError, getState, isEditing, waitForSaves }: SiteDeps): SiteExportUI {
    // pre: 最初に選んでおく項目（{ graphIds: [id] } など）。各画面のボタンから開くとき、その画面の対象だけを選ぶ。
    function open(pre: Record<string, string[]> | null = null): void {
      if(document.querySelector('#drawer:not([hidden]) form, #veil:not([hidden]) form, #veil:not([hidden]) #memo-ed, [data-ui-keep][data-dirty]') || isEditing()) {
        reportError('編集を OK かキャンセルで終えてから、閲覧用ページを書き出してください。');return;
      }
      const state=getState();
      const world=state.world;
      const group=(key: string,label: string,items: { id: string; name: string }[],description=''): string => items.length?`<fieldset class="site-selection"><legend>${esc(label)} <span class="muted">${items.length}件</span></legend>${description?`<p class="small muted">${esc(description)}</p>`:''}<div class="row"><button class="b quiet sm" type="button" data-site-select="${key}">すべて選択</button><button class="b quiet sm" type="button" data-site-clear="${key}">選択解除</button></div><div class="site-options">${items.map(e=>`<label><input type="checkbox" data-site-item="${key}" value="${esc(e.id)}" ${pre?.[key]?.includes(e.id) ? 'checked' : ''}><span>${esc(e.name)}</span></label>`).join('')}</div></fieldset>`:'';
      $('viewer').classList.remove('image-editor', 'slide-export-viewer', 'sheet-export-viewer', 'share-picker-viewer');$('viewer').classList.add('site-export-viewer');
      $('viewer').innerHTML=`<div class="vh"><h3 id="vt">閲覧用ページ（HTML）を書き出す</h3><button class="b quiet icon-btn" type="button" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div><form id="site-export-form"><div class="site-export-body"><label class="l" for="site-title">閲覧用ページの名前</label><input type="text" id="site-title" maxlength="1000" required value="${esc(world.title||'無題の世界')}"><p>選んだ内容だけを、画像込みの閲覧専用HTMLにまとめます。ネットへの公開・自動更新はしません。</p><p class="small muted">選んだ項目の説明・タグ（カードで非表示のタグも含む）・詳しい設定・ステータスをまとめて載せます。本文や画像に書かれた秘密・個人情報は自動では除かれません。履歴・ボード・未選択項目は含みません。</p><label class="site-template" for="site-template">見た目<select id="site-template"><option value="standard">標準（暗い配色）</option><option value="light">明るい配色</option><option value="paper">紙（明朝体）</option></select></label><p class="small muted">図（関係図・地図）は、書き出し元の見た目のまま載せます。</p><label class="site-intro"><input id="site-intro" type="checkbox">概要の紹介文・メイン画像を載せる</label><label class="site-intro site-select-all"><input id="site-select-all" type="checkbox">すべて選択（下の項目をまとめて選ぶ）</label>
      ${(['人物','用語','場所','出来事'] as const).map(k=>group('entryIds',k==='人物'?'キャラ':k==='出来事'?'年表の出来事':k,state.entries.filter(e=>e.kind===k))).join('')}
      ${group('organizationIds','組織',(world.organizations as { id: string; name: string }[])||[],'所属や親子のリンクは、選んだ組織とキャラの間だけに付きます。')}
      ${group('graphIds','関係図',(world.graphs as { id: string; name: string }[])||[],'旧図は選んだキャラ・組織だけを掲載。ノードで作る図は、図内の文字と矢印をすべて載せます。')}
      ${group('mapIds','地図',(world.maps as { id: string; name: string }[])||[],'背景画像と選んだ場所のピンを掲載します。画像自体に書かれた地名などは残ります。')}
      ${group('storyIds','小説・プロット',(state.stories||[]).map(s=>({id:s.id,name:`${s.title}（${s.kind}）`})),'選んだ小説・プロットの構成メモと本文を掲載します。')}
      <p class="small muted">最大500項目・30図。画像を多く含む場合は、書き出し前にサイズを確認します。書き出したファイルを渡した相手は、内容のコピーや再共有ができます。</p><div class="export-progress" id="site-export-progress" hidden><div class="export-progress-track"><span></span></div><span class="small muted" id="site-export-progress-label" role="status"></span></div></div><div class="modal-actions row"><span class="small muted" id="site-selection-count" role="status">掲載内容を選んでください</span><button class="b quiet" type="button" data-vclose>キャンセル</button><button class="b primary" type="submit">HTMLを書き出す</button></div></form>`;
      if (typeof Icons !== 'undefined' && Icons && Icons.decorate) Icons.decorate($('viewer'));
      $('viewer').scrollTop = 0;
      $('veil').hidden=false;$('site-title').focus();update();
    }
    function update(): void {
      const form=$('site-export-form') as HTMLFormElement | null;if(!form)return;
      const items=[...form.querySelectorAll<HTMLInputElement>('[data-site-item]')];
      const count=items.filter(input=>input.checked).length,intro=($('site-intro') as HTMLInputElement).checked;
      $('site-selection-count').textContent=`選択 ${count}件${intro?' ＋ 概要':''}`;
      (form.querySelector('[type="submit"]') as HTMLButtonElement).disabled=!count&&!intro;
      // すべて選択できる項目があるときだけ有効。全部選べばオン、一部なら中間、何も選ばなければオフ。
      const all=form.querySelector('#site-select-all') as HTMLInputElement | null;
      if(all){all.disabled=items.length===0;all.checked=items.length>0&&count===items.length;all.indeterminate=count>0&&count<items.length;}
    }
    document.addEventListener('click',(ev)=>{
      const b=(ev.target as Element | null)?.closest?.('button') as HTMLButtonElement | null;if(!b)return;
      if(b.id==='site-export-btn')open();
      if('siteExport'in b.dataset){try{open(JSON.parse(b.dataset.siteExport!));}catch(e){reportError(String((e as Error).message||e));}}
      const group=b.closest('.site-selection');
      if(group&&('siteSelect'in b.dataset||'siteClear'in b.dataset)) {group.querySelectorAll<HTMLInputElement>('[data-site-item]').forEach(input=>input.checked='siteSelect'in b.dataset);update();}
    });
    document.addEventListener('change',(ev)=>{
      const form=(ev.target as Element | null)?.closest?.('#site-export-form') as HTMLFormElement | null;if(!form)return;
      const target = ev.target as HTMLInputElement;
      if(target.id==='site-select-all')form.querySelectorAll<HTMLInputElement>('[data-site-item]').forEach(input=>input.checked=target.checked);
      update();
    });
    document.addEventListener('submit',async (ev)=>{
      const form0 = ev.target as HTMLFormElement;
      if(form0.id!=='site-export-form')return;
      ev.preventDefault();const form=form0;if(form.dataset.submitting)return;
      const selected=(key: string)=>[...form.querySelectorAll<HTMLInputElement>(`[data-site-item="${key}"]:checked`)].map(input=>input.value);
      const selection={title:($('site-title') as HTMLInputElement).value,includeIntro:($('site-intro') as HTMLInputElement).checked,template:($('site-template') as HTMLSelectElement).value,...Object.fromEntries(['entryIds','organizationIds','graphIds','mapIds','storyIds'].map(key=>[key,selected(key)]))};
      const controls=[...$('viewer').querySelectorAll<HTMLInputElement | HTMLButtonElement>('button,input')].map(el=>({el,disabled:el.disabled}));
      const progress=$('site-export-progress') as HTMLElement | null, bar=progress?.querySelector<HTMLElement>('.export-progress-track span'), progressLabel=$('site-export-progress-label');
      const setProgress=(percent: number,text: string)=>{if(progress)progress.hidden=false;if(bar?.style)bar.style.setProperty('--p',String(Math.max(0,Math.min(100,percent))/100));if(progressLabel)progressLabel.textContent=text;};
      let unsubscribe: (() => void) | null = null;
      form.dataset.submitting='1';controls.forEach(({el})=>el.disabled=true);$('site-selection-count').textContent='HTMLを作成しています…';
      setProgress(0,'書き出しの準備をしています…');
      if(typeof api.onExportProgress==='function')unsubscribe=api.onExportProgress((p)=>{
        if(!p)return;
        if(p.phase==='images')setProgress(p.total?80*p.done/p.total:10,`画像を変換しています（${p.done}/${p.total}）`);
        else if(p.phase==='html')setProgress(p.done?100:90,'HTMLを組み立てています…');
      });
      try {
        if(typeof api.exportSite!=='function')throw Error('編集を OK で終えて開発版を閉じ、開き直すと書き出しが使えます。');
        await waitForSaves();
        const result=await api.exportSite(selection);
        if(result?.saved) {$('veil').hidden=true;const skipped=result.skipped||[];toast('閲覧用ページ（HTML）を書き出しました'+(result.kept?`。WebPの画像${result.kept}枚は小さくできず、元の大きさのまま入れました`:'')+(skipped.length?`。読めなかった画像${skipped.length}枚（${skipped.map(s=>s.label).join('、')}）を除きました`:''));}
        else $('site-selection-count').textContent='書き出しを取り消しました。選択は残っています。';
      } catch(error) {reportError(String((error as Error).message||error),form);$('site-selection-count').textContent='選択を残しました。内容を確認して再試行できます。';}
      finally {unsubscribe?.();if(progress)progress.hidden=true;delete form.dataset.submitting;controls.forEach(({el,disabled})=>el.disabled=disabled);}
    });
    // 決定中のEscape・背景クリックで処理や選択を取り残さない。
    for(const type of ['keydown','click'] as const)document.addEventListener(type,(ev)=>{
      if(!$('site-export-form')?.dataset.submitting)return;
      const kev = ev as KeyboardEvent;
      if(type==='keydown'&&kev.key!=='Escape')return;
      if(type==='click'&&(ev.target as Element).id!=='veil'&&!(ev.target as Element).closest?.('[data-vclose]'))return;
      ev.preventDefault();ev.stopImmediatePropagation();
    },true);
    return { open, update };
  }
  return { createSiteExportUI };
});
