/* Fixed viewing code. No network, storage or application API. */
'use strict';
// このファイルは閲覧用HTMLへ、facet-range.ts・search-query.ts・diagram-fit.ts の型を落とした本文のあとに連結される。
// 画面では同じスコープに FacetRange・SearchQuery・DiagramFit が置かれるので、型だけ名前を宣言する（型は消える）。
declare const FacetRange: import('../renderer/facet-range.ts').FacetRangeApi;
declare const SearchQuery: import('../renderer/search-query.ts').SearchQueryApi;
declare const DiagramFit: import('../renderer/diagram-fit.ts').DiagramFitApi;
(() => {
  type Gallery = { show(next: number): void; previous(): void; next(): void; setMode(listMode: boolean): void };
  type GalleryRoot = HTMLElement & { __gallery?: Gallery };
  type DialogCard = HTMLDialogElement & { __gallery?: Gallery };
  type RecordNode = HTMLElement & { dataset: DOMStringMap };
  type FilterCheckbox = HTMLInputElement;
  type FilterInput = HTMLInputElement;
  type Panel = HTMLElement & { hidden: boolean };
  type TabLink = HTMLAnchorElement;
  type NavSearch = HTMLInputElement;
  // 画像は1枚を1回だけ埋め込んである（最初の1か所、data-ouip-id）。番号で指している所（名前の横・図の顔）へ写す。
  for (const [attr, target] of [['data-ouip-src', 'src'], ['data-ouip-href', 'href']] as const)
    for (const node of document.querySelectorAll<HTMLElement>(`[${attr}]`)) {
      const source = document.querySelector<HTMLElement>(`[data-ouip-id="${CSS.escape(node.getAttribute(attr) ?? '')}"]`);
      const uri = source && (source.getAttribute('src') || source.getAttribute('href'));
      if (uri && uri.startsWith('data:image/')) node.setAttribute(target, uri);
    }
  const normalize = (value: unknown): string => String(value).normalize('NFKC').toLocaleLowerCase('ja');
  const catalogs = new Map<HTMLElement, { clear(): void; search: FilterInput }>();
  const panels = [...document.querySelectorAll<Panel>('[data-panel]')], tabLinks = [...document.querySelectorAll<TabLink>('[data-tab-link]')];
  const navSearch = document.querySelector<NavSearch>('[data-nav-search]');
  let current: HTMLElement | null = null;
  function showPanel(panel: HTMLElement | null): void {
    if (!panel || panel === current) return;
    current = panel;
    panels.forEach(p => { p.hidden = p !== panel; });
    tabLinks.forEach(a => a.setAttribute('aria-current', a.hash === '#' + panel.id ? 'page' : 'false'));
    const catalog = catalogs.get(panel);
    if (navSearch) { navSearch.disabled = !catalog; navSearch.value = catalog ? catalog.search.value : ''; navSearch.placeholder = catalog ? '名前・読み・本文' : '分類を選ぶと検索できます'; }
  }
  if (panels.length) document.documentElement.classList.add('tabbed');
  for (const section of document.querySelectorAll<HTMLElement>('[data-catalog]')) {
    const search = section.querySelector<FilterInput>('[data-search]')!;
    const checkboxes = [...section.querySelectorAll<FilterCheckbox>('[data-filter-key], [data-unset-filter]')];
    const rangeInputs = [...section.querySelectorAll<FilterInput>('[data-range-key]')];
    const rangeKeys = [...new Set(rangeInputs.map(input => input.dataset.rangeKey!))];
    const rangeOf = (key: string) => { const box = rangeInputs.filter(input => input.dataset.rangeKey === key); return FacetRange.parse(box.find(i => 'rangeMin' in i.dataset)!.value, box.find(i => 'rangeMax' in i.dataset)!.value); };
    const records = [...section.querySelectorAll<RecordNode>('[data-record]')].map(node => {
      const tags = new Map<string, Set<string>>();
      for (const tag of node.querySelectorAll<HTMLElement>('[data-tag-key]')) {
        if (!tags.has(tag.dataset.tagKey!)) tags.set(tag.dataset.tagKey!, new Set());
        tags.get(tag.dataset.tagKey!)!.add(tag.dataset.tagValue!);
      }
      return {node, tags, search: normalize(node.textContent), unset: node.dataset.unset === 'true'};
    });
    function matches(record: { node: HTMLElement; tags: Map<string, Set<string>>; search: string; unset: boolean }, selected: FilterCheckbox[], ignoreKey: string | null | undefined): boolean {
      if (!SearchQuery.allWords(record.search, search.value)) return false;
      if (!rangeKeys.every(key => key === ignoreKey || FacetRange.matches([...(record.tags.get(key) || [])], rangeOf(key)))) return false;
      const groups = new Map<string | null, string[]>();
      for (const checkbox of selected) {
        const key: string | null = checkbox.hasAttribute('data-unset-filter') ? null : checkbox.dataset.filterKey ?? null;
        if (key === ignoreKey) continue;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(checkbox.value);
      }
      return [...groups].every(([key, values]) => key === null ? record.unset : values.some(value => record.tags.get(key)?.has(value)));
    }
    function update(): void {
      const selected = checkboxes.filter(checkbox => checkbox.checked);
      let visible = 0;
      for (const record of records) {
        record.node.hidden = !matches(record, selected, undefined);
        if (!record.node.hidden) visible++;
      }
      for (const checkbox of checkboxes) {
        const key: string | null = checkbox.hasAttribute('data-unset-filter') ? null : checkbox.dataset.filterKey ?? null;
        const count = records.filter(record => matches(record, selected, key) &&
          (key === null ? record.unset : record.tags.get(key)?.has(checkbox.value))).length;
        checkbox.disabled = !count && !checkbox.checked;
        checkbox.parentElement!.querySelector<HTMLElement>('[data-facet-count]')!.textContent = `(${count})`;
      }
      for (const key of rangeKeys) {
        const range = rangeOf(key), count = records.filter(record => matches(record, selected, key) && [...(record.tags.get(key) || [])].some(v => FacetRange.number(v) !== null) && FacetRange.matches([...(record.tags.get(key) || [])], range)).length;
        rangeInputs.find(input => input.dataset.rangeKey === key)!.closest('fieldset')!.querySelector<HTMLElement>('[data-range-count]')!.textContent = `${count}件`;
      }
      const activeRanges = rangeKeys.filter(key => FacetRange.active(rangeOf(key))).length;
      section.querySelector<HTMLElement>('[data-selected]')!.textContent = `選択 ${selected.length + activeRanges}`;
      section.querySelector<HTMLElement>('[data-result]')!.textContent = `${visible} / ${records.length}件`;
      section.querySelector<HTMLElement>('[data-empty]')!.hidden = visible !== 0;
      for (const button of section.querySelectorAll<HTMLButtonElement>('[data-clear]')) button.disabled = !search.value && !selected.length && !activeRanges;
      for (const group of section.querySelectorAll<HTMLElement>('[data-year-group]')) group.hidden = ![...group.querySelectorAll<HTMLElement>('[data-record]')].some(node => !node.hidden);
      for (const group of section.querySelectorAll<HTMLElement>('[data-era-group]')) group.hidden = ![...group.querySelectorAll<HTMLElement>('[data-year-group]')].some(node => !node.hidden);
    }
    function clear(): void {
      search.value = '';
      checkboxes.forEach(checkbox => { checkbox.checked = false; });
      rangeInputs.forEach(input => { input.value = ''; });
      if (navSearch && current === section) navSearch.value = '';
      update();
    }
    search.addEventListener('input', update);
    checkboxes.forEach(checkbox => checkbox.addEventListener('change', update));
    rangeInputs.forEach(input => input.addEventListener('change', update));
    section.querySelectorAll<HTMLElement>('[data-clear]').forEach(button => button.addEventListener('click', () => { clear(); search.focus(); }));
    catalogs.set(section, {clear, search});
    update();
  }
  // 詳細はカードの中で開かず、ダイアログで全文を出す。カードの大きさを崩さない。
  const dialog = document.createElement('dialog') as DialogCard;
  dialog.className = 'entry-dialog sui-dialog'; dialog.setAttribute('aria-labelledby', 'entry-dialog-title');
  document.body.append(dialog);
  let opener: HTMLElement | null = null;
  // from: 図から開いたときのリンク。閉じるとそこへ戻る。
  // 複数画像の詳細: 画像を1枚ずつ大きく見せ、← → と一覧で切り替える。
  function enhanceGallery(root: GalleryRoot): void {
    const gallery = root.querySelector<HTMLElement>('[data-entry-gallery]');
    if (!gallery) return;
    const items = [...gallery.querySelectorAll<HTMLElement>('[data-gallery-item]')].map((figure) => {
      const img = figure.querySelector<HTMLImageElement>('img');
      return { src: img?.getAttribute('src') || '', alt: img?.alt || '', caption: figure.dataset.caption || '' };
    }).filter((item) => item.src);
    if (items.length < 2) return;
    const viewer = document.createElement('div'); viewer.className = 'entry-gallery-viewer';
    viewer.innerHTML = '<div class="entry-gallery-stage"><button type="button" class="sui-button sui-tertiary arrow" data-gallery-prev aria-label="前のイラスト">‹</button><div class="entry-gallery-frame"><img class="entry-gallery-image" alt=""></div><button type="button" class="sui-button sui-tertiary arrow" data-gallery-next aria-label="次のイラスト">›</button></div><p class="entry-gallery-caption"></p><p class="entry-gallery-counter"></p><div class="entry-gallery-toolbar"><button type="button" class="sui-button sui-tertiary" data-gallery-list>一覧</button></div>';
    gallery.hidden = true;
    gallery.parentNode!.insertBefore(viewer, gallery);
    const stage = viewer.querySelector<HTMLElement>('.entry-gallery-stage')!, image = viewer.querySelector<HTMLImageElement>('.entry-gallery-image')!, caption = viewer.querySelector<HTMLElement>('.entry-gallery-caption')!, counter = viewer.querySelector<HTMLElement>('.entry-gallery-counter')!, list = viewer.querySelector<HTMLButtonElement>('[data-gallery-list]')!;
    let index = 0;
    const show = (next: number) => {
      index = (next + items.length) % items.length;
      image.src = items[index]!.src; image.alt = items[index]!.alt;
      caption.textContent = items[index]!.caption; caption.hidden = !items[index]!.caption;
      counter.textContent = `${index + 1} / ${items.length}`;
    };
    const setMode = (listMode: boolean) => {
      gallery.hidden = !listMode; stage.hidden = listMode; caption.hidden = listMode || !items[index]!.caption; counter.hidden = listMode;
      list.textContent = listMode ? '大きく見る' : '一覧';
    };
    viewer.querySelector<HTMLElement>('[data-gallery-prev]')!.addEventListener('click', () => show(index - 1));
    viewer.querySelector<HTMLElement>('[data-gallery-next]')!.addEventListener('click', () => show(index + 1));
    list.addEventListener('click', () => setMode(Boolean(gallery.hidden)));
    gallery.querySelectorAll<HTMLElement>('[data-gallery-item]').forEach((figure, i) => figure.addEventListener('click', () => { show(i); setMode(false); }));
    root.__gallery = { show, previous: () => show(index - 1), next: () => show(index + 1), setMode };
    show(0);
  }
  function showEntry(card: HTMLElement, from: HTMLElement | null = null): void {
    const bar = document.createElement('div'); bar.className = 'entry-dialog-bar';
    const close = document.createElement('button'); close.type = 'button'; close.className = 'sui-button sui-tertiary sm'; close.textContent = from ? '閉じて図に戻る' : '閉じる';
    close.addEventListener('click', () => dialog.close()); bar.append(close);
    const parts: Node[] = [bar];
    const gallery = card.querySelector('[data-entry-gallery]');
    const picture = card.querySelector<HTMLImageElement>('img.entry-image');
    if (picture && !gallery) {
      const full = picture.cloneNode() as HTMLImageElement; full.removeAttribute('style'); full.className = 'entry-dialog-image'; full.loading = 'eager'; parts.push(full);
      if (card.dataset.imageCaption) { const caption = document.createElement('p'); caption.className = 'entry-dialog-image-caption'; caption.textContent = card.dataset.imageCaption; parts.push(caption); }
    }
    if (card.matches('.organization-card')) {
      const org = card.cloneNode(true) as HTMLElement; org.removeAttribute('id'); org.querySelector<HTMLElement>('h3')!.id = 'entry-dialog-title';
      parts.push(org);
    } else {
      const head = card.querySelector<HTMLElement>('.card-head')!.cloneNode(true) as HTMLElement;
      head.querySelector<HTMLElement>('h3')!.id = 'entry-dialog-title';
      for (const empty of head.querySelectorAll<HTMLElement>('.reading:empty, .description:empty, .unset-slot:empty')) empty.remove();
      parts.push(head);
      const body = card.querySelector<HTMLElement>('.entry-body')?.cloneNode(true) as HTMLElement | undefined;
      if (body) { body.querySelector<HTMLElement>('.back-link')?.remove(); parts.push(body); }
    }
    dialog.replaceChildren(...parts);
    enhanceGallery(dialog);
    opener = from || card.querySelector<HTMLElement>('.entry-detail > summary');
    if (!dialog.open) dialog.showModal();
    close.focus();
  }
  dialog.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target === dialog) dialog.close();
    // 詳細の中のリンクで別の分類へ移るときは、ダイアログを閉じてから移る。
    else if (target.closest('a[href^="#"]')) { opener = null; dialog.close(); }
  });
  dialog.addEventListener('keydown', (event) => {
    const key = event as KeyboardEvent;
    if (!dialog.__gallery || key.altKey || key.ctrlKey || key.metaKey || (key.target as HTMLElement).closest?.('input,textarea,select')) return;
    if (key.key === 'ArrowLeft') { key.preventDefault(); dialog.__gallery.previous(); }
    else if (key.key === 'ArrowRight') { key.preventDefault(); dialog.__gallery.next(); }
  });
  // 図の中のリンクは分類のタブを移らず、その場で詳細を出す。閉じれば図の同じ位置に戻る。
  document.addEventListener('click', (event) => {
    const link = (event.target as HTMLElement).closest('[data-diagram] a') as HTMLElement | null;
    const href = link?.getAttribute('href') || '';
    if (!href.startsWith('#')) return;
    let card: HTMLElement | null;
    try { card = document.getElementById(decodeURIComponent(href.slice(1))); } catch (_) { return; }
    if (!card?.matches('[data-record], .organization-card')) return;
    event.preventDefault(); event.stopPropagation();
    showEntry(card, link);
  }, true);
  dialog.addEventListener('close', () => { if (opener?.isConnected) opener.focus({preventScroll: true}); opener = null; });
  document.addEventListener('click', (event) => {
    const summary = (event.target as HTMLElement).closest('.entry-detail > summary') as HTMLElement | null;
    if (!summary) return;
    event.preventDefault(); showEntry(summary.closest('[data-record]') as HTMLElement);
  });
  // 表示（カードの大きさ、小・中・大）。閲覧用では保存しない。
  const sizes = [...document.querySelectorAll<HTMLButtonElement>('[data-card-size]')];
  sizes.forEach(button => button.addEventListener('click', () => {
    document.documentElement.dataset.cardSize = button.dataset.cardSize;
    sizes.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
  }));

  // Hash links work without JS. With JS, reveal filtered cross-link targets.
  function revealHash(focus: boolean): void {
    let key: string;
    try { key = decodeURIComponent(location.hash.slice(1)); } catch (_) { return; }
    const target = document.getElementById(key);
    if (!target) return;
    const panel = target.closest('[data-panel]') as HTMLElement | null;
    if (panel) showPanel(panel);
    if (target === panel) { window.scrollTo(0, 0); return; }
    const section = target.closest('[data-catalog]') as HTMLElement | null;
    if (target.matches('[data-record]')) {
      if (target.hidden) catalogs.get(section!)?.clear();
      if (target.querySelector('[data-entry-detail]')) showEntry(target);
    }
    for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor.tagName === 'DETAILS') (ancestor as HTMLDetailsElement).open = true;
    }
    if (focus && target.matches('[data-record], .organization-card')) {
      target.setAttribute('tabindex', '-1');
      target.focus({preventScroll: true});
    }
    target.scrollIntoView({block: 'start'});
  }
  window.addEventListener('hashchange', () => revealHash(true));
  document.addEventListener('click', (event) => {
    const link = (event.target as HTMLElement).closest('a[href^="#"]') as HTMLAnchorElement | null;
    if (link && link.hash === location.hash) revealHash(true);
  });
  if (location.hash) revealHash(false);
  if (!current && panels.length) showPanel(panels[0]!);
  // 上の検索は、開いている分類の検索欄へそのまま渡す。
  navSearch?.addEventListener('input', () => {
    const catalog = current ? catalogs.get(current) : undefined; if (!catalog) return;
    catalog.search.value = navSearch.value; catalog.search.dispatchEvent(new Event('input'));
  });
  // 狭い画面では、一覧を先に見せるため絞り込みを閉じて始める。
  if (window.matchMedia && !window.matchMedia('(min-width: 1000px)').matches) document.querySelectorAll<HTMLDetailsElement>('.tag-filter').forEach(d => { d.open = false; });
  // 固定のナビの高さを測り、絞り込みの列の固定位置に使う（折り返しで高さが変わるため）。
  const nav = document.querySelector<HTMLElement>('.site-nav');
  if (nav && typeof ResizeObserver === 'function') new ResizeObserver(() => document.documentElement.style.setProperty('--nav-h', nav.offsetHeight + 'px')).observe(nav);

  // 図は最初から枠いっぱいに収める（100%＝全体が見える大きさ）。0〜4倍の範囲で拡大縮小できる。
  for (const figure of document.querySelectorAll<HTMLElement>('[data-diagram]')) {
    const canvas = figure.querySelector<HTMLElement>('.diagram-canvas')!;
    const viewport = figure.querySelector<HTMLElement>('.diagram-viewport')!;
    const output = figure.querySelector<HTMLElement>('[data-zoom-value]')!;
    const box = canvas.querySelector<SVGSVGElement>('svg')?.viewBox?.baseVal;
    const aspect = box && box.height > 0 ? box.width / box.height : 1.5;
    const MAX = 4;
    let scale = 1, fitted = 0;
    const buttons = [...figure.querySelectorAll<HTMLButtonElement>('[data-zoom]')];
    function apply(resetScroll: boolean): void {
      if (fitted) canvas.style.width = `${Math.floor(fitted * scale)}px`;
      output.textContent = `${Math.round(scale * 100)}%`;
      buttons.find(button => button.dataset.zoom === 'out')!.disabled = scale <= 1;
      buttons.find(button => button.dataset.zoom === 'in')!.disabled = scale >= MAX;
      if (resetScroll) { viewport.scrollLeft = 0; viewport.scrollTop = 0; }
    }
    // 隠れた分類では大きさが取れない。表示されたときに測り直す。
    function measure(): boolean {
      if (!viewport.clientWidth || !viewport.clientHeight) return false;
      fitted = DiagramFit.fitWidth(viewport.clientWidth, viewport.clientHeight, aspect);
      return fitted > 0;
    }
    function zoom(action: string | undefined): void {
      if (action === 'reset' || !fitted) measure();
      scale = action === 'reset' ? 1 : Math.max(1, Math.min(MAX, scale + (action === 'in' ? 0.25 : -0.25)));
      apply(action === 'reset');
    }
    buttons.forEach(button => button.addEventListener('click', () => zoom(button.dataset.zoom)));
    viewport.addEventListener('keydown', (event) => {
      const key = event as KeyboardEvent;
      if (key.target !== viewport || key.altKey || key.metaKey) return;
      if (['+', '=', '-', '0'].includes(key.key)) {
        key.preventDefault();
        zoom(key.key === '0' ? 'reset' : key.key === '-' ? 'out' : 'in');
      }
    });
    const refit = () => { if (measure()) apply(false); };
    if (typeof ResizeObserver === 'function') new ResizeObserver(refit).observe(viewport);
    window.addEventListener('resize', refit);
    measure(); apply(true);
  }
  document.querySelectorAll<HTMLElement>('[data-tools]').forEach(node => { node.hidden = false; });
})();
