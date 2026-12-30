// 開発用の実Electron確認。通常データ・起動中のウィンドウには触れない。
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { spawn, execFile } = require("node:child_process");
const { once } = require('node:events');
async function stopOwnedChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  // 自分がspawnしたPIDの子だけを対象にする。既存開発版は名前で停止しない。
  await new Promise(resolve => execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {windowsHide:true, timeout:8000}, () => resolve()));
  if (child.exitCode === null && child.signalCode === null) {
    await Promise.race([once(child, 'close'), new Promise((_, reject) => setTimeout(() => reject(Error('owned Electron did not stop: ' + child.pid)), 3000))]);
  }
}
const { Store } = require("../lib/store.ts");
function testPNG() {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const b of body) { crc ^= b; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
    const size = Buffer.alloc(4), end = Buffer.alloc(4);
    size.writeUInt32BE(data.length); end.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([size, body, end]);
  };
  const width=120,height=80,header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const pixels=Buffer.alloc((width*4+1)*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*(width*4+1)+1+x*4;pixels[i]=108;pixels[i+1]=196;pixels[i+2]=180;pixels[i+3]=255;}
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", header), chunk("IDAT", require("node:zlib").deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}

// Serialized into the owned renderer for optional screenshots only.
async function screenshotView(action, name) {
  const $ = id => document.getElementById(id);
  const assert = (ok, message) => { if (!ok) throw Error('capture ' + name + ': ' + message); };
  const graphView = name === 'graph' || name === 'graph-node' || name === 'light-graph';
  const attrView = name === 'attributes' || name === 'attributes-views' || name === 'attributes-promote';
  const detailView = name === 'detail';
  const visible = el => {
    if (!el || el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect(), css = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && css.display !== 'none' && css.visibility !== 'hidden';
  };
  if (action === 'save') {
    assert(!window.__ouipCaptureSession, 'capture already active');
    window.__ouipCaptureSession = {
      page, bookTab, kind, q, cur, statsEditors, penMode, imageEdit, imageDrag, freeGraphConnect,
      diagrams: {...selectedDiagram},
      queries: structuredClone(tabQueries), filters: structuredClone(sel),
      facetStates: new Map(viewState.opens),
      boardOpen: !$('wspanel').hidden, boardMode: BoardShareUI.state.mode, bsel, linking, lsel,
      nodes: ['drawer', 'viewer'].map(id => ({ id, children: [...$(id).childNodes], className: $(id).className, hidden: $(id).hidden, scrollTop: $(id).scrollTop })),
      veilHidden: $('veil').hidden, noticeHidden: $('update-notice').hidden, scrollX, scrollY
    };
    return;
  }
  if (action === 'restore') {
    const saved = window.__ouipCaptureSession;
    if (!saved) return;
    $('veil').hidden = true; imageEdit = null; imageDrag = null; $('viewer').classList.remove('crop-editor');
    // Restore original DOM nodes, retaining draft values/listeners and the final editor shot.
    ({ page, bookTab, kind, q, cur, statsEditors, penMode, bsel, linking, lsel } = saved);
    for (const [target, source] of [[tabQueries, saved.queries], [sel, saved.filters]]) {
      for (const key of Object.keys(target)) delete target[key];
      Object.assign(target, source);
    }
    Object.assign(selectedDiagram, saved.diagrams); freeGraphConnect = saved.freeGraphConnect;
    $('facets').replaceChildren();
    viewState.opens.clear(); saved.facetStates.forEach((value, key) => viewState.opens.set(key, value));
    $('q').value = q; render();
    BoardShareUI.close(); toggleBoard(saved.boardOpen);
    if (saved.boardMode === 'presentation') BoardShareUI.setPresentation(true);
    else if (saved.boardMode === 'expanded') BoardShareUI.setExpanded(true);
    for (const node of saved.nodes) {
      $(node.id).replaceChildren(...node.children);
      $(node.id).className = node.className; $(node.id).hidden = node.hidden;
      $(node.id).scrollTop = node.scrollTop;
    }
    imageEdit = saved.imageEdit; imageDrag = saved.imageDrag;
    $('veil').hidden = saved.veilHidden; $('update-notice').hidden = saved.noticeHidden;
    scrollTo(saved.scrollX, saved.scrollY); delete window.__ouipCaptureSession;
    return;
  }
  if (action === 'prepare') {
    await writes.idle(); await timelineController.waitForSave();
    OuipTheme.set(name.startsWith('light') ? 'light' : 'dark'); OuipTheme.setAccent(name === 'appearance' ? 'teal' : 'blue'); OuipTheme.setBase(name === 'appearance' ? 'beige' : 'neutral'); OuipTheme.setContrast(name === 'contrast' ? 'more' : 'auto'); paintThemeChoice();
    // Clear test-owned transient UI, never stored entries/graphs/board data.
    $('veil').hidden = true; $('viewer').replaceChildren();
    $('viewer').classList.remove('image-editor'); $('viewer').classList.remove('crop-editor'); $('viewer').scrollTop = 0;
    imageEdit = null; imageDrag = null; statsEditors = null; cur = null;
    $('drawer').hidden = true; $('drawer').replaceChildren();
    $('drawer').classList.remove('editor-expanded'); $('drawer').scrollTop = 0;
    BoardShareUI.close(); toggleBoard(false);
    bsel = null; linking = null; lsel = null; bdrag = null;
    ndrag = null; pan = null; penStart = null; penMode = false; freeGraphDrag = null; freeGraphConnect = null; timelineController.clearDrag();
    clearTimeout(toast.h); $('toast').hidden = true; $('update-notice').hidden = true;
    page = name === 'story' ? 'story' : name === 'header' || name === 'appearance' ? 'world' : 'book';
    const tab = name === 'timeline' ? '出来事' : name === 'map' ? 'maps' : name === 'status' ? 'statuses' : graphView || name === 'organization' || name === 'diagram-canvas' ? 'graphs' : '人物';
    assert(document.documentElement.dataset.theme === (name.startsWith('light') ? 'light' : 'dark'), 'capture theme not applied');
    assert(document.documentElement.dataset.contrast === (name === 'contrast' ? 'more' : 'normal'), 'capture contrast not applied');
    selectBookTab(tab); q = ''; tabQueries[tab] = ''; sel[tab] = {}; $('q').value = '';
    if (graphView) {
      const graph = S.world.graphs.find(g => g.format === 'free' && g.nodes.length >= 2 && g.edges.length);
      assert(graph, 'missing populated free diagram'); selectedDiagram.graphs = graph.id;
    }
    if (name === 'diagram-canvas') {
      const graph = S.world.graphs.find(g => g.format === 'canvas' && (g.items || []).length >= 2);
      assert(graph, 'missing canvas diagram'); selectedDiagram.graphs = graph.id;
    }
    if (name === 'map') {
      const map = S.world.maps.find(m => m.image) || S.world.maps[0];
      assert(map, 'missing map'); selectedDiagram.maps = map.id;
    }
    if (name === 'organization') {
      const graph = S.world.graphs.find(g => g.format !== 'free' && g.groupDisplay === 'frames' && g.organizationIds?.length);
      assert(graph, 'missing legacy organization frame'); selectedDiagram.graphs = graph.id;
    }
    if (name === 'empty') { q = '一致しない撮影用の言葉'; tabQueries[tab] = q; $('q').value = q; }
    render(); scrollTo(0, 0);
    if (attrView) openAttributes(name === 'attributes-views' ? 'views' : name === 'attributes-promote' ? 'promote' : 'list');
    if (detailView) {
      const person = S.entries.find((e) => e.kind === '人物' && e.desc) || S.entries.find((e) => e.kind === '人物');
      assert(person, 'missing person for detail capture');
      const filter = $('facets').querySelector('details'); if (filter) filter.open = true;
      openEntry(person.id);
      const prose = $('drawer').querySelector('.desc');
      assert(prose, 'detail description missing');
      const proseStyle = getComputedStyle(prose);
      assert(proseStyle.fontFamily.includes('Gen Interface JP Variable') && Number(proseStyle.fontWeight) === 400, 'detail prose uses the shared body face');
    }
    if (name === 'image') {
      const person = S.entries.find(e => e.kind === '人物' && e.image);
      assert(person, 'missing character image');
      openEntry(person.id);
      document.querySelector('[data-edit]').click();
      document.querySelector('[data-edit-crops]').click();
      assert($('viewer').classList.contains('crop-editor'), 'crop editor not opened');
    }
    if (name === 'tags' || name === 'tags-closed') {
      // 閉じたときは、選んだ条件がチップで見えること（2026-11-01）。
      if (name === 'tags-closed') {
        const pick = document.querySelector('#facets .f[data-fc][data-fv]:not([disabled])');
        if (pick) { (sel[tab] ??= {})[pick.dataset.fc] ??= new Set(); sel[tab][pick.dataset.fc].add(pick.dataset.fv); render(); }
      }
      const group = $('facets').querySelector('details');
      assert(group, 'missing tag filters'); group.open = name === 'tags';
    }
    if (name === 'organization') {
      const graph = activeDiagram('graphs');
      Object.assign(camera('graphs:' + graph.id), organizationCameraFit(graph));
      applyCamera(document.querySelector('#bookbody svg[data-camera]'));
      document.querySelector('[data-organization-node]').focus({preventScroll:true});
    }
    if (name === 'graph-node') {
      const node = document.querySelector('[data-free-node]'); assert(node, 'missing free node');
      node.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',bubbles:true,cancelable:true}));
      assert($('free-node-form'), 'node editor did not open');
    }
    if (name === 'appearance') openSettings('appearance');
    await document.fonts.ready;
    for (const img of [...document.images].filter(visible)) {
      if (!img.complete || !img.naturalWidth) await img.decode();
      assert(img.complete && img.naturalWidth > 0, 'image not decoded: ' + img.src);
    }
    // Main harness shows inactive/disables throttling before requesting frames.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await new Promise(resolve => setTimeout(resolve, 220)); // existing 180ms entrance animation
  }
  if (name !== 'image' && !detailView) assert($('drawer').hidden && cur === null && statsEditors === null, 'drawer/editor remains open');
  assert($('wspanel').hidden && !BoardShareUI.state.readOnly && !BoardShareUI.state.busy && !bsel && !linking && !lsel, 'board state remains active');
  assert(!document.querySelector('#viewer #graph-arrange-form'), 'stale alignment modal');
  const image = name === 'image', modal = image || name === 'graph-node' || attrView;
  assert($('veil').hidden === !(modal || name === 'appearance'), 'unexpected modal/image state');
  assert(page === (name === 'story' ? 'story' : name === 'header' || name === 'appearance' ? 'world' : 'book'), 'wrong page: ' + page);
  assert(document.querySelector('[data-page][aria-current="page"]')?.dataset.page === page, 'selected page mismatch');
  let marker;
  if (name === 'status' || name === 'timeline' || name === 'map' || name === 'empty' || name === 'light' || name === 'contrast' || graphView || name === 'organization' || name === 'diagram-canvas' || name === 'tags' || name === 'tags-closed' || image || attrView || detailView) {
    const tab = name === 'timeline' ? '出来事' : name === 'map' ? 'maps' : name === 'status' ? 'statuses' : name === 'image' || name.startsWith('tags') || name === 'empty' || name === 'light' || name === 'contrast' || attrView || detailView ? '人物' : 'graphs';
    assert(bookTab === tab && visible($('p-book')) && !visible($('p-world')), 'wrong book tab: ' + bookTab);
    const selected = $('booktabs').querySelector('[aria-selected="true"]');
    assert(selected && (selected.dataset.kind || selected.dataset.bookTab) === tab, 'selected tab mismatch');
    marker = detailView ? $('drawer') : attrView ? $('viewer').querySelector('.attr-body') : name === 'image' ? $('viewer').querySelector('[data-crop-stage]') : name === 'status' ? document.querySelector('#bookbody .status-sets-tools') : name === 'contrast' ? document.querySelector('#bookbody .entries') : name.startsWith('tags') || name === 'light' ? $('facets') : name === 'empty' ? document.querySelector('#bookbody .empty-state') : name === 'map' ? document.querySelector('#bookbody svg[data-camera^="maps:"]') : name === 'timeline' ? document.querySelector('#bookbody .timeline-layout') : name === 'graph-node' ? $('free-node-form') : name === 'diagram-canvas' ? document.querySelector('#bookbody [data-dg-shell]') : document.querySelector(name === 'organization' ? '#bookbody .organization-graph svg[data-camera]' : '#bookbody svg.free-graph[data-camera^="graphs:"]');
    if (image) assert($('viewer').classList.contains('crop-editor') && $('viewer').querySelector('[data-crop-window]'), 'crop editor not rendered');
    if (attrView) {
      assert($('viewer').classList.contains('attributes-viewer') && document.querySelectorAll('[data-attr-page]').length === 3, 'attribute manager not rendered');
      assert($('viewer').scrollWidth <= $('viewer').clientWidth + 1, 'attribute manager overflows horizontally');
      if (name === 'attributes') assert(document.querySelectorAll('[data-attr-row]').length > 0, 'attribute definitions not listed');
      if (name === 'attributes-views') assert(document.querySelectorAll('[data-attr-view-check]').length > 0, 'view membership not listed');
      if (name === 'attributes-promote') assert(document.querySelector('.attr-promote-table, .empty-state'), 'promotion candidates not listed');
    }
    if (name === 'organization') {
      const frames = [...document.querySelectorAll('[data-organization-frame] text')];
      const nodes = [...document.querySelectorAll('[data-node]')];
      assert(frames.length && nodes.length, 'legacy heading/node fixture absent');
      for (const label of frames) {
        const l = label.getBoundingClientRect();
        for (const node of nodes) {
          const n = node.getBoundingClientRect();
          assert(l.right <= n.left || n.right <= l.left || l.bottom + 2 <= n.top || n.bottom <= l.top, 'organization heading overlaps node');
        }
      }
    }
    if (graphView) assert(document.querySelector('#bookbody [data-free-node]'), 'free diagram nodes not rendered');
    if(name==='graph-node') {
      const form=$('free-node-form'),submit=form.querySelector('[type=submit]'),r=submit.getBoundingClientRect();
      assert(r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth,'free node decision outside viewport');
      assert($('viewer').scrollWidth<=$('viewer').clientWidth+1,'free node modal horizontally overflows');
    }
  } else if (name === 'story') {
    assert(visible($('p-story')) && !visible($('p-book')) && !visible($('p-world')), 'story workspace not rendered');
    marker = $('p-story').querySelector('.story-shell');
  } else {
    assert(visible($('p-world')) && !visible($('p-book')), 'overview not rendered');
    if (name === 'appearance') {
      assert(!$('veil').hidden && $('viewer').classList.contains('settings-viewer') && document.querySelector('[data-accent-choice="teal"]').getAttribute('aria-pressed') === 'true', 'appearance settings not open with teal');
      marker = $('viewer').querySelector('[data-settings-pane="appearance"]');
    } else marker = $('world-image').querySelector('img');
  }
  assert(visible(marker), 'requested view marker not rendered');
  const r = marker.getBoundingClientRect();
  assert(r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight, 'view marker outside viewport');
  const x = (Math.max(0, r.left) + Math.min(r.right, innerWidth)) / 2;
  const y = (Math.max(0, r.top) + Math.min(r.bottom, innerHeight)) / 2;
  const front = document.elementFromPoint(x, y);
  assert(front && (front === marker || marker.contains(front) || front.contains(marker)), 'view marker occluded: ' + JSON.stringify({point:[x,y],marker:[r.x,r.y,r.width,r.height],front:front?.outerHTML?.slice(0,220)}));
  return { requested: name, page, bookTab, modal: image ? 'crop-editor' : name === 'graph-node' ? 'free-node-form' : 'none', marker: marker.id || marker.tagName, viewport: [innerWidth, innerHeight], visibility: document.visibilityState };
}

// Runs in the generated main harness, after (and outside) all smoke stages.
async function captureViews(w, execute, rendererSource, artifactBase) {
  const fs = require('node:fs/promises');
  const { createHash } = require('node:crypto');
  const names = ['tags', 'tags-closed', 'empty', 'light', 'light-graph', 'contrast', 'appearance', 'status', 'timeline', 'map', 'graph', 'graph-node', 'organization', 'diagram-canvas', 'story', 'header', 'attributes', 'attributes-views', 'attributes-promote', 'detail', 'image'];
  const hashes = new Map();
  const bounded = async (label, fn) => {
    let timer;
    try {
      return await Promise.race([Promise.resolve().then(fn), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(label + ' timed out')), 6500);
      })]);
    } finally { clearTimeout(timer); }
  };
  const view = (action, name) => execute('(' + rendererSource + ')(' + JSON.stringify(action) + ',' + JSON.stringify(name) + ')');
  const focused = w.isFocused();
  const backgroundThrottling = w.webContents.getBackgroundThrottling();
  try {
    // Windows' windowsHide and occlusion can leave capturePage with an old compositor frame.
    // Never focus()/show()/restore(): showInactive plus non-focusable is test-window-only.
    w.webContents.setBackgroundThrottling(false);
    if (!w.isVisible() || w.isMinimized()) w.showInactive();
    console.log('CAPTURE WINDOW: ' + JSON.stringify({ visible: w.isVisible(), focused: w.isFocused(), previouslyFocused: focused, focusable: w.isFocusable() }));
    await bounded('capture save', () => view('save'));
    for (const name of names) {
      const output = artifactBase + '-' + name + '.png';
      try {
        // Remove only this run's named optional output so an old file cannot masquerade as success.
        await fs.rm(output, { force: true });
        const info = await bounded(name + ' prepare/paint', () => view('prepare', name));
        if (name === 'tags') {
          await execute(`document.querySelector('#facets summary').focus()`);
          for (const keyCode of ['Enter', 'Space']) {
            const before = await execute(`document.querySelector('#facets details').open`);
            w.webContents.sendInputEvent({type:'keyDown',keyCode});
            w.webContents.sendInputEvent({type:'char',keyCode:keyCode === 'Enter' ? '\r' : ' '});
            w.webContents.sendInputEvent({type:'keyUp',keyCode});
            await new Promise(r => setTimeout(r, 80));
            const after = await execute(`document.querySelector('#facets details').open`);
            if (after === before) throw Error('native tag disclosure key failed: ' + keyCode);
          }
          console.log('PASS: tag disclosure native Enter/Space keyboard toggle');
        }
        console.log('CAPTURE VIEW: ' + JSON.stringify(info));
        // Discard a priming capture: acquire compositor/capturer activity before the evidence frame.
        await bounded(name + ' prime compositor', () => w.webContents.capturePage(undefined, { stayHidden: false, stayAwake: true }));
        let accepted = false;
        for (let attempt = 1; attempt <= 3; attempt++) {
          await bounded(name + ' repaint', async () => {
            await execute('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
            // 画面の切替は短い動きで入る。撮影は落ち着いた姿で撮るため、短い動きだけ終わらせる。
            await execute('document.getAnimations().filter(a=>{const d=a.effect?.getTiming?.().duration;return typeof d==="number"&&d<=500}).forEach(a=>{try{a.finish()}catch(_){}})');
            await new Promise(r => setTimeout(r, 80));
          });
          const before = await bounded(name + ' pre-capture assertion', () => view('assert', name));
          const img = await bounded(name + ' capturePage', () => w.webContents.capturePage(undefined, { stayHidden: false, stayAwake: true }));
          const after = await bounded(name + ' post-capture assertion', () => view('assert', name));
          if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('rendered view changed during capture');
          if (img.isEmpty()) throw Error('empty capture');
          const png = img.toPNG(), size = img.getSize();
          const hash = createHash('sha256').update(img.toBitmap()).digest('hex');
          const duplicate = hashes.get(hash);
          if (duplicate) {
            console.warn('CAPTURE RETRY: ' + name + ' duplicates ' + duplicate + '; attempt=' + attempt + '; sha256=' + hash);
            continue;
          }
          if (!size.width || !size.height || png.length < 8) throw Error('invalid screenshot dimensions/PNG');
          await fs.writeFile(output, png); hashes.set(hash, name); accepted = true;
          console.log('CAPTURE: ' + JSON.stringify({ ...after, output, size, bytes: png.length, bitmapSHA256: hash, attempt }));
          break;
        }
        if (!accepted) throw Error('screenshot identical to another requested view after 3 paints');
      } catch (e) {
        console.error('CAPTURE FAILED: ' + name + ': ' + e.stack);
        try { const debug = await w.webContents.capturePage(undefined, { stayHidden: false, stayAwake: true }); await fs.writeFile(artifactBase + '-' + name + '-failed.png', debug.toPNG()); }
        catch (debugError) { console.error('CAPTURE DEBUG FAILED: ' + debugError.message); }
      }
    }
    if (hashes.size !== names.length) console.error('CAPTURE FAILED: distinct outputs=' + hashes.size + '/' + names.length);
    else console.log('CAPTURE SUMMARY: distinct outputs=' + hashes.size + '/' + names.length);
    const savedSize = w.getContentSize(), savedZoom = w.webContents.getZoomFactor();
    try {
      for (const [width,height,zoom] of [[2560,1300,1],[1280,860,1.5],[720,520,1.5]]) {
        w.setContentSize(width,height); w.webContents.setZoomFactor(zoom);
        await execute(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
        await execute(`(() => {
          const c=$('viewer').querySelector('[data-crop-stage]'),close=$('viewer').querySelector('[data-crop-close]');
          const r=c.getBoundingClientRect(),a=close.getBoundingClientRect();
          if(a.top<0||a.bottom>innerHeight||a.right>innerWidth||r.height<10||r.width<10||r.top<0||$('viewer').scrollWidth>$('viewer').clientWidth+1)throw Error('crop editor frame/actions overflow '+JSON.stringify({viewport:[innerWidth,innerHeight],close:[a.x,a.y,a.width,a.height],frame:[r.x,r.y,r.width,r.height]}));
          window.__cropBefore=null;
          const z=$('viewer').querySelector('[data-crop-zoom]'); z.value='140'; z.dispatchEvent(new Event('input',{bubbles:true}));
          const win=$('viewer').querySelector('[data-crop-window]');
          window.__cropBefore=win.style.left+'|'+win.style.top;
        })()`);
        await execute(`(() => { const n=[...$('viewer').querySelectorAll('[data-crop-nudge]')].find(x=>!x.disabled); if(!n) throw Error('crop nudge has no movable axis'); n.click(); const win=$('viewer').querySelector('[data-crop-window]'); if(win.style.left+'|'+win.style.top===window.__cropBefore) throw Error('crop nudge did not move'); })()`);
        await w.webContents.capturePage(undefined,{stayHidden:false,stayAwake:true});
        const frame=await w.webContents.capturePage(undefined,{stayHidden:false,stayAwake:true});
        await fs.writeFile(artifactBase+'-image-'+width+'x'+height+'-zoom'+Math.round(zoom*100)+'.png',frame.toPNG());
        console.log('IMAGE LAYOUT PASS: '+JSON.stringify({width,height,zoom,nativeArrow:true}));
      }
    } finally { w.webContents.setZoomFactor(savedZoom); w.setContentSize(...savedSize); }
  } catch (e) {
    console.error('CAPTURE FAILED: harness: ' + e.stack);
  } finally {
    try { await bounded('capture restore', () => view('restore')); }
    catch (e) { console.error('CAPTURE FAILED: restore: ' + e.stack); }
    w.webContents.setBackgroundThrottling(backgroundThrottling);
  }
}

// 旧人物/組織連動図の生成・一括整列・pen・人物relf編集は廃止。
// 図固有の自由ノードの実フォーム/IPCを検証。scenarioFileへ単独serialize可能。
async function freeGraphScenario() {
  const $ = id => document.getElementById(id);
  const check = (ok, message) => { if (!ok) throw Error('free graph: ' + message); };
  const click = query => { const el = document.querySelector(query); check(el, 'missing ' + query); if(typeof el.click==='function')el.click();else el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true})); };
  const until = async (test, label) => {
    const deadline = Date.now() + 3000;
    while (!test()) {
      const error = document.querySelector('#viewer .operation-error');
      if (error) throw Error(label + ': ' + error.textContent);
      check(Date.now() < deadline, 'timeout ' + label);
      await new Promise(r => setTimeout(r, 20));
    }
  };
  const submit = async id => { const form = $(id); check(form, id); form.requestSubmit(); await until(() => $('veil').hidden && !form.dataset.submitting, id); };
  const graph = async id => (await ouip.load()).world.graphs.find(g => g.id === id);
  const select = id => { $('diagram-select').value = id; $('diagram-select').dispatchEvent(new Event('change', {bubbles:true})); };
  const appearance = (text, color, writing) => { $('free-text').value = text; $('free-color').value = color; $('free-writing').value = writing; };
  const activate = id => document.querySelector(`[data-free-node="${id}"]`).dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true}));
  click('[data-book-tab="graphs"]');
  const legacySource = (await ouip.load()).world.graphs.find(g => g.format !== 'free');
  check(legacySource?.members.length, 'initial legacy diagram exists');
  const organizationWorld = await ouip.updateWorld({organization:{name:'旧図ドラッグ検証組織'}});
  const organizationId = organizationWorld.organizations.find(o=>o.name==='旧図ドラッグ検証組織').id;
  const legacyPerson = S.entries.find(e=>e.id===legacySource.members[0]);
  await ouip.saveEntry({...legacyPerson,organizationIds:[...new Set([...(legacyPerson.organizationIds || []),organizationId])]});
  const legacy = await ouip.saveDiagram('graphs',{id:legacySource.id,organizationIds:[...(legacySource.organizationIds || []),organizationId],groupDisplay:'frames',positions:{[organizationId]:[100,80]},relations:[...legacySource.relations,{a:legacySource.members[0],b:organizationId,label:'所属',style:'friend'}]});
  await refresh(); select(legacy.id);
  const checkHeadings = () => {
    const labels = [...document.querySelectorAll('[data-organization-frame] text')];
    check(labels.length, 'legacy frame headings exist');
    for (const label of labels) {
      const l=label.getBoundingClientRect();
      for (const node of document.querySelectorAll('[data-node]')) {
        const n=node.getBoundingClientRect();
        check(l.right<=n.left || n.right<=l.left || l.bottom+2<=n.top || n.bottom<=l.top,'legacy heading clear of nodes, including during drag');
      }
    }
  };
  checkHeadings();
  check($('bookbody').textContent.includes('位置はドラッグで変更できます') && !document.querySelector('[data-pen],[data-free-add-node],[data-graph-arrange]'), 'legacy view allows positions but not content editing');
  const oldNodes = [...document.querySelectorAll('[data-node][data-which="rel"]')];
  check(oldNodes.length, 'legacy nodes exist for drag regression');
  for (const [index, oldNode] of oldNodes.entries()) {
    const before = await graph(legacy.id), nodeId = oldNode.dataset.node;
    const transform = oldNode.getAttribute('transform'), capture = oldNode.setPointerCapture;
    const rect = oldNode.getBoundingClientRect(), pointer = {clientX:rect.x+10, clientY:rect.y+10, pointerId:61+index, button:0, bubbles:true};
    const end = {...pointer, clientX:pointer.clientX+60, clientY:pointer.clientY+30};
    // 合成pointerのcaptureだけ模擬し、取消・実IPC保存・再描画を確認。
    oldNode.setPointerCapture = () => {};
    try {
      oldNode.dispatchEvent(new PointerEvent('pointerdown', pointer));
      document.dispatchEvent(new PointerEvent('pointermove', end));
      check(oldNode.getAttribute('transform') !== transform, 'legacy node follows drag');
      checkHeadings();
      document.dispatchEvent(new PointerEvent('pointercancel', end));
      check(oldNode.getAttribute('transform') === transform, 'legacy cancellation restores position');
      checkHeadings();
      check(JSON.stringify(await graph(legacy.id)) === JSON.stringify(before), 'legacy cancellation does not write');
      oldNode.dispatchEvent(new PointerEvent('pointerdown', pointer));
      document.dispatchEvent(new PointerEvent('pointermove', end));
      document.dispatchEvent(new PointerEvent('pointerup', end));
      await writes.idle();
      const after = await graph(legacy.id);
      check(JSON.stringify(after.positions[nodeId]) !== JSON.stringify(before.positions[nodeId]), 'legacy drag persists position');
      const expected = {...before, positions:{...before.positions, [nodeId]:after.positions[nodeId]}};
      const canonical = value => JSON.stringify(value, (_key,v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
      check(canonical(after) === canonical(expected), 'legacy drag changes only the selected position: ' + JSON.stringify({before,after}));
    } finally {
      document.dispatchEvent(new PointerEvent('pointercancel', pointer));
      oldNode.setPointerCapture = capture;
    }
  }
  const movedLegacy = await graph(legacy.id);
  await refresh();
  checkHeadings();
  for (const [nodeId, point] of Object.entries(movedLegacy.positions)) {
    const node = document.querySelector(`[data-node="${nodeId}"][data-which="rel"]`);
    if (node) check(node.getAttribute('transform') === `translate(${point[0]},${point[1]})`, 'legacy position survives refresh');
  }
  const original = JSON.stringify(movedLegacy);
  click('[data-free-clone]');
  await until(() => activeDiagram('graphs')?.format === 'free', 'clone');
  const cloneId = $('diagram-select').value, clone = await graph(cloneId);
  check(clone.id !== legacy.id && clone.nodes.length === new Set([...(legacy.members || []), ...(legacy.organizationIds || [])]).size && clone.edges.length === legacy.relations.length, 'clone retains nodes and edges in a new diagram');
  check(clone.nodes.every(n => !S.entries.some(e => e.id === n.id)), 'clone node IDs independent of character IDs');
  if (clone.nodes.length) {
    activate(clone.nodes[0].id); appearance('複製だけを編集', '#aabbcc', 'vertical'); await submit('free-node-form');
  }
  check(JSON.stringify(await graph(legacy.id)) === original, 'editing clone does not mutate legacy source');
  const cloneSnapshot=JSON.stringify(await graph(cloneId));
  // 新しく作る図は自由配置の形式になったので、今までの「ノードで作る図」は保存の窓口から作って開く。
  { const created = await ouip.saveDiagram('graphs', { name: '自由ノード試験図', format: 'free', nodes: [], edges: [] }); await refresh(); const sel = $('diagram-select'); sel.value = created.id; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  const id = $('diagram-select').value;
  check((await graph(id)).format === 'free' && !(await graph(id)).nodes.length, 'new diagram starts empty, not from characters');
  check((await graph(id)).grid.visible && (await graph(id)).grid.snap && (await graph(id)).grid.size === 30, 'grid defaults visible/snap/30');
  {
    check(document.querySelectorAll('header .nav button > svg.icon').length === 4 && ['save-btn','update-btn'].every(id => $(id).querySelector(':scope > svg.icon')), 'landmark icons sit beside the header labels');
    {
      // 副操作も、地と違う面を持つ（文字だけを並べると操作と分からない。NN/g の手掛かりの研究。2026-11-01）。
      const surface = el => getComputedStyle(el).backgroundColor;
      const plain = v => !v || v === 'transparent' || /rgba\(0, 0, 0, 0\)/.test(v);
      check(!plain(surface($('hist-btn'))) && !plain(surface($('settings-btn'))), 'header secondary actions keep a visible surface: ' + surface($('hist-btn')));
      const bad = window.__sepGaps();
      check(bad.length === 0, 'header separators keep --space-line from controls: ' + (bad.slice(0, 8).join(', ') || 'ok'));
    }
    check($('w-author').placeholder.includes('閲覧用ページ'), 'author name placeholder names the exports');
    {
      // 外観（明るさ・ベース色・アクセントカラー・高コントラスト）は設定の「外観」タブにまとめた（2026-12-29）。
      openSettings(); click('[data-settings-tab="appearance"]');
      const pick = choice => { document.querySelector(`[data-theme-choice="${choice}"]`).click(); };
      const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      pick('light');
      check(document.documentElement.dataset.theme === 'light' && document.documentElement.dataset.mode === 'light' && token('--bg') === '#f3f4f6' && document.querySelector('[data-theme-choice="light"]').getAttribute('aria-pressed') === 'true', 'appearance settings switch to light and mark the choice');
      check(localStorage.getItem('ouip.theme') === 'light' && OuipTheme.read() === 'light', 'light choice is remembered on this device');
      pick('dark');
      check(document.documentElement.dataset.theme === 'dark' && token('--bg') === '#212326' && document.querySelector('[data-theme-choice="dark"]').getAttribute('aria-pressed') === 'true', 'appearance settings switch back to dark');
      document.querySelector('[data-accent-choice="teal"]').click();
      check(token('--accent') === '#2fb3a3' && token('--accent-ink') === OuipTheme.accentFor('teal', 'dark').ink && document.querySelector('[data-accent-choice="teal"]').getAttribute('aria-pressed') === 'true' && localStorage.getItem('ouip.accent') === 'teal', 'accent swatch applies the dark value and is remembered');
      pick('light'); check(token('--accent') === '#0b7666' && document.querySelector('[data-accent-choice="teal"] .swatch').style.getPropertyValue('--sw') === '#0b7666', 'light uses its own accent value and the swatches follow');
      const custom = document.querySelector('[data-accent-custom]'); custom.value = '#ff0000'; custom.dispatchEvent(new Event('input', {bubbles:true}));
      check(token('--accent') === OuipTheme.accentFor('#ff0000', 'light').accent && document.querySelector('.accent-custom').dataset.selected === 'true' && OuipTheme.contrast(token('--accent'), '#ffffff') >= 4.5, 'custom accent is adjusted to stay readable');
      document.querySelector('[data-base-choice="beige"]').click();
      check(token('--bg') === OuipTheme.baseOf('beige').light.bg && document.documentElement.dataset.base === 'beige' && document.querySelector('[data-base-choice="beige"]').getAttribute('aria-pressed') === 'true' && localStorage.getItem('ouip.base') === 'beige', 'base color applies the light value and is remembered');
      pick('dark'); check(token('--bg') === OuipTheme.baseOf('beige').dark.bg && OuipTheme.contrast(token('--accent-ink'), token('--surface')) >= 4.5, 'dark uses the base dark value and the accent text stays readable on it');
      document.querySelector('[data-base-choice="neutral"]').click();
      check(!document.documentElement.style.getPropertyValue('--bg') && token('--bg') === '#212326', 'default base falls back to the stylesheet (Neutral)');
      document.querySelector('[data-accent-choice="blue"]').click();
      check(!document.documentElement.style.getPropertyValue('--accent') && token('--accent') === '#3791fc', 'default accent falls back to the stylesheet (Neutral accent-solid)');
      const strong = $('contrast-toggle');
      strong.checked = true; strong.dispatchEvent(new Event('change', { bubbles: true }));
      check(document.documentElement.dataset.contrast === 'more' && localStorage.getItem('ouip.contrast') === 'more' && token('--fg') === '#f6f8fa', 'high contrast applies stronger text and is remembered');
      strong.checked = false; strong.dispatchEvent(new Event('change', { bubbles: true }));
      check(document.documentElement.dataset.contrast === 'normal' && token('--fg') === '#dee0e2', 'high contrast can be turned off');
      click('[data-settings-tab="view"]');
      check($('viewer').querySelector('[data-settings-pane="view"]').hidden === false && $('viewer').querySelector('[data-settings-pane="appearance"]').hidden === true, 'settings tabs switch panes');
      click('#viewer [data-vclose]');
    }
    check([...document.querySelectorAll('#booktabs [role="tab"]')].every(tab => tab.querySelector(':scope > svg.icon') && tab.textContent.trim()), 'every settings tab has an icon and a text label');
    check($('booktabs').scrollWidth <= $('booktabs').clientWidth + 1, 'settings tabs with icons fit without sideways scrolling');
    const bar = document.querySelector('.diagram-toolbar');
    check(bar.querySelector('#diagram-select') && bar.querySelector('[data-new-diagram="graphs"]') && bar.querySelector('details.menu [data-delete-diagram]') && !bar.querySelector('[data-free-add-node],[data-camera-reset],[data-graph-grid]'), 'outside the canvas only diagram choice, new diagram and the diagram menu remain');
    const pop = bar.querySelector('details.menu .menu-pop');
    check(pop.lastElementChild.matches('[data-delete-diagram]') && pop.lastElementChild.previousElementSibling.matches('hr'), 'delete is last in the menu, separated from benign actions');
    const vis = document.querySelector('.canvas-stage > .vis').getBoundingClientRect();
    const edit = document.querySelector('.canvas-stage > .canvas-edit'), view = document.querySelector('.canvas-stage > .canvas-view');
    const inside = r => r.left >= vis.left && r.right <= vis.right + 1 && r.top >= vis.top && r.bottom <= vis.bottom + 1;
    check(edit?.querySelector('[data-free-add-node]') && edit.querySelector('[data-free-connect]') && inside(edit.getBoundingClientRect()) && edit.getBoundingClientRect().top - vis.top < 20 && edit.getBoundingClientRect().left - vis.left < 20, 'edit tools overlay the canvas top-left');
    check(view?.querySelector('[data-camera-reset]') && view.querySelector('details.menu [data-graph-grid]') && inside(view.getBoundingClientRect()) && vis.right - view.getBoundingClientRect().right < 20 && vis.bottom - view.getBoundingClientRect().bottom < 20, 'view tools overlay the canvas bottom-right');
    check(document.querySelector('.canvas-hint'), 'hint shows while the diagram is empty');
    const menu = bar.querySelector('details.menu'); menu.open = true;
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    check(!menu.open, 'diagram menu closes when pressing outside');
    const display = view.querySelector('details.menu'); display.open = true;
    const grid = display.querySelector('[data-graph-grid]'); grid.checked = false; grid.dispatchEvent(new Event('change', { bubbles: true }));
    await writes.idle(); check(!(await graph(id)).grid.visible, 'grid hidden saved');
    await refresh();
    check(document.querySelector('.canvas-view details.menu')?.open && !document.querySelector('.canvas-view [data-graph-grid]').checked, 'display settings stay open while adjusting the grid');
    const again = document.querySelector('.canvas-view [data-graph-grid]'); again.checked = true; again.dispatchEvent(new Event('change', { bubbles: true }));
    await writes.idle(); check((await graph(id)).grid.visible, 'grid shown saved');
    await refresh(); document.querySelector('.canvas-view details.menu').open = false;
  }
  for (const [text,color,writing,x,y] of [['独立ノード甲','#c48060','horizontal',180,180],['独立ノード乙','#6080c4','vertical',660,300]]) {
    click('[data-free-add-node]');
    const advanced=$('free-x').closest('details.free-advanced');
    check(advanced && !advanced.open, 'node position inputs are tucked into a closed advanced section');
    appearance(text,color,writing); $('free-x').value=x; $('free-y').value=y; await submit('free-node-form');
  }
  let saved = await graph(id); const [a,b] = saved.nodes.map(n => n.id);
  check(saved.nodes.length === 2 && saved.nodes.every(n => !S.entries.some(e => e.id === n.id)), 'two manually added nodes independent of character IDs');
  check(saved.nodes[0].color === '#c48060' && saved.nodes[0].writing === 'horizontal' && saved.nodes[1].writing === 'vertical', 'node appearance saved');
  const nodeSelector = n => `[data-free-node="${n}"]`;
  const edgeSelector = e => `[data-free-edge="${e}"]`;
  const assertRendered = (selector, text, color, writing) => {
    const el = document.querySelector(selector); check(el && el.textContent.includes(text), 'saved text rendered');
    check(el.style.getPropertyValue(selector.includes('edge') ? '--edge-color' : '--node-color') === color, 'saved color rendered');
    check([...el.querySelectorAll('text')].every(t => (t.style.writingMode === 'vertical-rl') === (writing === 'vertical')), 'writing direction rendered');
  };
  assertRendered(nodeSelector(a), '独立ノード甲', '#c48060', 'horizontal');
  assertRendered(nodeSelector(b), '独立ノード乙', '#6080c4', 'vertical');
  activate(a); check($('free-color').value === '#c48060' && $('free-writing').value === 'horizontal', 'node appearance reopens');
  appearance('キャンセルした文字','#ffffff','vertical'); click('#free-node-form [data-vclose]');
  check(JSON.stringify(await graph(id)) === JSON.stringify(saved), 'node cancel does not write');
  activate(a); appearance('編集した甲','#c46080','vertical'); await submit('free-node-form');
  activate(a); check($('free-text').value === '編集した甲' && $('free-writing').value === 'vertical' && $('free-color').value === '#c46080', 'edited node reopens'); click('#free-node-form [data-vclose]');
  check(!document.querySelector('.canvas-hint'), 'hint disappears once the diagram has nodes');
  click('[data-free-add-edge]'); $('free-a').value=a; $('free-b').value=b;
  appearance('手動の接続','#80c460','vertical'); $('free-direction').value='both'; await submit('free-edge-form');
  const edge = (await graph(id)).edges[0];
  check(edge.a === a && edge.b === b && edge.direction === 'both' && edge.writing === 'vertical' && edge.color === '#80c460', 'edge endpoints/appearance/direction saved');
  assertRendered(edgeSelector(edge.id), '手動の接続', '#80c460', 'vertical');
  check(document.querySelector(edgeSelector(edge.id)+' .free-edge-line').hasAttribute('marker-start'), 'both-direction arrowheads rendered');
  click(edgeSelector(edge.id));
  check($('free-a').value === a && $('free-b').value === b && $('free-direction').value === 'both' && $('free-writing').value === 'vertical' && $('free-color').value === '#80c460', 'edge form reopens saved appearance');
  appearance('キャンセルする線','#ffffff','horizontal'); $('free-direction').value='none'; click('#free-edge-form [data-vclose]');
  check(JSON.stringify((await graph(id)).edges[0]) === JSON.stringify(edge), 'edge cancel does not write');
  for (const direction of ['none','forward']) {
    click(edgeSelector(edge.id)); appearance('編集した接続','#cc8844','horizontal'); $('free-direction').value=direction; await submit('free-edge-form');
    const line = document.querySelector(edgeSelector(edge.id)+' .free-edge-line');
    check((await graph(id)).edges[0].direction === direction && line.hasAttribute('marker-end') === (direction === 'forward') && !line.hasAttribute('marker-start'), 'edge direction saved/rendered: '+direction);
  }
  check(document.querySelector(edgeSelector(edge.id)+' .free-edge-leader, '+edgeSelector(edge.id)+' .free-edge-reference'),'label linked to its own line by a leader or reference');
  click('[data-free-add-edge]');$('free-a').value=a;$('free-b').value=a;appearance('失敗後も残る入力','#88aa99','horizontal');
  const retryForm=$('free-edge-form');retryForm.requestSubmit();
  for(let i=0;i<100&&!retryForm.querySelector('.operation-error');i++)await new Promise(r=>setTimeout(r,20));
  check(retryForm.querySelector('.operation-error')&&!retryForm.querySelector('[type=submit]').disabled&&$('free-text').value==='失敗後も残る入力','invalid edge preserves input and enables retry');
  check((await graph(id)).edges.length===1,'invalid edge does not write');$('free-b').value=b;
  retryForm.requestSubmit();retryForm.requestSubmit();
  $('free-text').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  check(!$('veil').hidden,'Escape cannot close a submitting graph form');
  await until(()=>$('veil').hidden&&!retryForm.dataset.submitting,'edge retry');
  const retryEdge=(await graph(id)).edges.find(e=>e.text==='失敗後も残る入力');
  check(retryEdge&&(await graph(id)).edges.length===2,'retry saves exactly one edge after double submit');
  click(`[data-free-edit-edge="${retryEdge.id}"]`);click('[data-free-delete-edge]');click('[data-free-delete-edge]');await until(()=>$('veil').hidden,'delete retry edge');
  // つなぐ操作: 接続元と選べる相手を見分けられ、接続元を選び直すと取消になる。
  click('[data-free-connect]');activate(a);
  check(document.querySelector(nodeSelector(a)).classList.contains('is-connect-source') && document.querySelector(nodeSelector(b)).classList.contains('is-connect-target') && document.querySelector(nodeSelector(a)).getAttribute('aria-pressed')==='true','connect mode marks the source node and candidate targets');
  activate(a);
  check(freeGraphConnect && !freeGraphConnect.from && !document.querySelector('.is-connect-source'),'selecting the source again clears the source while staying in connect mode');
  activate(a);activate(b);
  check($('free-edge-form')&&$('free-a').value===a&&$('free-b').value===b,'two selected nodes prefill directed edge endpoints');click('#free-edge-form [data-vclose]');
  // ノードから相手へドラッグしても接続できる。合成pointerにOSポインタが無いのでcaptureだけ模擬する。
  {
    click('[data-free-connect]');
    const svg=document.querySelector('svg.free-graph'); svg.scrollIntoView({block:'center'});
    const capture=svg.setPointerCapture; svg.setPointerCapture=()=>{};
    try {
      const start=document.querySelector(nodeSelector(a)+' rect').getBoundingClientRect();
      const p={clientX:start.left+start.width/2,clientY:start.top+start.height/2,pointerId:78,bubbles:true,button:0};
      document.querySelector(nodeSelector(a)+' rect').dispatchEvent(new PointerEvent('pointerdown',p));
      const end=document.querySelector(nodeSelector(b)+' rect').getBoundingClientRect();
      const q={...p,clientX:end.left+end.width/2,clientY:end.top+end.height/2};
      svg.dispatchEvent(new PointerEvent('pointermove',q));
      check(document.querySelector('.free-connect-line'),'dragging in connect mode draws a preview line');
      svg.dispatchEvent(new PointerEvent('pointerup',q));
      check(!document.querySelector('.free-connect-line'),'releasing the connect drag clears the preview line');
      check($('free-edge-form')&&$('free-a').value===a&&$('free-b').value===b,'dragging node to node prefills the edge');
      click('#free-edge-form [data-vclose]');
    } finally {
      if(freeGraphDrag?.pointer===78) svg.dispatchEvent(new PointerEvent('pointercancel',{pointerId:78,bubbles:true}));
      svg.setPointerCapture=capture;
    }
  }
  check(!freeGraphConnect,'closing the prefilled edge form leaves connect mode');
  for (const [selector,value] of [['[data-graph-grid-size]','50'],['[data-graph-grid]',false],['[data-graph-snap]',false]]) {
    const control = document.querySelector(selector); check(control, selector);
    if (typeof value === 'boolean') control.checked=value; else control.value=value;
    control.dispatchEvent(new Event('change',{bubbles:true})); await writes.idle();
  }
  saved=await graph(id);
  check(!saved.grid.visible && !saved.grid.snap && saved.grid.size === 50 && !document.querySelector('[data-graph-grid-background]'), 'grid/snap explicit off saved/rendered');
  const drag = async (dx,dy,pointerId) => {
    const svg=document.querySelector('svg.free-graph'); svg.scrollIntoView({block:'center'});
    // 合成pointerだけcaptureを模擬。captureの所有者はノードではなくSVG。
    const capture=svg.setPointerCapture; svg.setPointerCapture=()=>{};
    try {
      const rect=document.querySelector(nodeSelector(a)+' rect'), r=rect.getBoundingClientRect();
      const p={clientX:r.left+r.width/2,clientY:r.top+r.height/2,pointerId,bubbles:true,button:0};
      const before=JSON.stringify((await graph(id)).nodes);
      rect.dispatchEvent(new PointerEvent('pointerdown',p));
      svg.dispatchEvent(new PointerEvent('pointermove',{...p,clientX:p.clientX+1}));
      check(freeGraphDrag && !freeGraphDrag.moved, 'sub-threshold movement leaves node in place');
      check(JSON.stringify((await graph(id)).nodes) === before, 'tiny movement does not write');
      const end={...p,clientX:p.clientX+dx,clientY:p.clientY+dy};
      for(let i=2;i<=5;i++) svg.dispatchEvent(new PointerEvent('pointermove',{...p,clientX:p.clientX+dx*i/5,clientY:p.clientY+dy*i/5}));
      svg.dispatchEvent(new PointerEvent('pointerup',end));
    } finally {
      if (freeGraphDrag?.pointer===pointerId) svg.dispatchEvent(new PointerEvent('pointercancel',{pointerId,bubbles:true}));
      svg.setPointerCapture=capture;
    }
  };
  await drag(43,21,72);
  // 移動の保存中に矢印を編集。古いnodesで上書きしないことを確認。
  click(edgeSelector(edge.id)); $('free-text').value='移動直後の接続'; const pendingForm=$('free-edge-form'); pendingForm.requestSubmit();
  await writes.idle(); const afterDrag=(await graph(id)).nodes.find(n=>n.id===a);
  await until(() => $('veil').hidden && !pendingForm.dataset.submitting, 'edge after drag');
  check(afterDrag.x !== saved.nodes[0].x || afterDrag.y !== saved.nodes[0].y, 'grid off cumulative drag persisted');
  check(JSON.stringify((await graph(id)).nodes.find(n=>n.id===a)) === JSON.stringify(afterDrag), 'edge save preserves pending node position');
  assertRendered(edgeSelector(edge.id),'移動直後の接続','#cc8844','horizontal');
  const toggleSnap = async enabled => { const c=document.querySelector('[data-graph-snap]'); c.checked=enabled; c.dispatchEvent(new Event('change',{bubbles:true})); await writes.idle(); check((await graph(id)).grid.snap===enabled,'snap setting persists'); };
  await toggleSnap(true); await drag(37,23,73); click('#save-btn'); await writes.idle();
  const snapped=(await graph(id)).nodes.find(n=>n.id===a);
  check(snapped.x%50===0 && snapped.y%50===0, 'drag snaps and immediate history save waits for node write');
  await toggleSnap(false);
  const dragSvg=document.querySelector('svg.free-graph'), zoomBefore=dragSvg.getAttribute('viewBox');
  // 図の上では通常のホイールで拡大縮小し、ページはスクロールしない。
  const wheel=new WheelEvent('wheel',{deltaY:-100,clientX:300,clientY:300,bubbles:true,cancelable:true}); dragSvg.dispatchEvent(wheel);
  check(wheel.defaultPrevented && dragSvg.getAttribute('viewBox')!==zoomBefore,'free graph wheel zoom');
  const pinch=dragSvg.getAttribute('viewBox');
  dragSvg.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,ctrlKey:true,clientX:300,clientY:300,bubbles:true,cancelable:true}));
  check(dragSvg.getAttribute('viewBox')!==pinch,'Ctrl/pinch free graph wheel zoom still works');
  // 同じ座標へ追加しても文字の箱を重ねない。
  click('[data-free-add-node]'); appearance('重なり回避','#8899aa','horizontal'); $('free-x').value=snapped.x; $('free-y').value=snapped.y; await submit('free-node-form');
  const third=(await graph(id)).nodes.find(n=>n.id!==a && n.id!==b);
  check(third.x!==snapped.x || third.y!==snapped.y, 'overlapping input was moved to a vacant position in storage');
  const boxes=[...document.querySelectorAll('[data-free-node] > rect')].map(r=>({x:+r.getAttribute('x'),y:+r.getAttribute('y'),w:+r.getAttribute('width'),h:+r.getAttribute('height')}));
  check(boxes.length===3 && boxes.every((r,i)=>boxes.slice(i+1).every(s=>r.x+r.w<=s.x || s.x+s.w<=r.x || r.y+r.h<=s.y || s.y+s.h<=r.y)), 'stored/rendered node boxes do not overlap');
  click('[data-free-add-edge]'); $('free-a').value=third.id; $('free-b').value=b; appearance('削除対象の接続','#8899aa','horizontal'); await submit('free-edge-form');
  activate(third.id); click('[data-free-delete-node]'); check((await graph(id)).nodes.length===3, 'node deletion requires confirmation'); click('[data-free-delete-node]');
  await until(()=>$('veil').hidden,'delete node');
  const afterDelete=await graph(id);
  check(afterDelete.nodes.length===2 && afterDelete.edges.length===1 && afterDelete.edges.every(e=>e.a!==third.id && e.b!==third.id),'node deletion removes incident edges, preserving unrelated edge');
  click(edgeSelector(edge.id)); click('[data-free-delete-edge]'); check((await graph(id)).edges.length===1,'edge deletion requires confirmation'); click('[data-free-delete-edge]');
  await until(()=>$('veil').hidden,'delete edge'); check(!(await graph(id)).edges.length && !document.querySelector('[data-free-edge]'),'edge deleted and redrawn');
  // 撮影/以後の独立性stage用に接続を一つ残す。
  click('[data-free-add-edge]'); $('free-a').value=a; $('free-b').value=b; appearance('図固有の接続','#cc8844','horizontal'); await submit('free-edge-form');
  const beforeRename=await graph(id);
  click('[data-edit-diagram="graphs"]'); $('free-diagram-name').value='キャンセルする図名'; click('#free-diagram-form [data-vclose]');
  check(JSON.stringify(await graph(id))===JSON.stringify(beforeRename),'diagram name cancel does not write');
  click('[data-edit-diagram="graphs"]'); $('free-diagram-name').value='自由ノード試験図・改名'; await submit('free-diagram-form');
  click('#save-btn'); await writes.idle();
  await until(() => $('dirty').querySelector('.save-done > svg.icon') && $('dirty').textContent.includes('保存しました'), 'saved mark beside the save button');
  select(legacy.id); select(id); await refresh();
  check((await graph(id)).name==='自由ノード試験図・改名' && JSON.stringify((await graph(id)).nodes)===JSON.stringify(beforeRename.nodes),'diagram rename/reselect/refresh preserves coordinates');
  check(!document.querySelector('[data-pen],[data-all-members],[data-add-diagram-member]') && $('q').hidden && $('facets').hidden,'free diagram has no retired character-linked controls');
  assertRendered(nodeSelector(a),'編集した甲','#c46080','vertical');
  check(!document.querySelector('[data-graph-grid]').checked && !document.querySelector('[data-graph-snap]').checked && document.querySelector('[data-graph-grid-size]').value==='50','grid settings reopen after switching diagrams');
  const reopenedEdge=(await graph(id)).edges[0]; click(edgeSelector(reopenedEdge.id));
  check($('free-writing').value==='horizontal' && $('free-color').value==='#cc8844' && $('free-direction').value==='forward','horizontal edge appearance survives diagram reopen'); click('#free-edge-form [data-vclose]');
  check(JSON.stringify(await graph(legacy.id))===original,'legacy remains unchanged through free CRUD');
  check(JSON.stringify(await graph(cloneId))===cloneSnapshot, 'free CRUD leaves the separate clone unchanged');
  console.log('smoke: free graph CRUD/appearance/grid/drag passed');
  return id;
}

async function scenario() {
  console.log('smoke: start');
  const $ = (id) => document.getElementById(id);
  const click = (query) => { const b = document.querySelector(query); if (!b) throw Error("missing: " + query); b.click(); };
  const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const check = (ok, message) => { if (!ok) throw Error(message); };
  // 区切り線（data-sep）と操作の縁の距離を測る。--space-line 未満は失敗（2026-11-01）。
  // 線は、専用の要素・要素の罫線のすべてを数える。操作は、その線の要素自身を除く。
  window.__sepGaps = () => {
    const min = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-line')) || 10;
    const bad = [];
    const ops = [...document.querySelectorAll('button, summary, input, select, textarea, a[href], [role="tab"]')];
    const rect = el => { const r = el.getBoundingClientRect(); return r.width || r.height ? r : null; };
    const gap = (a, b) => {
      const dx = Math.max(0, Math.max(a.left - b.right, b.left - a.right));
      const dy = Math.max(0, Math.max(a.top - b.bottom, b.top - a.bottom));
      return Math.hypot(dx, dy);
    };
    const linesOf = el => {
      const r = rect(el); if (!r) return [];
      const cs = getComputedStyle(el), out = [];
      const w = k => parseFloat(cs[k]) || 0;
      const has = k => cs[k] !== 'none' && w(k) > 0;
      if (has('borderTopWidth')) out.push({ left: r.left, right: r.right, top: r.top, bottom: r.top + w('borderTopWidth') });
      if (has('borderBottomWidth')) out.push({ left: r.left, right: r.right, top: r.bottom - w('borderBottomWidth'), bottom: r.bottom });
      if (has('borderLeftWidth')) out.push({ left: r.left, right: r.left + w('borderLeftWidth'), top: r.top, bottom: r.bottom });
      if (has('borderRightWidth')) out.push({ left: r.right - w('borderRightWidth'), right: r.right, top: r.top, bottom: r.bottom });
      if (r.width <= 2 || r.height <= 2) out.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      return out;
    };
    for (const sep of document.querySelectorAll('[data-sep]')) {
      if (!sep.getClientRects().length) continue;
      for (const line of linesOf(sep)) {
        for (const op of ops) {
          if (op === sep) continue;
          if (op.closest('.menu-pop, .viewer, .drawer, .wspanel, details:not([open])')) continue;
          const r = rect(op); if (!r) continue;
          const g = gap(line, r);
          if (g < min - 0.01) bad.push((sep.id || String(sep.className).split(' ')[0]) + '>' + (op.id || (op.textContent || '').trim().slice(0, 8)) + ':' + g.toFixed(1) + '@' + Math.round(line.top) + '-' + Math.round(line.bottom) + '|' + Math.round(r.top) + '-' + Math.round(r.bottom) + (sep.id === 'facets' ? ' open=' + !!sep.querySelector('details')?.open : ''));
        }
      }
    }
    return [...new Set(bad)];
  };
  // 文字だけで並ぶ操作（面・境界・グリフ・下線のどれもない）を探す（2026-11-01）。
  // ナビ・タブ・メニューの並びは、選択中の印か行き先の文脈があるので除く。
  window.__flatFind = () => {
    const visible = el => el.getClientRects().length > 0 && !el.closest('[hidden], details:not([open])');
    const clear = c => !c || c === 'transparent' || /rgba\(0, 0, 0, 0\)/.test(c);
    const panel = el => {
      const cs = getComputedStyle(el);
      if (!clear(cs.backgroundColor)) return true;
      return ['Top', 'Right', 'Bottom', 'Left'].some(s => parseFloat(cs['border' + s + 'Width']) > 0 && cs['border' + s + 'Style'] !== 'none' && !clear(cs['border' + s + 'Color']));
    };
    const cue = el => panel(el) || (getComputedStyle(el).textDecorationLine || '').includes('underline') || !!el.querySelector('svg, .icon, img, [data-icon]') || /^[↑↓←→‹›×✕◀▶▲▼+＋−-]$/.test((el.textContent || '').trim());
    const pick = 'button, summary, a[href], [role="tab"], [role="button"], [role="menuitem"]';
    const groups = new Map();
    for (const el of [...document.querySelectorAll(pick)].filter(visible)) {
      if (el.closest('svg')) continue;
      const p = el.parentElement; if (!p) continue;
      if (!groups.has(p)) groups.set(p, []);
      groups.get(p).push(el);
    }
    const out = [];
    for (const [parent, list] of groups) {
      if (list.length < 2 || list.every(cue)) continue;
      if (parent.closest('nav, [role="tablist"], [role="menu"], .menu-pop, .subtabs')) continue;
      if (panel(parent) || list.some(el => el.closest('[data-flat-ok]'))) continue;
      const name = parent.id || String(parent.className).split(' ')[0] || parent.tagName;
      out.push(name + ': ' + list.map(e => (e.id || e.getAttribute('aria-label') || e.textContent.trim().slice(0, 6))).join(' / '));
    }
    return out;
  };
  // メイン画面以外も、初期状態の並びを一通り見る。
  const scanFlatScreens = async () => {
    const scan = (label) => { for (const x of window.__flatFind()) window.__flatSeen.add(label + ' / ' + x); };
    const step = () => new Promise(r => setTimeout(r, 160));
    click('[data-page="book"]'); await step();
    for (const t of [...document.querySelectorAll('#booktabs [role="tab"]')]) { t.click(); await step(); const label = t.textContent.replace(/\d+/g, '').trim(); scan('設定資料/' + label); if (label === '組織') { const addOrg = document.querySelector('[data-new-organization]'); if (addOrg) { addOrg.click(); await step(); scan('組織の追加'); const c = document.querySelector('#viewer [data-vclose]'); if (c) c.click(); await step(); } } }
    const personTab = [...document.querySelectorAll('#booktabs [role="tab"]')].find(t => /キャラ/.test(t.textContent));
    if (personTab) personTab.click(); await step();
    const card = document.querySelector('#bookbody .open-btn');
    if (card) {
      card.click(); await step(); scan('詳細');
      const edit = document.querySelector('[data-edit]');
      if (edit) {
        edit.click(); await step(); scan('編集');
        const crops = document.querySelector('[data-edit-crops]');
        if (crops) { crops.click(); await step(); scan('表示を調整'); click('[data-crop-close]'); await step(); }
        const cancel = document.querySelector('#ef [data-entry], #ef [data-close]');
        if (cancel) { cancel.click(); await step(); }
      }
      if (!$('drawer').hidden) { click('#drawer [data-close]'); await step(); }
    }
    click('#ws-toggle'); await step(); scan('ボード'); click('#ws-toggle'); await step();
    $('share-menu').open = true; await step(); scan('共有メニュー'); $('share-menu').open = false;
    click('#settings-btn'); await step(); scan('設定');
    click('#hist-btn'); await step(); scan('履歴');
    { const c = document.querySelector('#viewer [data-vclose]'); if (c) c.click(); } await step();
    $('share-menu').open = true; await step(); click('#image-export-btn'); await step(); scan('人物シートの書き出し/人物選び');
    { const c = document.querySelector('#viewer [data-vclose]'); if (c) c.click(); } await step();
    click('[data-page="world"]'); await step();
    return window.__flatSeen;
  };
  // テストが開く画面（ダイアログ・引き出し・ボード）も、開いた時点で自動で見る。
  window.__flatSeen = new Set();
  window.__flatCtx = new Set();
  {
    let timer = null;
    const scanNow = () => {
      timer = null;
      const where = !$('veil').hidden ? 'ダイアログ' : !$('drawer').hidden ? '詳細/編集' : !$('wspanel').hidden ? 'ボード' : '画面';
      window.__flatCtx.add(where);
      try { for (const x of window.__flatFind()) window.__flatSeen.add(where + ' / ' + x); } catch (_) {}
    };
    const schedule = () => { if (!timer) timer = setTimeout(scanNow, 150); };
    new MutationObserver(schedule).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'open'] });
    setInterval(schedule, 600);
  }
  const state = await ouip.load();
  console.log('smoke: loaded');
  {
    const flat = await scanFlatScreens();
    check(flat.size === 0, 'text-only action groups: ' + [...flat].slice(0, 10).join(' / '));
  }
  check($("world-image").querySelector("img"), "world image");
  await Promise.race([$("world-image").querySelector("img").decode(), new Promise((r)=>setTimeout(r,1200))]);
  console.log('smoke: world decoded');
  // 表示側で再トリミングせず、保存画像の比率を維持する。
  const worldImage = $('world-image').querySelector('img'), originalSource = worldImage.src;
  const originalBodyWidth = document.body.style.width;
  for (const bodyWidth of ['', '680px']) {
    document.body.style.width = bodyWidth;
    for (const [width, height] of [[40, 400], [400, 40]]) {
      const sample = document.createElement('canvas'); sample.width = width; sample.height = height;
      sample.getContext('2d').fillRect(0, 0, width, height);
      worldImage.src = sample.toDataURL(); await worldImage.decode();
      const frame = worldImage.getBoundingClientRect(), box = $('world-image').getBoundingClientRect();
      check(frame.width <= box.width + 1, 'overview image stays within width');
      check(Math.abs(frame.width/frame.height-width/height)<.01,'overview preserves saved aspect ratio');
    }
  }
  document.body.style.width = originalBodyWidth;
  worldImage.src = originalSource;
  scrollTo(0,0);
  click('[data-worldimage-clear]'); await wait();
  console.log('smoke: world cleared');
  check(!(await ouip.load()).world.image, "world image clear");
  click('[data-worldimage]'); await wait();
  console.log('smoke: world selected');
  const pickedWorld = (await ouip.load()).world.image;
  check(pickedWorld, 'overview picker applies the image');
  check(!(await ouip.load()).world.imageAdjust, 'overview image does not keep a ratio adjustment');
  check(!document.querySelector('[data-adjust-world]'), 'overview has no image adjustment button');
  {
    // 概要: 件数と未定を1画面目に出す。広い画面は右の列に固定し未定は列の中でスクロール、狭い画面は最初の5件と「すべて表示」。
    const realEntries = S.entries;
    S.entries = [...realEntries, ...Array.from({length: 24}, (_, i) => ({id:'c-open'+i, kind:'人物', name:'未定確認'+i, fields:[{key:'本名', open:true, no:900+i}]}))];
    renderWorld(); window.scrollTo(0, 0);
    const counts = $('counts').getBoundingClientRect(), opens = $('opens').getBoundingClientRect(), firstOpen = $('opens').querySelector('li').getBoundingClientRect();
    check(counts.top >= 0 && counts.bottom <= innerHeight && firstOpen.bottom <= innerHeight, 'overview shows counts and open items on the first screen');
    if (innerWidth >= 1000) {
      check(counts.left > $('w-title').getBoundingClientRect().right && opens.bottom <= innerHeight + 1 && $('opens').scrollHeight > $('opens').clientHeight && $('opens-more').getClientRects().length === 0, 'wide overview keeps counts and open items in a fixed right column that scrolls inside');
    } else {
      const shown = [...$('opens').querySelectorAll('li')].filter(li => li.getClientRects().length).length;
      check(shown === 5 && $('opens-more').getClientRects().length > 0 && $('opens-more').textContent.includes('すべて表示'), 'narrow overview shows first five open items and a show-all button');
      click('#opens-more'); check([...$('opens').querySelectorAll('li')].filter(li => li.getClientRects().length).length > 5, 'show-all reveals every open item');
      click('#opens-more');
    }
    S.entries = realEntries; renderWorld();
  }
  click('[data-page="book"]');
  console.log('smoke: book');
  const facets = () => $('facets').querySelector('details');
  const wideFilter = innerWidth >= 1000;
  if (wideFilter) {
    // 広い画面では、絞り込みは左の常設サイドバーとして開いて始まる（2026-11-02）。
    check(facets() && facets().open, 'filters start open as a sidebar on wide screens');
    check($('facets').getBoundingClientRect().width > 200 && $('facets').getBoundingClientRect().right <= $('bookbody').getBoundingClientRect().left, 'filter sits in a left column');
    { const bad = window.__sepGaps(); check(bad.length === 0, 'separators keep --space-line with filters open: ' + (bad.slice(0, 8).join(', ') || 'ok')); }
    check(facets().querySelector('summary').textContent.trim() === '絞り込み', 'tag filter has a panel heading, not a pill');
    {
      const grip = document.querySelector('[data-facets-resize]');
      const width = () => Math.round($('facets').getBoundingClientRect().width);
      check(grip && getComputedStyle(grip).display !== 'none', 'filter sidebar has a visible resize handle');
      const before = width();
      grip.setPointerCapture = () => {}; grip.releasePointerCapture = () => {};
      const x = grip.getBoundingClientRect().left + 5;
      grip.dispatchEvent(new PointerEvent('pointerdown', {pointerId:31, button:0, clientX:x, bubbles:true}));
      grip.dispatchEvent(new PointerEvent('pointermove', {pointerId:31, clientX:x + 40, bubbles:true}));
      grip.dispatchEvent(new PointerEvent('pointerup', {pointerId:31, clientX:x + 40, bubbles:true}));
      check(width() > before, 'filter sidebar width can be dragged');
      grip.focus();
      grip.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight', bubbles:true}));
      check(width() === before + 50, 'keyboard changes the filter width');
      grip.dispatchEvent(new MouseEvent('dblclick', {bubbles:true}));
      check(width() === 250, 'double click resets the filter width');
    }
    {
      // 絞り込みの値にフォーカスが残っていても、ページ送りのキーはページを動かす（2026-11-02）。
      const chip = document.querySelector('#facets .f:not(:disabled)');
      check(chip, 'filter has a value to focus');
      chip.focus();
      $('facets').scrollTop = 0; scrollTo(0, 0);
      const original = window.scrollTo; let called = null;
      window.scrollTo = (opts) => { called = opts; };
      const event = new KeyboardEvent('keydown', {key:'End', bubbles:true, cancelable:true});
      const notPrevented = chip.dispatchEvent(event);
      window.scrollTo = original;
      check(!notPrevented && called && called.top === document.documentElement.scrollHeight, 'page keys scroll the page from the filter');
      check($('facets').scrollTop === 0, 'page keys do not scroll the filter');
      chip.blur();
    }
    const unsetValue = document.querySelector('#facets [data-fc="未定"][data-fv="なし"]') ? 'なし' : 'あり';
    click(`#facets [data-fc="未定"][data-fv="${unsetValue}"]`);
    const filteredIds = () => [...document.querySelectorAll('#bookbody [data-drag]')].map(el => el.dataset.drag).join('/');
    const idsBeforeFold = filteredIds(), expandedWidth = $('facets').getBoundingClientRect().width;
    check(facets().querySelector('summary').textContent.includes('選択中 1'), 'open filter indicates active selection');
    click('#facets summary');
    // refreshを直後に発生させ、非同期toggleの前でも開閉を失わない。
    await refresh();
    check(!facets().open && $('facets').getBoundingClientRect().width < expandedWidth && filteredIds() === idsBeforeFold, 'fold shrinks the sidebar without changing results across immediate refresh');
    check(facets().querySelector('summary').textContent.includes('1'), 'closed filter keeps the selected count in the rail');
    check(!document.querySelector(`#facets [data-fv="${unsetValue}"]`).checkVisibility(), 'closed filter buttons are not visible');
    { const bad = window.__sepGaps(); check(bad.length === 0, 'separators keep --space-line with filters closed: ' + (bad.slice(0, 8).join(', ') || 'ok')); }
    {
      // 区切り線と操作の印は、フォーカス枠（外へ4px）より広く離す（2026-11-01、2回目の指摘）。
      const gapToLine = (box, line) => line - box.bottom;
      const bar = $('booktabs').getBoundingClientRect();
      const tab = document.querySelector('#booktabs button[aria-selected="true"]').getBoundingClientRect();
      check(gapToLine(tab, bar.bottom - 1) >= 6, 'selected tab keeps clear of the divider: ' + Math.round(gapToLine(tab, bar.bottom - 1)));
      const facetsBox = $('facets').getBoundingClientRect();
      const railSummary = facets().querySelector('summary').getBoundingClientRect();
      check(facetsBox.width <= 48 && railSummary.width <= facetsBox.width + 1, 'the folded filter stays in a narrow rail');
    }
    click('[data-kind="用語"]');
    check(facets().open, 'term filter also starts open on wide screens');
    click('#facets summary');
    click('[data-kind="人物"]');
    check(!facets().open, 'character rail state survives tab switch');
    click('#facets summary');
    check(document.querySelector(`#facets [data-fv="${unsetValue}"]`).getAttribute('aria-pressed') === 'true', 'reopen preserves selected tag');
    click('#facets [data-fc=""]');
    check(!facets().querySelector('.facet-selection') && sel.人物.未定.size === 0, 'filter clear removes selected count and conditions');
    click('[data-kind="用語"]'); check(!facets().open, 'term rail state survives tab switch');
    click('[data-kind="人物"]');
    $('q').value = '一致しないタグ折りたたみ試験'; $('q').dispatchEvent(new Event('input', {bubbles:true}));
    check(document.querySelector('#bookbody .empty') && facets().open, 'zero results keep the filter open and available');
  } else {
    // 狭い画面では、今までどおり一覧の上で開く。
    check(facets() && !facets().open, 'filters start folded on narrow screens');
    { const bad = window.__sepGaps(); check(bad.length === 0, 'separators keep --space-line with filters closed: ' + (bad.slice(0, 8).join(', ') || 'ok')); }
    click('#facets summary');
    check(facets()?.open && facets().querySelector('summary').textContent === '絞り込み', 'tag filter opens above the list');
    { const bad = window.__sepGaps(); check(bad.length === 0, 'separators keep --space-line with filters open: ' + (bad.slice(0, 8).join(', ') || 'ok')); }
    const unsetValue = document.querySelector('#facets [data-fc="未定"][data-fv="なし"]') ? 'なし' : 'あり';
    click(`#facets [data-fc="未定"][data-fv="${unsetValue}"]`);
    const filteredIds = () => [...document.querySelectorAll('#bookbody [data-drag]')].map(el => el.dataset.drag).join('/');
    const idsBeforeFold = filteredIds(), expandedHeight = $('facets').getBoundingClientRect().height;
    click('#facets summary');
    await refresh();
    check(!facets().open && $('facets').getBoundingClientRect().height < expandedHeight && filteredIds() === idsBeforeFold, 'fold hides filters without changing results across immediate refresh');
    check(facets().querySelector('summary').textContent.includes('選択中 1'), 'closed filter indicates active selection');
    check(!document.querySelector(`#facets [data-fv="${unsetValue}"]`).checkVisibility(), 'closed filter buttons are not visible');
    {
      const gapToLine = (box, line) => line - box.bottom;
      const bar = $('booktabs').getBoundingClientRect();
      const tab = document.querySelector('#booktabs button[aria-selected="true"]').getBoundingClientRect();
      check(gapToLine(tab, bar.bottom - 1) >= 6, 'selected tab keeps clear of the divider: ' + Math.round(gapToLine(tab, bar.bottom - 1)));
      const facetsBox = $('facets').getBoundingClientRect();
      const chipPill = facets().querySelector('summary').getBoundingClientRect();
      check(gapToLine(chipPill, facetsBox.bottom - 1) >= 6, 'filter pill keeps clear of the divider: ' + Math.round(gapToLine(chipPill, facetsBox.bottom - 1)));
    }
    click('[data-kind="用語"]');
    check(!facets().open, 'term disclosure starts folded too');
    if (!facets().open) click('#facets summary');
    click('#facets summary'); click('[data-kind="人物"]');
    check(!facets().open, 'character fold survives tab switch');
    click('#facets summary');
    check(document.querySelector(`#facets [data-fv="${unsetValue}"]`).getAttribute('aria-pressed') === 'true', 'reopen preserves selected tag');
    click('#facets [data-fc=""]');
    check(!facets().querySelector('.facet-selection') && sel.人物.未定.size === 0, 'filter clear removes selected count and conditions');
    click('[data-kind="用語"]'); check(!facets().open, 'term fold survives tab switch');
    click('#facets summary'); click('[data-kind="人物"]');
    $('q').value = '一致しないタグ折りたたみ試験'; $('q').dispatchEvent(new Event('input', {bubbles:true}));
    check(document.querySelector('#bookbody .empty') && facets().open, 'zero results keep disclosure and filters available');
  }
  { const empty = document.querySelector('#bookbody .empty-state'); check(empty?.querySelector('.empty-mark > svg.icon') && empty.querySelector('.empty-title')?.textContent.includes('条件に合う') && empty.querySelector('.empty-actions [data-clear-search]'), 'zero results use the shared empty state with mark, title and the clear action'); }
  click('[data-clear-search]');
  {
    // 一覧をスクロールしても、種類のタブ・検索・大きさ・追加と（広い画面では）絞り込みが見えたまま残る。
    const filler = Array.from({length: 24}, (_, i) => ({id:'c-scroll'+i, kind:'人物', name:'スクロール確認'+i, tags:{}}));
    const realEntries = S.entries; S.entries = [...realEntries, ...filler]; renderBook();
    const heights = size => { click(`[data-card-size="${size}"]`); return [...new Set([...document.querySelectorAll('#bookbody .en')].map(el => Math.round(el.getBoundingClientRect().height)))]; };
    for (const size of ['small', 'large', 'medium']) { const h = heights(size); check(Math.max(...h) - Math.min(...h) <= 1, `cards share one height (${size}): ${h}`); }
    // 大は横長: 絵（1:√2の縦）が左、名前が右。カードの高さは幅の半分より低い（前の縦長は 475×1037）。
    // 画面の高さとは比べない（最小の 720×520 では、横長でも画面の半分を数px超える。2026-10-27）。ステータスは1行ずつ。
    { click('[data-card-size="large"]'); const card = [...document.querySelectorAll('#bookbody .en')].find(el => el.querySelector('.cs-lines')) || document.querySelector('#bookbody .en');
      const face = card.querySelector('.face').getBoundingClientRect(), name = card.querySelector('.character-name').getBoundingClientRect(), box = card.getBoundingClientRect();
      check(face.right <= name.left + 1 && Math.abs(face.height / face.width - Math.SQRT2) < .02 && box.height < box.width / 2, `large card is horizontal: face ${Math.round(face.width)}x${Math.round(face.height)}, card ${Math.round(box.width)}x${Math.round(box.height)}, view ${innerWidth}x${innerHeight}`);
      const lines = card.querySelector('.cs-lines');
      check(!lines || lines.getBoundingClientRect().bottom <= box.bottom + 1, 'status lines stay inside the large card');
      click('[data-card-size="medium"]'); }
    check(document.querySelector('[data-card-size="medium"]').getAttribute('aria-pressed') === 'true' && document.querySelector('#bookbody .entries').dataset.cardSize === 'medium', 'card size choice shown');
    // 表示（カードの大きさ）は種類のタブごとに覚え、カードのないタブでは出さない。
    click('[data-kind="用語"]');
    check(!$('card-size').hidden && document.querySelector('[data-card-size="medium"]'), 'term tab shows display options');
    click('[data-card-size="large"]');
    check(localStorage.getItem('ouip.cardSize.用語') === 'large' && document.querySelector('#bookbody .entries').dataset.cardSize === 'large', 'term tab remembers its own card size');
    click('[data-kind="人物"]');
    check(document.querySelector('#bookbody .entries').dataset.cardSize === 'medium', 'character tab keeps its own card size');
    click('[data-book-tab="organizations"]');
    check($('card-size').hidden, 'organization tab hides display options');
    click('[data-book-tab="statuses"]');
    check($('card-size').hidden, 'status tab hides display options');
    click('[data-kind="人物"]');
    check(!$('card-size').hidden && document.querySelector('#bookbody .entries').dataset.cardSize === 'medium', 'character tab shows display options again');
    window.scrollTo(0, 900); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const topBottom = document.querySelector('.top').getBoundingClientRect().bottom, tabs = $('booktabs').getBoundingClientRect(), search = $('q').getBoundingClientRect(), add = $('addentry').getBoundingClientRect();
    check(scrollY > 300 && tabs.top >= topBottom - 1 && tabs.bottom < innerHeight && search.top > 0 && search.bottom < innerHeight && add.top > 0, 'toolbar stays visible while the list scrolls');
    if (innerWidth >= 1000) {
      const f = $('facets').getBoundingClientRect();
      check(f.top > 0 && f.top < innerHeight / 2 && f.left < $('bookbody').getBoundingClientRect().left, 'filter column stays on the left while scrolling');
      check(parseFloat(getComputedStyle($('facets')).paddingLeft) >= 8, 'filter surface has a left inset');
      scrollTo(0, document.documentElement.scrollHeight);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const facetBottom = $('facets').getBoundingClientRect(), barBottom = document.querySelector('.book-toolbar').getBoundingClientRect();
      check(facetBottom.top >= barBottom.bottom - 1, 'filter top stays below the toolbar at the page bottom: ' + Math.round(facetBottom.top) + '/' + Math.round(barBottom.bottom));
      // 折りたたんだ細い列: 文字を面の中で中央に置き、展開の印が画面内に残り、下端でも列が付いてくる（2026-11-02）。
      const det = $('facets').querySelector('details[data-facet-tab]');
      det.open = false;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const rail = $('facets').getBoundingClientRect(), sum = det.querySelector('summary'), sumBox = sum.getBoundingClientRect();
      const sumStyle = getComputedStyle(sum), marker = getComputedStyle(sum, '::after');
      const markerBottom = sumBox.top + parseFloat(marker.top) + parseFloat(marker.height);
      check(Math.abs(rail.width - 44) < 1.5 && Math.abs(sumBox.width - rail.width) < 2 && sumStyle.alignItems === 'center' && parseFloat(sumStyle.paddingTop) >= 40,
        'collapsed filter rail pads and centers its label');
      check(markerBottom > sumBox.top && markerBottom <= innerHeight, 'collapsed filter keeps the expand marker in view: ' + Math.round(markerBottom) + '/' + innerHeight);
      scrollTo(0, document.documentElement.scrollHeight);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const railBottom = $('facets').getBoundingClientRect();
      const barAtBottom = document.querySelector('.book-toolbar').getBoundingClientRect();
      check(railBottom.top >= barAtBottom.bottom - 1 && railBottom.bottom <= innerHeight, 'collapsed filter rail stays below the toolbar at the page bottom: ' + Math.round(railBottom.top) + '/' + Math.round(barAtBottom.bottom));
      det.open = true;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    window.scrollTo(0, 0); S.entries = realEntries; renderBook();
  }
  click('#attributes-btn');
  check($('viewer').classList.contains('attributes-viewer') && document.querySelectorAll('[data-attr-row]').length === 4, 'attribute manager lists the definitions');
  {
    const help = document.querySelector('.attr-type-help');
    const options = [...document.querySelectorAll('#attr-type option')].map((o) => o.textContent).join('/');
    check(help && help.textContent.includes('どう入れるか') && help.textContent.includes('選択肢から1つ'), 'type help explains what a type is, with an example');
    // ui-lint-ignore（画面に出さない旧い名前が残っていないかを検査で確かめる）
    check(options.includes('選択肢から1つ') && options.includes('選択肢から複数') && !options.includes('複数選択'), 'type options say what the value looks like: ' + options);
  }
  click('[data-attr-page="views"]');
  check(document.querySelectorAll('[data-attr-view-check="card"]').length === 4 && document.querySelector('[data-attr-view-check="card"][data-id="体重"]').checked, 'views table shows card membership');
  click('[data-attr-page="promote"]');
  check(document.querySelector('[data-promote-check][data-id="種族"]') && !document.querySelector('[data-promote-run]').disabled, 'free tags are offered for promotion');
  click('[data-vclose]');
  click('#addentry');
  check([...document.querySelectorAll('#booktabs [role="tab"]')].slice(0,3).map(b => b.textContent.replace(/\d/g,'')).join('/') === 'キャラ/組織/関係図', 'character/organization/graph navigation grouped');
  check(document.querySelector('[data-addtag]').textContent.includes('固有タグを追加') && document.querySelector('[data-attr-form-add]').textContent.includes('共通タグを追加'), 'attribute and free tag actions');
  check([...document.querySelectorAll('#f-attrs [data-tk]')].map((i) => i.value).join('/') === '年齢/身長/所属', 'default attributes');
  check([...document.querySelectorAll('#f-free [data-tk]')].map((i) => i.value).join('/') === '性別/身分/誕生日', 'default free tags');
  {
    const note = [...document.querySelectorAll('.tag-layer-note')].map((p) => p.textContent).join('');
    check(note.includes('作品共通') && note.includes('一人ひとり') && note.includes('昇格'), '編集画面に共通タグと固有タグの使い分けを説明する文がある（1 文にまとめる）');
  }
  click('[data-attr-form-new]');
  document.querySelector('[data-new-attr-name]').value = '血液型';
  document.querySelector('[data-new-attr-type]').value = 'select';
  document.querySelector('[data-new-attr-meta]').value = 'A型、B型';
  click('[data-new-attr-create]'); await wait();
  check([...document.querySelectorAll('#f-attrs [data-tk]')].some((i) => i.value === '血液型'), 'new attribute can be made in the entry form');
  check((await ouip.load()).world.attributes.some((a) => a.id === '血液型'), 'new attribute is saved from the entry form');
  [...document.querySelectorAll('#f-attrs [data-trow]')].find((r) => r.querySelector('[data-tk]').value === '血液型')?.querySelector('[data-rmtag]').click();
  const attrAddSelect = document.querySelector('[data-attr-form-select]');
  attrAddSelect.value = '体重';
  click('[data-attr-form-add]');
  check([...document.querySelectorAll('#f-attrs [data-tk]')].some((i) => i.value === '体重'), 'attribute added from the entry form');
  click('[data-tagpreset="種族"]');
  check(document.querySelector('[data-tagpreset="種族"]').disabled, "preset disabled");
  const gender = [...document.querySelectorAll("[data-trow]")].find((r) => r.querySelector("[data-tk]").value === "性別");
  gender.querySelector('[data-tagvalue="女性"]').click();
  check(gender.querySelector("[data-tv]").value === "女性", "value picker");
  document.querySelector('[data-trow] [data-rmtag]').click();
  check([...document.querySelectorAll('[data-attr-form-select] option')].some((o) => o.value === '年齢'), "removed attribute is available to add");
  click('[data-addsection]');
  document.querySelector('[data-section-title]').value = "生い立ち";
  document.querySelector('[data-section-text]').value = "一行目\n二行目";
  $('f-name').value = "新しい人物";
  $('f-reading').value = 'あたらしいじんぶつ';
  click('[data-image-add]'); await wait();
  const originalCharacterImage = JSON.parse($('f-images').value)[0].image;
  check(document.querySelector('[data-crop-summary]') && document.querySelector('[data-edit-crops]'), 'crop summary after adding an image');
  click('[data-edit-crops]'); await wait();
  check($('viewer').classList.contains('crop-editor') && document.querySelectorAll('[data-crop-tab]').length === 3, 'crop editor opens with three frames');
  const draftZoom = $('viewer').querySelector('[data-crop-zoom]');
  draftZoom.value = '120'; draftZoom.dispatchEvent(new Event('input', { bubbles: true }));
  click('[data-crop-close]'); await wait();
  check($('veil').hidden && $('f-name').value === '新しい人物' && $('f-reading').value === 'あたらしいじんぶつ', 'crop editor preserves adjacent input');
  check(JSON.parse($('f-crops').value).large?.zoom === 1.2, 'crop draft is kept in the form');
  const tagGroup = $('f-tags').closest('details'), draftTag = gender.querySelector('[data-tv]');
  tagGroup.querySelector('summary').click();
  check(!tagGroup.open && gender.querySelector('[data-tv]') === draftTag && draftTag.value === '女性' && $('f-name').value === '新しい人物', 'folding preserves exact unsaved tag DOM and input');
  tagGroup.querySelector('summary').click();
  click('[data-editor-expand]');
  check($('drawer').classList.contains('editor-expanded') && $('f-name').value === '新しい人物','expand preserves input');
  click('[data-editor-expand]');
  $('ef').requestSubmit(); await wait();
  const person = (await ouip.load()).entries.find((e) => e.name === "新しい人物");
  check(person.reading === 'あたらしいじんぶつ' && document.querySelector(`[data-drag="${person.id}"] .name-reading`).textContent === person.reading,'reading saved/displayed');
  check(person.sections[0].text === "一行目\n二行目" && person.tags.体重 && !('年齢' in person.tags), "saved sections/tags");
  check(document.querySelector('[data-detail-group="section-0"]').textContent.includes('生い立ち'), "detail section");
  const folded = document.querySelector('[data-detail-group="section-0"]');
  folded.open = false; await wait();
  check(!folded.open, 'detail section collapses');
  click('[data-edit]');
  $('f-desc').value = '拡大後も保持';
  const body = $('drawer').querySelector('.drawer-body'); body.scrollTop = body.scrollHeight;
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 && r.width > 0; };
  check(visible(document.querySelector('[data-editor-expand]')) && visible($('ef').querySelector('[type="submit"]')), 'editor expand/decision remain visible at bottom');
  click('[data-editor-expand]');
  check($('drawer').getBoundingClientRect().width >= document.documentElement.clientWidth - 1 && $('f-desc').value === '拡大後も保持', 'existing character edit expands full width without losing input: ' + $('drawer').getBoundingClientRect().width + '/' + document.documentElement.clientWidth);
  const weightRow = [...document.querySelectorAll('[data-trow]')].find(r => r.querySelector('[data-tk]').value === '体重');
  weightRow.querySelector('[data-tv]').value = '50'; weightRow.querySelector('[data-tag-unit]').value = 'kg'; weightRow.querySelector('[data-tag-position]').value = 'above';
  $('ef').requestSubmit(); await wait();
  check((await ouip.load()).entries.find(e => e.id === person.id).tagPositions.体重 === 'above', 'tag placement persists');
  const weightText = () => document.querySelector(`[data-drag="${person.id}"] .card-tags-above`).textContent;
  check(weightText().includes('体重') && weightText().includes('50kg') && !weightText().includes('kgkg'), 'numeric weight/card label/position uses kg once');
  click('[data-edit]');
  const reopenedWeight = [...document.querySelectorAll('[data-trow]')].find(r => r.querySelector('[data-tk]').value === '体重');
  check(reopenedWeight.querySelector('[data-tv]').value === '50' && reopenedWeight.querySelector('[data-tag-unit]').value === 'kg', 'numeric weight and kg reopen separately');
  reopenedWeight.querySelector('[data-tag-unit]').value = 'lb'; $('ef').requestSubmit(); await wait();
  check(weightText().includes('50lb') && !weightText().includes('50kg'), 'selecting lb changes suffix without converting numeric value');
  click('[data-edit]');
  const poundRow = [...document.querySelectorAll('[data-trow]')].find(r => r.querySelector('[data-tk]').value === '体重');
  check(poundRow.querySelector('[data-tv]').value === '50' && poundRow.querySelector('[data-tag-unit]').value === 'lb', 'lb unit saved and reopens');
  $('ef').requestSubmit(); await wait();
  const weighted = (await ouip.load()).entries.find(e => e.id === person.id);
  check(weighted.tags.体重[0] === '50' && weighted.tagUnits.体重 === 'lb', 'numeric value and selected unit saved through IPC');
  const legacyWeight = await ouip.saveEntry({kind:'人物',name:'旧単位つき体重',tags:{体重:['50kg']},tagUnits:{体重:'kg'}}); await refresh();
  const legacyWeightText = document.querySelector(`[data-drag="${legacyWeight.id}"]`).textContent;
  check(legacyWeightText.includes('50kg') && !legacyWeightText.includes('50kgkg'), 'legacy suffix is not duplicated on card');
  await wait(); check(!document.querySelector('[data-detail-group="section-0"]').open, 'detail collapsed state survives edit/save');
  click('[data-editor-expand]');
  click('[data-close]');
  // 数値変更・任意表記併記・未定への戻しを実フォーム/IPC/再表示で確認。
  click('[data-kind="出来事"]'); click('#addentry');
  $('f-name').value = '年表の確認'; $('f-year').value = '123'; $('f-ylabel').value = '転機';
  $('ef').requestSubmit(); await wait();
  const timelineEntry = (await ouip.load()).entries.find(e => e.name === '年表の確認');
  check(timelineEntry.year.n === 123, 'timeline number saved');
  check(document.querySelector('.tl .year-number').textContent.includes('123年') && document.querySelector('.tl .year-label').textContent === '転機', 'timeline number and label visible');
  click('[data-edit]'); $('f-year').value = '456'; $('ef').requestSubmit(); await wait();
  check((await ouip.load()).entries.find(e => e.id === timelineEntry.id).year.n === 456 && document.querySelector('.tl .year-number').textContent.includes('456年'), 'timeline number change reflected');
  click('[data-edit]'); $('f-year').value = ''; $('ef').requestSubmit(); await wait();
  check((await ouip.load()).entries.find(e => e.id === timelineEntry.id).year.n === null && document.querySelector('.tl .year-number').textContent === '年 未定', 'timeline cleared to unknown');
  click('[data-edit]'); $('f-desc').value = '未定のまま説明を編集'; $('ef').requestSubmit(); await wait();
  check((await ouip.load()).entries.find(e => e.id === timelineEntry.id).year.n === null, 'timeline unknown survives edit');
  click('[data-edit]'); $('f-year').value = '0'; $('ef').requestSubmit(); await wait();
  check((await ouip.load()).entries.find(e => e.id === timelineEntry.id).year.n === 0 && document.querySelector('.tl .year-number').textContent.includes('0年'), 'timeline zero year');
  click('[data-close]'); click('[data-kind="人物"]');
  check($('wspanel').hidden && document.querySelector('.en').draggable === false, "no board auto open");
  const event = new Event('dragstart', { bubbles: true, cancelable: true });
  event.dataTransfer = { setData() {}, effectAllowed: "" };
  document.querySelector('.en').dispatchEvent(event);
  check($('wspanel').hidden && event.defaultPrevented, "drag must not open board");
  // ボードを開くときは、開いている詳細を閉じる（2026-11-17）。
  openEntry(person.id); await wait();
  check(!$('drawer').hidden && $('wspanel').hidden, 'detail opens while the board is closed');
  toggleBoard(true);
  check(!$('wspanel').hidden && $('drawer').hidden && cur === null, 'opening the board closes the open detail');
  toggleBoard(false);
  check($('wspanel').hidden, 'board closes again');
  click('[data-book-tab="graphs"]');
  check($('bookview').hidden && !$('booktabs').querySelector('[data-view="相関図"]'), 'graph is independent tab');
  console.log('smoke: first graph');
  // 旧図の人物アイコン表示は閲覧互換として維持（新自由ノードへは継承しない）。
  const graphFace = document.querySelector('.nd foreignObject img');
  check(graphFace && graphFace.getAttribute('src').includes(state.entries.find((e) => e.icon).icon), "legacy read-only graph icon");
  click('[data-kind="用語"]');
  const termImage=document.querySelector('.en img');
  await wait();
  // 既に描画済みの同じURLへ再度decode()するとElectronでは待機し続ける場合がある。
  if(!termImage.complete || !termImage.naturalWidth) await Promise.race([termImage.decode(),new Promise((_,reject)=>setTimeout(()=>reject(Error('term image decode timed out: '+termImage.src)),3000))]);
  check(termImage.complete && termImage.naturalWidth>0,'term image rendered');
  click('[data-entry]'); click('[data-edit]');
  check($('f-image') && !$('f-icon'), "term image edit");
  click('[data-clear-character="image"]');
  click('[data-pick-character="image"]'); await wait();
  check($('f-image').value === state.world.image, "term picker handler");
  click('#drawer [data-entry]'); click('[data-close]');
  click('[data-book-tab="maps"]');
  check(bookTab === 'maps' && !document.querySelector('#bookview button') && $('facets').hidden && $('q').hidden, 'map is its own tab without the small view switch');
  if (innerWidth >= 1000) { const mapBox = document.querySelector('#bookbody .vis svg').getBoundingClientRect(); check(mapBox.bottom <= innerHeight + 1 && mapBox.top > 0, 'map fits in the window so the whole map is visible without page scroll'); }
  console.log('smoke: first map');
  const background = document.querySelector('.map-background');
  click('[data-place]'); await wait();
  check(background === document.querySelector('.map-background'), "pin placement recreated background");
  const pin = document.querySelector('[data-node][data-which="geo"]');
  // 合成PointerEventにはOSのポインターがないので、captureだけ模擬する。
  pin.setPointerCapture = () => {};
  const rect = pin.getBoundingClientRect();
  const point = {clientX:rect.left+10,clientY:rect.top+10,pointerId:1,bubbles:true};
  pin.dispatchEvent(new PointerEvent('pointerdown', point));
  pin.dispatchEvent(new PointerEvent('pointermove', {...point, clientX:point.clientX+40, clientY:point.clientY+30}));
  pin.dispatchEvent(new PointerEvent('pointerup', {...point, clientX:point.clientX+40, clientY:point.clientY+30}));
  await wait();
  check(background === document.querySelector('.map-background') && pin === document.querySelector('[data-node][data-which="geo"]'), "drag recreated map");
  const loaded = await ouip.load();
  const moved = loaded.world.maps[0].positions[loaded.entries.find((e) => e.kind === '場所').id];
  check(moved[0] !== 440 || moved[1] !== 325, "pin move not saved");
  // 地図を名前から追加し、独立した配置で切り替える。
  click('[data-new-diagram="maps"]'); $('diagram-name').value = '北方大陸'; $('diagram-form').requestSubmit(); await wait();
  console.log('smoke: map created');
  check(document.querySelectorAll('[data-node][data-which="geo"]').length === 0, 'new map independent');
  check(document.querySelector('.canvas-edit > [data-mapimg].primary') && document.querySelector('.canvas-hint.canvas-hint-corner')?.textContent.includes('背景の画像'), 'map without background offers choosing one on the canvas');
  click('[data-mapimg]'); await wait();
  check((await ouip.load()).world.maps.find(m=>m.name==='北方大陸').image, 'map background');
  check(document.querySelector('.canvas-edit details.menu [data-clear-map-image]') && !document.querySelector('.canvas-edit details.menu [data-adjust-map]') && !document.querySelector('.canvas-edit > [data-mapimg]') && document.querySelector('.canvas-view [data-camera-reset]'), 'map background tools gather in one canvas menu without an adjust action');
  check(document.querySelector('.map-background'), 'map background is drawn');
  const selector = $('diagram-select'); selector.value = loaded.world.maps[0].id; selector.dispatchEvent(new Event('change',{bubbles:true}));
  check(document.querySelectorAll('[data-node][data-which="geo"]').length === 1, 'switch map restores pins');
  {
    // 競合: ピンを動かした直後に背景を解除しても、古い位置でピンを戻さない。
    const mapId = loaded.world.maps[0].id, placeId = loaded.entries.find((e) => e.kind === '場所').id;
    const original = (await ouip.load()).world.maps.find(m => m.id === mapId);
    check(original.image && document.querySelector('[data-clear-map-image]'), 'race fixture map has background');
    const racePin = document.querySelector('[data-node][data-which="geo"]'); racePin.setPointerCapture = () => {};
    const r = racePin.getBoundingClientRect(), from = {clientX:r.left+10,clientY:r.top+10,pointerId:7,bubbles:true}, to = {...from, clientX:from.clientX+50, clientY:from.clientY+20};
    racePin.dispatchEvent(new PointerEvent('pointerdown', from));
    racePin.dispatchEvent(new PointerEvent('pointermove', to));
    racePin.dispatchEvent(new PointerEvent('pointerup', to));
    click('[data-clear-map-image]');
    await writes.idle();
    const raced = (await ouip.load()).world.maps.find(m => m.id === mapId);
    check(raced.image === null && JSON.stringify(raced.positions[placeId]) !== JSON.stringify(original.positions[placeId]), 'pin drag survives immediate background clear: ' + JSON.stringify({before: original.positions[placeId], after: raced.positions[placeId], image: raced.image}));
    await ouip.saveDiagram('maps', { id: mapId, image: original.image }); await refresh();
    check(document.querySelectorAll('[data-node][data-which="geo"]').length === 1, 'race fixture restored');
    // run()経由の書き込みは保存の列に並び、先に入った保存が終わるまで書かない。
    let release; const blocker = writes.write(() => new Promise(resolve => { release = resolve; }));
    click('[data-clear-map-image]'); await wait();
    check((await ouip.load()).world.maps.find(m => m.id === mapId).image === original.image, 'run write waits for earlier queued save');
    release(); await blocker; await writes.idle();
    check((await ouip.load()).world.maps.find(m => m.id === mapId).image === null, 'run write runs after earlier save');
    await ouip.saveDiagram('maps', { id: mapId, image: original.image }); await refresh();
  }
  const svg = document.querySelector('svg[data-camera]'), before = svg.getAttribute('viewBox');
  const plainWheel = new WheelEvent('wheel',{deltaY:-200,clientX:300,clientY:300,bubbles:true,cancelable:true});
  svg.dispatchEvent(plainWheel);
  check(svg.getAttribute('viewBox') !== before && plainWheel.defaultPrevented, 'map wheel zoom');
  const outside = new WheelEvent('wheel',{deltaY:-200,bubbles:true,cancelable:true}); $('bookbody').dispatchEvent(outside);
  check(!outside.defaultPrevented, 'wheel outside canvas remains page scroll');
  await freeGraphScenario();
  const place = await ouip.saveEntry({kind:'場所',name:'タブ移動確認'}); await refresh();
  openEntry(place.id); click('#drawer [data-place]'); await wait();
  check(bookTab === 'maps' && document.querySelector('[data-book-tab="maps"]').getAttribute('aria-selected') === 'true' && document.querySelector('svg[aria-label="地図"]'), 'place from detail selects map tab consistently');
  click('[data-close]'); click('[data-book-tab="graphs"]');
  click('#ws-toggle');
  const board = $('board'), initial=board.style.transform;
  document.querySelector('.boardwrap').dispatchEvent(new WheelEvent('wheel',{deltaY:-200,clientX:1000,clientY:300,bubbles:true,cancelable:true}));
  check(board.style.transform !== initial,'board zoom');
  const wrap=document.querySelector('.boardwrap');wrap.setPointerCapture=()=>{};
  const beforePan=board.style.transform;
  wrap.dispatchEvent(new PointerEvent('pointerdown',{clientX:1000,clientY:400,pointerId:3,bubbles:true}));
  wrap.dispatchEvent(new PointerEvent('pointermove',{clientX:1040,clientY:450,pointerId:3,bubbles:true}));
  wrap.dispatchEvent(new PointerEvent('pointerup',{clientX:1040,clientY:450,pointerId:3,bubbles:true}));
  check(board.style.transform!==beforePan,'board pan');
  // 拡大表示は、ウィンドウいっぱいで編集できる作業用。Escで戻る。
  click('[data-bs-action="expand"]');
  check(BoardShareUI.state.mode==='expanded' && !BoardShareUI.state.readOnly && $('wspanel').classList.contains('bs-expanded') && $('memo-new').getClientRects().length>0,'expanded stays editable');
  const itemsBefore=(await ouip.load()).board.items.length;
  $('memo-new').value='拡大表示のメモ'; $('memo-new').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})); await writes.idle(); await wait();
  check((await ouip.load()).board.items.length===itemsBefore+1,'expanded can add memo');
  for (let i=0;i<3 && BoardShareUI.state.mode;i++) document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  check(BoardShareUI.state.mode===null && !$('wspanel').classList.contains('bs-expanded'),'Escape leaves expanded');
  await ouip.saveBoard({items:[{id:'b-share',type:'entry',ref:person.id,x:20,y:20}],links:[]});
  await run(()=>Promise.resolve());
  check(board.querySelector('.bs-reading').textContent===person.reading,'board reading');
  click('[data-bs-action="present"]');
  const presentPanel=$('wspanel');
  check(BoardShareUI.state.readOnly && presentPanel.classList.contains('bs-present') && !presentPanel.classList.contains('bs-expanded') && getComputedStyle(presentPanel.querySelector('.wsh')).display==='none' && getComputedStyle(presentPanel.querySelector('.bs-present-controls')).display!=='none','presentation shows board only');
  click('[data-bs-action="fit"]'); check(board.style.transform.includes('scale('),'presentation fit');
  const snapshot=JSON.stringify((await ouip.load()).board);
  board.querySelector('.bi').dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true,cancelable:true}));
  board.querySelector('.bi').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}));
  check(JSON.stringify((await ouip.load()).board)===snapshot && !$('memo-ed'),'presentation blocks editing');
  await BoardShareUI.exportPNG();
  check($('bs-status').textContent.includes('PNG に'),'PNG export IPC');
  click('[data-bs-action="present-end"]');
  check(!BoardShareUI.state.readOnly && BoardShareUI.state.mode===null && !presentPanel.classList.contains('bs-present'),'presentation exits');
  window.confirm=()=>true;
  await BoardShareUI.exportShare();
  const beforeImport=JSON.stringify(await ouip.load());
  await BoardShareUI.importShare();
  for (let i=0;i<20 && !$('viewer').querySelector('.bs-preview img')?.naturalWidth;i++) await wait();
  check(!$('veil').hidden && $('viewer').querySelector('.bs-preview img')?.naturalWidth > 0 && JSON.stringify(await ouip.load())===beforeImport,'incoming board preview renders without writing');
  click('[data-bs-incoming-pick]');
  const memoChoice=document.querySelector('[data-bs-entry][value="memo"]'), skipChoice=document.querySelector('[data-bs-entry][value="skip"]');
  check(memoChoice?.checked && $('viewer').textContent.includes('同じ名前'),'duplicate card defaults to memo');
  skipChoice.checked=true; skipChoice.dispatchEvent(new Event('change',{bubbles:true}));
  check($('bs-incoming-form').querySelector('[type="submit"]').disabled,'nothing selected cannot be added');
  memoChoice.checked=true; memoChoice.dispatchEvent(new Event('change',{bubbles:true}));
  click('[data-bs-incoming-back]'); check($('viewer').querySelector('.bs-preview img'),'back returns to preview');
  click('[data-bs-incoming-pick]'); check(document.querySelector('[data-bs-entry][value="memo"]').checked,'choice survives back');
  $('bs-incoming-form').requestSubmit(); for (let i=0;i<20 && !$('veil').hidden;i++) await wait(); await writes.idle();
  const shared=await ouip.load();
  check(shared.board.items.length===2 && shared.entries.filter(e=>e.name===person.name).length===1 && shared.board.items.some(i=>i.type==='memo' && i.text.startsWith(person.name)),'duplicate imported as memo without a second character');
  check($('veil').hidden && !$('wspanel').hidden && $('bs-status').textContent.includes('取り込みました'),'import adds to board and reports');
  click('#update-btn');await wait();
  check($('update-status').textContent.includes('配布版'),'development updater disabled');
  click('[data-vclose]');
  check($('update-notice').hidden,'development has no startup notice');
  UpdatesUI.notice({ current:'0.2.1', supported:true, kind:'available', version:'0.2.2', notes:'- 更新して再起動する処理を改善\n- <script>unsafe</script>' });
  check(!$('update-notice').hidden && $('update-notice').textContent.includes('v0.2.2'),'notice version');
  check(!$('update-notice').querySelector('script'),'notice plain text');
  const noticeRect=$('update-notice').getBoundingClientRect();
  check(noticeRect.width>0 && $('update-notice').scrollWidth <= noticeRect.width+1,'notice layout');
  click('[data-update-dismiss]');
  check($('update-notice').hidden && $('update-btn').textContent==='アプリの更新あり','dismiss keeps update entry');
  UpdatesUI.notice({kind:'error'});
  check(!$('update-notice').hidden && $('update-notice').textContent.includes('再確認'),'offline notice');
  click('[data-update-retry]');await wait();
  check($('update-notice').hidden,'retry unsupported hides notice');
  UpdatesUI.panel({ current:'0.3.1', supported:true, kind:'available', version:'0.3.2', notes:'- カード画像の調整を修正' });
  check($('viewer').innerHTML.includes('data-update-now') && !$('viewer').innerHTML.includes('data-update-download'),'update panel goes from one click to download and restart');
  check($('viewer').innerHTML.includes('更新して再起動') && $('viewer').innerHTML.includes('自動'),'update panel explains automatic restart');
  click('[data-vclose]');
  click('#site-export-btn');
  check($('site-export-form') && !$('veil').hidden,'site export opens');
  check($('viewer').textContent.includes('閲覧用ページの名前'), 'site export names the file, not a shared site');
  check($('site-selection-count').textContent === '選択 0件' && $('site-export-form').querySelector('[type="submit"]').disabled,'site export starts empty');
  check(['standard','light','paper'].every(value=>$('site-template').querySelector(`option[value="${value}"]`)) && $('site-template').value==='standard','site export offers appearance templates');
  {
    const selectAll=$('site-select-all'), itemInputs=()=>[...$('site-export-form').querySelectorAll('[data-site-item]')];
    check(selectAll && !selectAll.disabled && itemInputs().length>0,'select-all is available');
    selectAll.checked=true; selectAll.dispatchEvent(new Event('change',{bubbles:true}));
    check(itemInputs().every(input=>input.checked) && $('site-selection-count').textContent === `選択 ${itemInputs().length}件`,'select-all checks every item');
    check(!$('site-export-form').querySelector('[type="submit"]').disabled,'select-all enables the export');
    selectAll.checked=false; selectAll.dispatchEvent(new Event('change',{bubbles:true}));
    check(itemInputs().every(input=>!input.checked) && $('site-export-form').querySelector('[type="submit"]').disabled,'select-all clears every item');
  }
  click('#site-export-form [data-vclose]');
  check($('veil').hidden,'site export closes');
  // 共有メニュー: 使う場面順（SNS・通話で見せる / 保存・身内へ受け渡す）の 2 グループ 6 操作。
  check($('share-menu')?.querySelector('summary')?.textContent.trim() === '共有', 'share menu is in the header');
  $('share-menu').open = true;
  {
    const ids = ['slide-export-btn','image-export-btn','board-slideshow-btn','site-export-btn','board-export-btn','board-import-btn'];
    check(ids.every(id => $(id)), 'share menu groups the six actions');
    const popButtons = [...$('share-menu').querySelectorAll('.menu-pop > button')].map(el => el.id);
    check(JSON.stringify(popButtons) === JSON.stringify(ids), 'share menu orders actions by use case');
  }
  check($('share-menu').closest('.tool-app') && $('settings-btn').closest('.tool-app') && $('save-btn').closest('.tool-data'), 'share sits with settings, apart from save and history');
  check(typeof globalThis.BoardShareUI?.exportShare === 'function' && typeof globalThis.BoardShareUI?.importShare === 'function', 'board share is reachable from the menu');
  await wait(); { const r = $('share-menu').querySelector('.menu-pop').getBoundingClientRect(); check(r.left >= -1 && r.right <= innerWidth + 1, `share menu stays within the viewport: ${Math.round(r.left)}-${Math.round(r.right)} of ${innerWidth}`); }
  check($('slide-export-btn').textContent.includes('概要スライドを書き出す') && $('image-export-btn').textContent.includes('人物シートを書き出す'), 'share menu labels slide export and character sheet');
  check($('board-slideshow-btn').textContent.includes('ボードをスライドショーで開く') && $('site-export-btn').textContent.includes('SNSへ直接貼れません'), 'share menu notes slideshow and HTML limit');
  // ボード 0 件時はスライドショー・ボード書き出しが無効になり、理由が出る。
  {
    const prevBoard = structuredClone(S.board);
    S.board = { items: [], links: [] };
    refreshShareMenu();
    check($('board-slideshow-btn').disabled && $('board-export-btn').disabled && $('share-note').textContent.includes('ボードに項目がない'), 'share menu disables board slideshow and export when board is empty');
    S.board = prevBoard;
    refreshShareMenu();
  }
  const shareSummary = $('share-menu').querySelector('summary');
  shareSummary.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(!$('share-menu').open && document.activeElement === shareSummary, 'Escape closes the share menu and returns focus');
  $('share-menu').open = true;
  document.querySelector('main').click();
  check(!$('share-menu').open, 'outside click closes the share menu');
  $('share-menu').open = true;
  click('#image-export-btn');
  check($('share-person-list').querySelector('.share-person-icon'), 'image export shows a face or initial');
  click('#viewer [data-vclose]');
  check(document.activeElement === shareSummary, 'closing the person picker returns focus');
  $('share-menu').open = true;
  click('#image-export-btn');
  click('#image-export-btn');
  check(!$('veil').hidden && $('viewer').classList.contains('share-picker-viewer'), 'image export asks for a person');
  check($('share-person-list').querySelectorAll('[data-share-person]').length > 0, 'image export lists people');
  {
    const search = $('share-person-search');
    search.value = '存在しない名前'; search.dispatchEvent(new Event('input', { bubbles: true }));
    check($('share-person-list').textContent.includes('該当する人物がいません'), 'image export search filters the list');
    search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true }));
  }
  click(`[data-share-person="${person.id}"]`);
  const sheetImage=()=>$('sheet-pages')?.querySelector('img');
  for (let i=0;i<80 && !sheetImage()?.naturalWidth;i++) await wait();
  check(!document.querySelector('#sheet-form')?.textContent.includes('確認用のウィンドウ'), 'sheet export no longer announces a capture window');
  check(!$('veil').hidden && sheetImage()?.naturalWidth===1080 && sheetImage().naturalHeight===1080,'sheet preview is exact default square size');
  const portraitSize=document.querySelector('[name="sheet-size"][value="portrait"]'); portraitSize.checked=true; portraitSize.dispatchEvent(new Event('change',{bubbles:true}));
  for (let i=0;i<80 && sheetImage()?.naturalHeight!==1350;i++) await wait();
  check(sheetImage()?.naturalWidth===1080 && sheetImage().naturalHeight===1350,'sheet preview follows chosen portrait size');
  const squareSize=document.querySelector('[name="sheet-size"][value="square"]'); squareSize.checked=true; squareSize.dispatchEvent(new Event('change',{bubbles:true}));
  for (let i=0;i<80 && sheetImage()?.naturalHeight!==1080;i++) await wait();
  check(sheetImage()?.naturalWidth===1080 && sheetImage().naturalHeight===1080,'sheet preview follows chosen size');
  const beforeSheet=JSON.stringify(await ouip.load());
  $('sheet-form').requestSubmit(); for (let i=0;i<80 && !$('veil').hidden;i++) await wait();
  check($('veil').hidden && $('toast').textContent.includes('枚を書き出しました') && JSON.stringify(await ouip.load())===beforeSheet,'sheet export saves images without changing data');
  // キャラ詳細画面へは書き出しボタンを置かない（2026-10-26 決定を維持）。
  click('[data-kind="人物"]'); click(`[data-entry="${person.id}"]`);
  check(!document.querySelector('#drawer [data-sheet-export]'), 'person detail does not place a sheet export button');
  click('[data-close]');
  // 概要スライド書き出し画面の開閉・縦横比切替・章チェック・空状態・Esc でフォーカス復元。
  $('share-menu').open = true;
  click('#slide-export-btn');
  const slideImage = () => document.querySelector('#slide-stage .slide-preview-img');
  for (let i = 0; i < 80 && !slideImage()?.naturalWidth; i++) await wait();
  check(!$('veil').hidden && $('slide-export-form') && document.querySelector('[name="slide-size"][value="portrait"]').checked, 'slide export opens with default 4:5 portrait');
  check(slideImage()?.naturalWidth === 1080 && slideImage().naturalHeight === 1350, 'slide preview renders exact 1080x1350 portrait');
  check(!document.querySelector('[data-slide-chap="stories"]').checked, 'stories chapter starts unchecked by default');
  {
    const landscape = document.querySelector('[name="slide-size"][value="landscape"]');
    landscape.checked = true; landscape.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 80 && slideImage()?.naturalWidth !== 1600; i++) await wait();
    check(slideImage()?.naturalWidth === 1600 && slideImage().naturalHeight === 900, 'slide preview switches to 1600x900 landscape');
    const portrait = document.querySelector('[name="slide-size"][value="portrait"]');
    portrait.checked = true; portrait.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 80 && slideImage()?.naturalHeight !== 1350; i++) await wait();
  }
  {
    const checkedBoxes = [...document.querySelectorAll('[data-slide-chap]:checked')];
    for (const cb of checkedBoxes) { cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true })); }
    await wait();
    check($('slide-count-pill').textContent === '0 / 20 枚' && $('slide-export-submit').disabled, 'unchecking all chapters shows empty state and disables export');
    const coverCb = document.querySelector('[data-slide-chap="cover"]');
    coverCb.checked = true; coverCb.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 80 && !slideImage()?.naturalWidth; i++) await wait();
    check(!$('slide-export-submit').disabled && $('slide-count-pill').textContent === '1 / 20 枚', 're-checking cover restores preview and export button');
  }
  (document.activeElement || $('slide-export-form')).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await wait();
  check($('veil').hidden && document.activeElement === shareSummary, 'Escape closes slide export modal and returns focus to share menu');
  // ボードに項目があるときは、共有メニューからボードのスライドショーを開いて終了できる。
  {
    const prevBoard = structuredClone(S.board);
    S.board.items.push({ id: 'b-slide-smoke', type: 'memo', text: 'スライドショー確認用メモ', x: 80, y: 80 });
    renderBoard();
    $('share-menu').open = true;
    check(!$('board-slideshow-btn').disabled, 'board slideshow button enables when board has items');
    click('#board-slideshow-btn'); await wait();
    check(BoardShareUI.state.mode === 'presentation', 'board slideshow opens from share menu');
    BoardShareUI.setPresentation(false); await wait();
    check(BoardShareUI.state.mode !== 'presentation', 'board slideshow closes cleanly');
    S.board = prevBoard;
    renderBoard();
  }
  {
    const checkedItems = () => [...$('site-export-form').querySelectorAll('[data-site-item]:checked')].map(input => input.dataset.siteItem + ':' + input.value).sort();
    for (const [tab, key] of [['graphs', 'graphIds'], ['maps', 'mapIds']]) {
      click(`[data-book-tab="${tab}"]`); await wait();
      const id = $('diagram-select')?.value;
      check(id && document.querySelector('.diagram-toolbar [data-site-export]'), `${tab} toolbar offers site export`);
      click('.diagram-toolbar [data-site-export]');
      check($('site-export-form') && JSON.stringify(checkedItems()) === JSON.stringify([key + ':' + id]) && $('site-selection-count').textContent === '選択 1件', `${tab} site export selects only the current one`);
      click('[data-vclose]');
    }
    click('[data-book-tab="organizations"]'); await wait();
    const orgButton = document.querySelector('.organization-row [data-site-export]');
    check(orgButton, 'organization row offers site export');
    if (orgButton) {
      const pre = JSON.parse(orgButton.dataset.siteExport);
      orgButton.click();
      const expected = [...pre.organizationIds.map(id => 'organizationIds:' + id), ...pre.entryIds.map(id => 'entryIds:' + id)].sort();
      check(pre.organizationIds.length === 1 && JSON.stringify(checkedItems()) === JSON.stringify(expected), 'organization site export selects that organization and its members');
      click('[data-vclose]');
    }
  }
  // 最小ウィンドウ・長文・フォーム末尾でも主要操作は表示領域内。
  click('[data-kind="人物"]'); click(`[data-entry="${person.id}"]`); click('[data-edit]');
  click('[data-editor-expand]');
  $('f-desc').value = '長い説明\n'.repeat(80);
  const editBody = $('drawer').querySelector('.drawer-body'); editBody.scrollTop = editBody.scrollHeight;
  check(visible(document.querySelector('[data-editor-expand]')) && visible($('ef').querySelector('[type="submit"]')), 'editor actions visible at configured window size');
  check($('drawer').scrollWidth <= $('drawer').clientWidth + 1, 'expanded editor no horizontal overflow');
  click('#drawer .editor-actions [data-entry]'); click('[data-close]');
  click('[data-book-tab="graphs"]'); click('[data-edit-diagram="graphs"]');
  const graphForm = $('free-diagram-form'), graphBody = graphForm.querySelector('.free-object-body');
  const spacing = document.createElement('div'); spacing.style.height = '1200px'; graphBody.append(spacing);
  graphBody.scrollTop = 0;
  check(visible(graphForm.querySelector('[type="submit"]')) && visible(graphForm.querySelector('[data-vclose]')), 'long free diagram dialog actions visible without scrolling');
  graphBody.scrollTop = graphBody.scrollHeight;
  check(visible(graphForm.querySelector('[type="submit"]')) && visible(graphForm.querySelector('[data-vclose]')), 'long free diagram dialog actions visible at bottom');
  click('#viewer [data-vclose]');
  await featureScenario(person.id);
  click('[data-kind="人物"]'); openEntry(person.id); click('[data-edit]');
  $('drawer').classList.add('editor-expanded');
  $('drawer').querySelector('.drawer-body').scrollTop = 700;
  // テストが開いた画面も含め、最後にまとめて判定する（2026-11-01）。
  {
    const layers = ['画面', '詳細/編集', 'ダイアログ', 'ボード'];
    check(layers.every(w => window.__flatCtx.has(w)), 'flat scan watched every layer: ' + [...window.__flatCtx].join(', '));
    const left = [...window.__flatSeen];
    check(left.length === 0, 'text-only action groups (all screens): ' + left.slice(0, 12).join(' / '));
  }
}

// 新機能は独立した段階で失敗を収集し、失敗時もactual mainの撮影/終了経路を通す。
async function featureScenario(personId) {
  window.addEventListener('error', ev => console.error('APP ERR: ' + ((ev.error && ev.error.stack) || ev.message || '')));
  window.addEventListener('unhandledrejection', ev => console.error('APP REJ: ' + (ev.reason && (ev.reason.stack || ev.reason.message) || String(ev.reason))));
  const $ = id => document.getElementById(id);
  const click = q => { const el = document.querySelector(q); if (!el) throw Error('missing: ' + q); el.click(); };
  const wait = (ms = 60) => new Promise(r => setTimeout(r, ms));
  const set = (q, value) => { const el = document.querySelector(q); if (!el) throw Error('missing: ' + q); el.value = value; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); };
  let failures = 0, orgs = [], graphId;
  const check = (ok, label) => { if (!ok) { failures++; console.error('FEATURE FAILED: ' + label); } else console.log('FEATURE OK: ' + label); };
  const stage = async (label, fn) => {
    console.log('features: ' + label);
    try { await fn(); } catch (e) { failures++; console.error('FEATURE FAILED: ' + label + ': ' + e.stack); }
    $('veil').hidden = true;
    if ($('ef')) { $('drawer').hidden = true; cur = null; }
  };
  await stage('image storage / card views / world image', async () => {
    $('drawer').hidden = true; cur = null; page = 'world'; render(); scrollTo(0,0);
    const sample = document.createElement('canvas'); sample.width = 900; sample.height = 600;
    const ctx = sample.getContext('2d');
    ctx.fillStyle = '#222733'; ctx.fillRect(0,0,900,600);
    ctx.fillStyle = '#6cc4b4'; ctx.fillRect(40,40,360,520);
    ctx.fillStyle = '#f0b866'; ctx.fillRect(500,40,360,520);
    ctx.fillStyle = '#12151c'; ctx.font = 'bold 80px sans-serif'; ctx.fillText('L',180,330); ctx.fillText('R',640,330);
    const blob = await new Promise(resolve => sample.toBlob(resolve,'image/png'));
    const source = await ouip.importEditedImage(new Uint8Array(await blob.arrayBuffer()));
    await run(() => ouip.updateWorld({image:source}));
    await refresh();
    const worldImage=$('world-image').querySelector('img'); if(!worldImage.complete || !worldImage.naturalWidth) await worldImage.decode();
    check(Math.abs(worldImage.naturalWidth/worldImage.naturalHeight-1.5)<.01,'world image keeps its original ratio');
    check(!document.querySelector('[data-adjust-world]'),'world image adjustment button is gone');
    page='book'; selectBookTab('人物'); render(); openEntry(personId); click('[data-edit]');
    check(document.querySelector('[data-crop-summary]') && document.querySelector('[data-edit-crops]'),'crop summary is shown in character edit');
    check(!document.querySelector('[data-image-adjust]') && !document.querySelector('[data-face]') && !document.querySelector('[data-image-control="icon"]'),'old image adjust / face / icon controls are gone');
    $('f-desc').value='見え方の入力';
    click('[data-edit-crops]'); await wait();
    check($('viewer').classList.contains('crop-editor'),'crop editor opens');
    check(document.querySelectorAll('[data-crop-tab]').length===3,'crop editor shows three frames');
    click('[data-crop-tab="small"]'); await wait();
    check(document.querySelector('[data-crop-tab="small"]').getAttribute('aria-pressed')==='true','small frame is selected');
    const zoom=$('viewer').querySelector('[data-crop-zoom]'); zoom.value='160'; zoom.dispatchEvent(new Event('input',{bubbles:true}));
    click('[data-crop-close]'); await wait();
    check(!$('viewer').classList.contains('crop-editor'),'crop editor closes');
    $('ef').requestSubmit(); await wait();
    const saved=(await ouip.load()).entries.find(e=>e.id===personId);
    check(saved.crops && saved.crops.small && Math.abs(saved.crops.small.zoom-1.6)<.001,'crop is saved to the entry');
    check(saved.desc==='見え方の入力','adjacent input is preserved');
    await refresh();
    const pic=document.querySelector(`[data-entry="${personId}"] .face img`); if(!pic.complete || !pic.naturalWidth) await pic.decode();
    check(/object-position/.test(pic.getAttribute('style') || '') && /scale\(1\.6\)/.test(pic.getAttribute('style') || ''),'card uses the saved crop');
    const iconAsset=saved.images[0].image;
    await ouip.saveEntry({id:personId,kind:'人物',name:saved.name,icon:iconAsset});
    await refresh(); openEntry(personId);
    const shownIcon=document.querySelector('#drawer .character-icon img');
    check(shownIcon && shownIcon.src.endsWith(iconAsset.split('/').pop()),'name icon uses the icon override');
    check(!document.querySelector('[data-face]'),'face choice is gone');
    await ouip.saveEntry({id:personId,kind:'人物',name:saved.name,icon:null});
    const legacyIcon=await ouip.saveEntry({kind:'人物',name:'旧アイコンの人',icon:iconAsset});
    await refresh(); openEntry(legacyIcon.id); await wait();
    check(!document.querySelector('[data-adjust-detail="icon"]'),'icon-only entry has no adjust button');
    check(document.querySelector('#drawer .character-icon img'),'icon-only entry shows the icon');
    $('drawer').hidden=true; cur=null;
    await ouip.deleteEntry(legacyIcon.id); await refresh();
    page='book'; selectBookTab('人物'); render(); scrollTo(0,0); await wait();
  });
  await stage('organization creation / multiple memberships', async () => {
    click('[data-book-tab="organizations"]');
    for (const name of ['試験組織A', '試験組織B']) {
      click('[data-new-organization]'); $('organization-name').value = name;
      check($('organization-form') && $('organization-form').querySelector('[type="submit"]').getBoundingClientRect().bottom <= innerHeight + 1, 'organization decision reachable: ' + name);
      $('organization-form').requestSubmit(); await wait();
    }
    orgs = (await ouip.load()).world.organizations.filter(o => o.name.startsWith('試験組織'));
    check(orgs.length === 2, 'organizations created through form/IPC');
    click('[data-kind="人物"]'); openEntry(personId); click('[data-edit]');
    for (const o of orgs) document.querySelector(`[data-organization-membership][value="${o.id}"]`).checked = true;
    $('ef').requestSubmit(); await wait();
    check((await ouip.load()).entries.find(e => e.id === personId).organizationIds.length === 2, 'multiple memberships saved');
    click('[data-edit]');
    check(document.querySelectorAll('[data-organization-membership]:checked').length === 2, 'multiple memberships reopen');
  });
  await stage('free graph independent of organization rename/delete / diagram CRUD', async () => {
    // 旧組織図の選択・囲み・penは廃止。組織は自由図へ連動しない。
    $('drawer').hidden=true; cur=null; click('[data-book-tab="graphs"]');
    graphId=S.world.graphs.find(g=>g.format==='free' && g.name==='自由ノード試験図・改名')?.id;
    if(!graphId) throw Error('free graph scenario did not leave its diagram');
    const freeGraphs=async()=>JSON.stringify((await ouip.load()).world.graphs.filter(g=>g.format==='free'));
    const before=await freeGraphs();
    click('[data-book-tab="organizations"]'); click(`[data-edit-organization="${orgs[0].id}"]`);
    set('#organization-name','自由図と独立した改名'); $('organization-form').requestSubmit(); await wait();
    check((await ouip.load()).world.organizations.find(o=>o.id===orgs[0].id).name==='自由図と独立した改名' && await freeGraphs()===before,'organization rename leaves all free diagrams unchanged');
    click(`[data-delete-organization="${orgs[1].id}"]`); $('organization-delete-form').requestSubmit(); await wait();
    const after=await ouip.load();
    check(!after.world.organizations.some(o=>o.id===orgs[1].id) && !after.entries.find(e=>e.id===personId).organizationIds.includes(orgs[1].id),'organization deletion clears membership, not character');
    check(await freeGraphs()===before,'organization deletion leaves all free diagrams unchanged');
    click('[data-book-tab="graphs"]');
    click('[data-new-diagram="graphs"]'); $('free-diagram-name').value='削除試験図'; $('free-diagram-form').requestSubmit(); await wait();
    const disposable=$('diagram-select').value;
    if(disposable===graphId || !S.world.graphs.some(g=>g.id===disposable && g.name==='削除試験図')) throw Error('disposable diagram was not created');
    click('[data-delete-diagram="graphs"]'); check((await ouip.load()).world.graphs.some(g=>g.id===disposable),'diagram deletion requires confirmation');
    click('[data-delete-diagram="graphs"]'); await wait();
    check(!(await ouip.load()).world.graphs.some(g=>g.id===disposable) && await freeGraphs()===before,'diagram deleted without changing other diagrams');
    $('diagram-select').value=graphId; $('diagram-select').dispatchEvent(new Event('change',{bubbles:true}));
  });
  await stage('retired relation UI absent / refresh preserves drafts / status assign save', async () => {
    openEntry(personId); click('[data-edit]');
    check($('f-status-assign') && $('f-status-assign').textContent.includes('ステータスタブで追加'), 'without definitions the status page points to the statuses tab');
    $('drawer').hidden = true; cur = null;
    // 世界観の定義（数値・文字の段階・自由な文字）を作ってから、キャラに割り当てる。
    await ouip.updateWorld({ statusConcept: { name: '試験RPG', card: 'radar', detail: 'bars', items: [{ name: '体力', mode: 'number', min: -10, max: 90, unit: '点' }, { name: '評価', mode: 'rough', levels: ['C', 'B', 'A'] }, { name: '固有スキル', mode: 'text' }] } });
    await refresh();
    const def = S.world.statusConcepts.find(c => c.name === '試験RPG'), [hp, grade, skill] = def.items;
    const item = id => `#f-status-assign [data-sa-item="${id}"]`;
    openEntry(personId); click('[data-edit]');
    click('#f-status-assign [data-sa-action="add"]');
    check(document.querySelector('#f-status-assign [data-sa-set="0"]'), 'assigning a definition adds its items');
    {
      const moves = [...document.querySelectorAll('#f-status-assign [data-sa-move]')];
      check(moves.length >= 2 && moves.every((b) => /^[↑↓]$/.test(b.textContent.trim()) && (b.getAttribute('aria-label') || '').includes('を') && b.title), 'status set reorder uses labeled arrow buttons like other lists');
    }
    check(!document.querySelector('#drawer .cs-graph, #drawer [data-cs-graph]'), 'values are not set by stepless dragging');
    set('#f-name', '人物未確定名'); set('#f-desc', '説明未確定文');
    set(item(hp.id) + ' [data-sa-value]', '37');
    click(item(hp.id) + ' [data-sa-step="1"]');
    check(document.querySelector(item(hp.id) + ' [data-sa-value]').value === '38', 'plus button steps the number by one');
    {
      const preview = document.querySelector('#f-status-assign [data-sa-preview]');
      check(preview && preview.textContent.includes('38'), 'assign preview shows the typed value without extra actions');
      check(!preview.querySelector('button'), 'assign preview is read-only');
    }
    click(item(grade.id) + ' [data-sa-level="2"]');
    set(item(skill.id) + ' [data-sa-value]', '霧読み');
    const draft = JSON.stringify(statusAssign.getDraft());
    const graphsBefore = JSON.stringify((await ouip.load()).world.graphs.filter(g => g.format === 'free'));
    check(!$('relf') && !$('editing-relations') && !document.querySelector('[data-editing-add-relation]'), 'character edit has no retired relation form');
    await refresh();
    check($('f-name').value === '人物未確定名' && $('f-desc').value === '説明未確定文' && JSON.stringify(statusAssign.getDraft()) === draft, 'background refresh preserves name/description/status draft');
    check((await ouip.load()).entries.find(e => e.id === personId).name !== '人物未確定名', 'background refresh does not save character draft');
    const peer = S.entries.find(e => e.kind === '人物' && e.id !== personId);
    if (!peer) throw Error('missing peer for background rename');
    await ouip.saveEntry({ id: peer.id, kind: '人物', name: '候補改名人物' });
    await ouip.updateWorld({ organization: { id: orgs[0].id, name: '候補改名組織' } }); await refresh();
    check(!$('relf') && !$('editing-relations'), 'refresh does not resurrect retired relation UI');
    check($('f-name').value === '人物未確定名' && JSON.stringify(statusAssign.getDraft()) === draft, 'background rename preserves edit drafts');
    check(JSON.stringify((await ouip.load()).world.graphs.filter(g => g.format === 'free')) === graphsBefore, 'character/organization rename does not rewrite free diagrams');
    $('ef').requestSubmit(); await wait();
    let saved = (await ouip.load()).entries.find(e => e.id === personId);
    check(JSON.stringify(saved.statusSets) === JSON.stringify([{ set: def.id, values: { [hp.id]: 38, [grade.id]: 2, [skill.id]: '霧読み' }, hidden: [] }]) && !('stats' in saved), 'number, letter grade and text values saved as an assignment');
    click('[data-kind="人物"]'); openEntry(personId);
    const radar = document.querySelector(`[data-drag="${personId}"] .cs-card .cs-radar`);
    check(!radar || radar.textContent.includes('A'), 'radar labels show the letter grade when drawn');
    check($('drawer').querySelector('.cs-detail').textContent.includes('霧読み') && $('drawer').querySelector('.cs-detail').textContent.includes('38点'), 'detail shows the number and the text item');
    click('[data-edit]');
    check(document.querySelector(item(hp.id) + ' [data-sa-value]').value === '38' && document.querySelector(item(grade.id) + ' [data-sa-level="2"]').getAttribute('aria-pressed') === 'true', 'values reopen in the editor');
    // 範囲外は保存しない（入力は残してその場で知らせる）
    set(item(hp.id) + ' [data-sa-value]', '200');
    $('ef').requestSubmit(); await wait();
    check(document.querySelector('#f-status-assign [data-sa-error]').textContent.includes('-10〜90') && (await ouip.load()).entries.find(e => e.id === personId).statusSets[0].values[hp.id] === 38, 'out-of-range value is rejected next to the field and not saved');
    set(item(hp.id) + ' [data-sa-value]', '38');
    document.querySelector(item(skill.id) + ' [data-sa-hide-item]').checked = true;
    $('ef').requestSubmit(); await wait();
    openEntry(personId);
    check(!$('drawer').querySelector('.cs-detail').textContent.includes('霧読み'), 'hidden item is not shown');
    click('[data-edit]');
    document.querySelector('[data-sa-hide-all]').checked = true;
    $('ef').requestSubmit(); await wait();
    saved = (await ouip.load()).entries.find(e => e.id === personId);
    click('[data-kind="人物"]');
    check(saved.statusHidden === true && !document.querySelector(`[data-drag="${personId}"] .cs-card`) && saved.statusSets[0].values[skill.id] === '霧読み', 'character can hide its status without losing values');
    openEntry(personId); click('[data-edit]');
    document.querySelector('[data-sa-hide-all]').checked = false;
    $('ef').requestSubmit(); await wait();
    // 大カードのステータスは、キャラごとに文字一覧とグラフを選べる。
    openEntry(personId); click('[data-edit]');
    document.querySelector('[data-sa-card-view]').value = 'graph';
    document.querySelector('[data-sa-card-view]').dispatchEvent(new Event('change', { bubbles: true }));
    $('ef').requestSubmit(); await wait();
    saved = (await ouip.load()).entries.find(e => e.id === personId);
    check(saved.statusCardView === 'graph', 'per-character card view saves graph');
    click('[data-kind="人物"]');
    check(document.querySelector(`[data-drag="${personId}"] .cs-card-graph`), 'large card column shows the graph for that character');
    {
      const col = document.querySelector(`[data-drag="${personId}"] .cs-card-graph`);
      check(col && col.querySelector('.cs-track, .cs-dots, .cs-radar') && !col.querySelector('.cs-readout, .cs-range') && !/〜/.test(col.textContent), 'graph column leaves out the text value rows');
    }
    // ステータスタブから全体の設定を開き、全員の大カードのステータスを揃える。
    selectBookTab('statuses'); render();
    click('[data-open-settings]');
    const bulkView = document.querySelector('[data-settings-card-view]');
    check(bulkView && bulkView.value === '' && bulkView.querySelector('option[value=""]')?.disabled, 'settings show a mixed card view state');
    bulkView.value = 'lines';
    bulkView.dispatchEvent(new Event('change', { bubbles: true })); await wait();
    const everyone = (await ouip.load()).entries.filter(e => e.kind === '人物');
    check(everyone.length > 1 && everyone.every(e => e.statusCardView !== 'graph'), 'settings apply lines to everyone');
    check(document.querySelector('[data-settings-card-view]').value === 'lines', 'settings keep the applied value');
    $('veil').hidden = true;
  });
  await stage('character detail opens as a right column or overlay by setting', async () => {
    const wide = innerWidth >= 1200;
    page = 'book'; selectBookTab('人物'); render();
    $('drawer').hidden = true; cur = null;
    openEntry(personId); await wait();
    const D = $('drawer'), body = document.body;
    if (wide) {
      check(body.classList.contains('detail-column'), 'wide detail defaults to the right column');
      check(getComputedStyle(body).overflow !== 'hidden', 'right column keeps the page scrollable');
      const dr = D.getBoundingClientRect(), list = document.querySelector('#bookbody').getBoundingClientRect();
      const bar = document.querySelector('.book-toolbar').getBoundingClientRect();
      check(dr.top > 60 && dr.top >= bar.bottom - 1 && dr.left >= list.right - 1, 'detail column sits below the toolbar and right of the list');
      scrollTo(0, 160); await wait();
      const drScrolled = D.getBoundingClientRect(), barScrolled = document.querySelector('.book-toolbar').getBoundingClientRect();
      check(drScrolled.top >= barScrolled.bottom - 1 && drScrolled.top <= dr.top + 1, 'detail column stays below the sticky toolbar while scrolling');
      scrollTo(0, 0); await wait();
      check(getComputedStyle(D).boxShadow === 'none', 'detail column has no overlay shadow');
      {
        const handle = document.querySelector('[data-drawer-resize]');
        const before = D.getBoundingClientRect().width;
        handle.setPointerCapture = () => {}; handle.releasePointerCapture = () => {};
        const x = handle.getBoundingClientRect().left + 5;
        handle.dispatchEvent(new PointerEvent('pointerdown', {pointerId:41, button:0, clientX:x, bubbles:true}));
        handle.dispatchEvent(new PointerEvent('pointermove', {pointerId:41, clientX:x - 30, bubbles:true}));
        handle.dispatchEvent(new PointerEvent('pointerup', {pointerId:41, clientX:x - 30, bubbles:true}));
        check(D.getBoundingClientRect().width > before, 'detail column width can be dragged');
        check(document.querySelector('#bookbody').getBoundingClientRect().right <= D.getBoundingClientRect().left + 1, 'list stays clear after resizing the detail column');
      }
    } else {
      check(!body.classList.contains('detail-column'), 'narrow detail overlays');
      check(D.getBoundingClientRect().top === 0, 'narrow detail covers the full height');
      check(getComputedStyle(body).overflow === 'hidden', 'overlay detail locks the page behind');
    }
    click('#settings-btn'); await wait();
    const select = document.querySelector('[data-settings-detail]');
    check(select, 'settings offer the detail mode');
    if (wide) {
      select.value = 'overlay'; select.dispatchEvent(new Event('change', {bubbles:true})); await wait();
      check(!document.body.classList.contains('detail-column'), 'overlay mode removes the right column');
      check($('drawer').getBoundingClientRect().top === 0, 'overlay detail covers the full height');
      check(getComputedStyle(body).overflow === 'hidden', 'overlay detail locks the page behind');
      check(getComputedStyle(document.querySelector('main')).pointerEvents === 'none', 'overlay detail keeps the background out of pointer reach');
      const back = document.querySelector('[data-settings-detail]');
      back.value = 'column'; back.dispatchEvent(new Event('change', {bubbles:true})); await wait();
      check(document.body.classList.contains('detail-column'), 'column mode returns the right column');
      check(getComputedStyle(document.querySelector('main')).pointerEvents !== 'none', 'column mode unlocks the page');
    } else {
      check(!document.body.classList.contains('detail-column'), 'narrow detail stays overlay even when column is selected');
    }
    click('[data-vclose]');
    $('drawer').hidden = true; cur = null;
  });
  await stage('detail adds an inherent tag without the editor', async () => {
    const temp = await ouip.saveEntry({ kind: '人物', name: '固有タグ追加の確認' });
    await refresh(); page = 'book'; selectBookTab('人物'); render();
    openEntry(temp.id); await wait();
    const open = document.querySelector('[data-detail-tag-open]');
    check(open && open.textContent.includes('固有タグを追加'), 'detail offers adding an inherent tag');
    click('[data-detail-tag-open]');
    const form = document.querySelector('[data-detail-tag-form]');
    check(form && !form.hidden, 'inherent tag form opens in the detail');
    form.querySelector('[data-detail-tag-key]').value = '猫派';
    form.querySelector('[data-detail-tag-value]').value = 'はい';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(); await wait();
    const loaded = await ouip.load();
    check(loaded.entries.find((e) => e.id === temp.id)?.tags.猫派?.[0] === 'はい', 'inherent tag saves through IPC');
    check(document.querySelector('#drawer [data-detail-group="tags"]')?.textContent.includes('猫派'), 'saved inherent tag shows in the detail');
    $('drawer').hidden = true; cur = null;
    await ouip.deleteEntry(temp.id); await refresh();
  });
  await stage('legacy status migration notice / preview / apply', async () => {
    $('drawer').hidden = true; cur = null;
    const legacy = await ouip.saveEntry({ kind: '人物', name: '旧形式の人', stats: { version: 1, card: 'bars', detail: 'bars', items: [{ name: '気配', mode: 'rough', levels: ['低', '高'], value: 1 }, { name: 'ＭＰ', mode: 'number', min: 0, max: 10, unit: '', value: 4 }] } });
    await ouip.saveEntry({ kind: '人物', name: '旧形式の人2', stats: { version: 1, card: 'bars', detail: 'bars', items: [{ name: 'MP', mode: 'number', min: 0, max: 10, unit: '', value: 7 }] } });
    await refresh(); page = 'book'; selectBookTab('人物'); render();
    check(document.querySelector('.status-migrate-banner') && document.querySelector('.status-migrate-banner').textContent.includes('2人'), 'legacy statuses show the migration notice');
    openEntry(legacy.id); click('[data-edit]');
    check(document.querySelector('.legacy-stats [data-stat-editor="0"]'), 'legacy statuses stay editable before migration');
    $('drawer').hidden = true; cur = null;
    const before = await ouip.changes();
    click('.status-migrate-banner [data-mg-open]');
    const rows = [...document.querySelectorAll('#status-migrate [data-mg-item]')];
    check(rows.length === 2 && rows.some(r => r.querySelector('[data-mg-name]').value === 'ＭＰ'), 'full-width and half-width names are merged in the preview');
    $('status-migrate').requestSubmit(); for (let i = 0; i < 20 && !$('veil').hidden; i++) await wait();
    const after = await ouip.load();
    const moved = after.entries.filter(e => e.name.startsWith('旧形式の人'));
    const set = after.world.statusConcepts.find(c => c.name === '移行したステータス');
    check(set && moved.every(e => !('stats' in e) && e.statusSets?.[0]?.set === set.id), 'migration writes assignments and removes the legacy form');
    const mp = set.items.find(it => it.name === 'ＭＰ');
    check(moved.find(e => e.name === '旧形式の人2').statusSets[0].values[mp.id] === 7 && moved.find(e => e.name === '旧形式の人2').statusSets[0].hidden.length === 1, 'values move as they were and missing items are hidden');
    const log = await ouip.log();
    check(!before.length || JSON.stringify(log).includes('ステータス移行の前'), 'unsaved state is saved to history before migrating');
    render();
    check(!document.querySelector('.status-migrate-banner'), 'notice disappears after migration');
  });
  await stage('status item card position (definition default and per character) / sort by status', async () => {
    $('drawer').hidden = true; cur = null; page = 'book'; selectBookTab('人物'); render();
    const def = S.world.statusConcepts.find(c => c.name === '試験RPG'), [hp, , skill] = def.items;
    const item = id => `#f-status-assign [data-sa-item="${id}"]`;
    // 隠していた固有スキルを戻し、定義の既定を「名前の下」にする
    openEntry(personId); click('[data-edit]');
    document.querySelector(item(skill.id) + ' [data-sa-hide-item]').checked = false;
    $('ef').requestSubmit(); await wait();
    await ouip.updateWorld({ statusConcept: { ...def, items: def.items.map(it => it.id === skill.id ? { ...it, place: 'below' } : it) } });
    await refresh(); click('[data-kind="人物"]');
    const cardOf = () => document.querySelector(`[data-drag="${personId}"]`);
    check(cardOf().querySelector('.card-status-below') && cardOf().querySelector('.card-status-below').textContent.includes('霧読み') && !cardOf().querySelector('.cs-card')?.textContent.includes('霧読み'), 'definition default places the text item under the name, not in the status block');
    openEntry(personId); click('[data-edit]');
    set(item(skill.id) + ' [data-sa-place]', 'above');
    $('ef').requestSubmit(); await wait();
    click('[data-kind="人物"]');
    check(cardOf().querySelector('.card-status-above .card-status-epithet')?.textContent === '霧読み' && !cardOf().querySelector('.card-status-below'), 'character can override the card position');
    openEntry(personId);
    check($('drawer').querySelector('.cs-detail').textContent.includes('霧読み'), 'detail still lists the item');
    $('drawer').hidden = true; cur = null;
    // ステータスで並べる: 値のあるキャラが先、手動の並び替えは止める
    const other = S.entries.find(e => e.kind === '人物' && e.id !== personId && !(e.statusSets || []).length);
    if (other) { await ouip.saveEntry({ id: other.id, kind: '人物', name: other.name, statusSets: [{ set: def.id, values: { [hp.id]: 80 }, hidden: [] }] }); await refresh(); }
    click('[data-kind="人物"]');
    check(!$('sort-by').hidden && $('sort-by').querySelector(`option[value="${def.id}:${hp.id}:desc"]`), 'sort options list number and grade items');
    set('#sort-by', `${def.id}:${hp.id}:desc`);
    const order = [...document.querySelectorAll('#bookbody [data-drag]')].map(el => el.dataset.drag);
    check((!other || order[0] === other.id) && order.indexOf(personId) === (other ? 1 : 0) && $('reorder-btn').disabled, 'sorting puts higher values first and pauses manual reordering');
    set('#sort-by', '');
    check(!$('reorder-btn').disabled, 'manual order returns');
  });
  await stage('statuses tab shows a compact preview per definition', async () => {
    $('drawer').hidden = true; cur = null; page = 'book'; selectBookTab('statuses'); render();
    const rows = [...document.querySelectorAll('.status-row')];
    const row = rows[0];
    check(row && row.querySelector('.status-row-preview .ss-preview-card') && row.querySelector('.status-row-preview .ss-preview-detail') && $('sort-by').hidden, 'definition rows show card and detail previews inline, without character sort');
    if (innerWidth >= 1040) {
      const text = row.querySelector('.status-row-text').getBoundingClientRect(), prev = row.querySelector('.status-row-preview').getBoundingClientRect();
      check(prev.left >= text.right - 1 && prev.top < text.bottom, 'preview sits beside the description, not below: ' + Math.round(text.width) + '/' + Math.round(prev.width));
    }
  });
  await stage('status assignees toggle never moves its own trigger or the preview', async () => {
    // 開閉で増える内容は操作子の行の下にだけ出す。人数によらず操作子と見本の位置を変えない（2026-11-01）。
    $('drawer').hidden = true; cur = null; page = 'book'; selectBookTab('statuses'); render();
    const targets = [...document.querySelectorAll('.status-row')];
    check(targets.some((row) => row.querySelector('.status-assignees summary')), 'some definitions have assignees to toggle');
    for (const row of targets) {
      const sum = row.querySelector('.status-assignees summary');
      if (!sum) continue;
      const prev = row.querySelector('.status-row-preview');
      const r0 = sum.getBoundingClientRect(), p0 = prev.getBoundingClientRect();
      sum.click(); await wait();
      const r1 = sum.getBoundingClientRect(), p1 = prev.getBoundingClientRect();
      check(Math.abs(r0.left - r1.left) < 1 && Math.abs(r0.top - r1.top) < 1, 'opening assignees keeps the trigger in place: ' + sum.textContent.trim());
      check(Math.abs(p0.left - p1.left) < 1 && Math.abs(p0.top - p1.top) < 1, 'opening assignees keeps the preview in place: ' + sum.textContent.trim());
      sum.click(); await wait();
      const r2 = sum.getBoundingClientRect();
      check(Math.abs(r0.left - r2.left) < 1 && Math.abs(r0.top - r2.top) < 1, 'closing assignees restores the trigger: ' + sum.textContent.trim());
    }
  });
  await stage('free-placement diagram: place / balloon resize and tail / connect / template / undo-redo / copy-paste / delete', async () => {
    let thrown = 0; const count = () => { thrown++; };
    window.addEventListener('error', count); window.addEventListener('unhandledrejection', count);
    try {
      $('drawer').hidden = true; cur = null; page = 'book'; selectBookTab('graphs'); render();
      click('[data-new-diagram="graphs"]'); $('free-diagram-name').value = '想いの図'; $('free-diagram-form').requestSubmit(); for (let i = 0; i < 20 && !$('veil').hidden; i++) await wait();
      const gid = $('diagram-select').value, saved = async () => (await ouip.load()).world.graphs.find(g => g.id === gid);
      check((await saved()).format === 'canvas' && document.querySelector('svg[data-dg-canvas]'), 'new diagram uses the free-placement editor');
      const people = S.entries.filter(e => e.kind === '人物');
      click(`[data-dg-add-ref="${people[0].id}"]`); await wait();
      click(`[data-dg-add-ref="${people[1].id}"]`); await wait();
      click('[data-dg-add-shape="balloon"]'); await wait();
      let g = await saved();
      check(g.items.length === 3 && g.items.filter(it => it.kind === 'entry').every(it => people.some(p => p.id === it.ref)), 'palette places items from the setting materials and a balloon');
      check(document.querySelector('svg[data-dg-canvas]').textContent.includes(people[0].name), 'entry nodes show the linked name');
      const [a, b, balloon] = g.items, svg = () => document.querySelector('svg[data-dg-canvas]');
      // 置いた直後は重なっているので、2人目を右へ動かしてからつなぐ
      diagramEditor.select([b.id]); await wait();
      const center = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
      const dragEl = async (el, dx, dy, target) => {
        const [x, y] = center(el), opt = (cx, cy) => ({ bubbles: true, cancelable: true, composed: true, pointerId: 7, button: 0, buttons: 1, clientX: cx, clientY: cy, isPrimary: true });
        el.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
        const [tx, ty] = target ? center(target()) : [x + dx, y + dy];
        document.dispatchEvent(new PointerEvent('pointermove', opt((x + tx) / 2, (y + ty) / 2)));
        document.dispatchEvent(new PointerEvent('pointermove', opt(tx, ty)));
        document.dispatchEvent(new PointerEvent('pointerup', { ...opt(tx, ty), buttons: 0 }));
        await wait();
      };
      await dragEl(svg().querySelector(`[data-dg-item="${b.id}"] rect`), 260, 0);
      g = await saved();
      check(g.items.find(it => it.id === b.id).x > b.x + 50, 'dragging an item moves it');
      diagramEditor.select([balloon.id]); await wait();
      await dragEl(svg().querySelector(`[data-dg-resize="${balloon.id}"]`), 60, 30);
      g = await saved(); const b2 = g.items.find(it => it.id === balloon.id);
      check(b2.w > balloon.w && b2.h > balloon.h, 'resize handle changes the balloon size');
      diagramEditor.select([balloon.id]); await wait();
      await dragEl(svg().querySelector(`[data-dg-tail="${balloon.id}"]`), -50, 40);
      g = await saved();
      check(JSON.stringify(g.items.find(it => it.id === balloon.id).tail) !== JSON.stringify(b2.tail), 'tail handle moves the balloon tail');
      diagramEditor.select([a.id]); await wait();
      await dragEl(svg().querySelector(`[data-dg-connect="${a.id}"]`), 0, 0, () => svg().querySelector(`[data-dg-item="${b.id}"] rect`));
      g = await saved();
      check(g.links.length === 1 && g.links[0].a === a.id && g.links[0].b === b.id && g.links[0].template, 'dragging from the connect handle draws an arrow with a template');
      const link = g.links[0];
      diagramEditor.select([link.id]); await wait();
      set('[data-dg-inspector] [data-dg-field="template"]', 'lt-love'); await wait();
      set('[data-dg-inspector] [data-dg-field="text"]', '気になる'); await wait();
      g = await saved();
      check(g.links[0].template === 'lt-love' && g.links[0].text === '気になる', 'inspector sets the template and the label');
      click('[data-dg-undo]'); await wait();
      check((await saved()).links[0].text === '好意・片思い', 'undo reverts the last change (back to the template text)');
      click('[data-dg-redo]'); await wait();
      check((await saved()).links[0].text === '気になる', 'redo applies it again');
      diagramEditor.select([a.id, b.id]); svg().focus();
      const key = (k, extra = {}) => svg().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));
      key('c', { ctrlKey: true }); key('v', { ctrlKey: true }); await wait();
      g = await saved();
      check(g.items.length === 5 && g.links.length === 2, 'copy and paste duplicate the selected items with their arrow');
      key('Delete'); await wait();
      g = await saved();
      check(g.items.length === 3 && g.links.length === 1, 'delete removes the selection and its arrows');
      key('z', { ctrlKey: true }); await wait();
      check((await saved()).items.length === 5, 'keyboard undo restores deleted items');
      diagramEditor.select([a.id]); await wait();
      const field = document.querySelector('[data-dg-inspector] [data-dg-field="text"]');
      field.focus(); field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); await wait();
      check((await saved()).items.length === 5, 'keys typed in the side panel do not delete diagram items');
      check(thrown === 0, 'no uncaught errors in the diagram editor');
    } finally { window.removeEventListener('error', count); window.removeEventListener('unhandledrejection', count); }
  });
  await stage('free-placement diagram survives a background refresh mid-drag and mid-typing', async () => {
    let thrown = 0; const count = () => { thrown++; };
    window.addEventListener('error', count); window.addEventListener('unhandledrejection', count);
    try {
      $('drawer').hidden = true; cur = null; page = 'book'; selectBookTab('graphs'); render();
      const g0 = S.world.graphs.find(g => g.name === '想いの図'); if (!g0) throw Error('missing diagram');
      const sel = $('diagram-select'); sel.value = g0.id; sel.dispatchEvent(new Event('change', { bubbles: true }));
      const saved = async () => (await ouip.load()).world.graphs.find(g => g.id === g0.id);
      const svg = () => document.querySelector('svg[data-dg-canvas]');
      const item = g0.items.find(it => it.kind === 'entry');
      diagramEditor.select([item.id]);
      const el = svg().querySelector(`[data-dg-item="${item.id}"] rect`), r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const opt = (cx, cy) => ({ bubbles: true, cancelable: true, composed: true, pointerId: 9, button: 0, buttons: 1, clientX: cx, clientY: cy, isPrimary: true });
      const before = diagramEditor.state().can;
      el.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
      document.dispatchEvent(new PointerEvent('pointermove', opt(x + 20, y)));
      await refresh(); // 他の操作で画面全体が描き直されても
      document.dispatchEvent(new PointerEvent('pointermove', opt(x + 60, y + 10)));
      document.dispatchEvent(new PointerEvent('pointerup', { ...opt(x + 60, y + 10), buttons: 0 }));
      await wait();
      const moved = (await saved()).items.find(it => it.id === item.id);
      check(moved.x > item.x + 20, 'drag keeps following after a background refresh');
      check(diagramEditor.state().can.undo && thrown === 0, 'one undo step recorded and no uncaught errors mid-drag');
      // 入力中に保存と描き直しが起きても、打った文字を失わない
      diagramEditor.select([item.id]); await wait();
      const field = () => document.querySelector('[data-dg-inspector] [data-dg-field="text"]');
      field().focus(); field().value = '図での'; field().dispatchEvent(new Event('input', { bubbles: true }));
      await refresh();
      const f2 = field(); f2.value = (f2.value || '') + '呼び名'; f2.dispatchEvent(new Event('input', { bubbles: true })); f2.dispatchEvent(new Event('change', { bubbles: true }));
      await wait();
      check((await saved()).items.find(it => it.id === item.id).text.endsWith('呼び名') && thrown === 0, 'typing in the side panel survives a refresh and is saved');
    } finally { window.removeEventListener('error', count); window.removeEventListener('unhandledrejection', count); }
  });
  await stage('diagram palette filters / template label and drop / display style / organization frame / map range select', async () => {
    let thrown = 0; const count = () => { thrown++; };
    window.addEventListener('error', count); window.addEventListener('unhandledrejection', count);
    try {
      $('drawer').hidden = true; cur = null; page = 'book'; selectBookTab('graphs'); render();
      const g0 = S.world.graphs.find(g => g.name === '想いの図'); if (!g0) throw Error('missing diagram');
      const sel = $('diagram-select'); sel.value = g0.id; sel.dispatchEvent(new Event('change', { bubbles: true }));
      const saved = async () => (await ouip.load()).world.graphs.find(g => g.id === g0.id);
      const svg = () => document.querySelector('svg[data-dg-canvas]');
      // 左は設定資料だけ。種類で絞り込み、図にないものだけ
      check(!document.querySelector('[data-dg-palette] [data-dg-add-shape]') && document.querySelector('[data-dg-inspector] [data-dg-add-shape]'), 'shapes are added from the right panel');
      { const shapes = [...document.querySelectorAll('[data-dg-inspector] [data-dg-add-shape]')]; check(shapes.length === 4 && shapes.every(b => b.querySelector('svg') && b.querySelector('.sr')), 'shapes are shown by their forms, not text labels'); }
      click('[data-dg-palette] [data-dg-kind="組織"]');
      check([...document.querySelectorAll('[data-dg-palette] [data-dg-add-ref]')].every(b => b.dataset.dgAddRef.startsWith('org-')), 'kind filter narrows the palette');
      const missing = document.querySelector('[data-dg-missing]'); missing.checked = true; missing.dispatchEvent(new Event('change', { bubbles: true }));
      click('[data-dg-palette] [data-dg-kind=""]');
      const placedRefs = new Set((await saved()).items.filter(it => it.kind === 'entry').map(it => it.ref));
      check([...document.querySelectorAll('[data-dg-palette] [data-dg-add-ref]')].every(b => !placedRefs.has(b.dataset.dgAddRef)), '"only not in the diagram" hides placed items');
      const m2 = document.querySelector('[data-dg-missing]'); m2.checked = false; m2.dispatchEvent(new Event('change', { bubbles: true }));
      // テンプレートの文字: 当てると入る。ドラッグで矢印へ当てる
      let g = await saved(); const link = g.links[0];
      diagramEditor.select([link.id]); await wait();
      set('[data-dg-inspector] [data-dg-field="text"]', ''); await wait();
      set('[data-dg-inspector] [data-dg-field="template"]', 'lt-hostile'); await wait();
      check((await saved()).links.find(l => l.id === link.id).text === '敵対', 'choosing a template fills the label with the template text');
      diagramEditor.select([]); await wait();
      { const chips = [...document.querySelectorAll('.dg-tpl-chip')]; check(chips.length >= 5 && chips.every(c => c.querySelector('svg') && c.hasAttribute('draggable')), 'templates are shown as draggable arrow samples'); }
      const activeBefore = document.querySelector('.dg-tpl-chip.is-active')?.dataset.dgTplSelect;
      click('[data-dg-tpl-next]'); await wait();
      check(document.querySelector('.dg-tpl-chip.is-active')?.dataset.dgTplSelect !== activeBefore && /\d+ \/ \d+/.test(document.querySelector('.dg-tpl-count')?.textContent || ''), 'template arrows can be navigated');
      const grip = document.querySelector('[data-dg-tpl-drag="lt-trust"]'), target = svg().querySelector(`[data-dg-link="${link.id}"] .dg-hit`);
      const dt = new DataTransfer();
      grip.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); await wait();
      const dropped = (await saved()).links.find(l => l.id === link.id);
      check(dropped.template === 'lt-trust' && dropped.text === '信頼', 'dropping a template on an arrow applies it and its label');
      // 見せ方と組織の枠
      const person = g.items.find(it => it.kind === 'entry' && !it.ref.startsWith('org-'));
      diagramEditor.select([person.id]); await wait();
      set('[data-dg-inspector] [data-dg-look]', 'icon'); await wait();
      check((await saved()).items.find(it => it.id === person.id).look === 'icon', 'display style switches to icon and name');
      const org = S.world.organizations[0];
      if (org) {
        click(`[data-dg-add-ref="${org.id}"]`); await wait();
        const frame = (await saved()).items.find(it => it.ref === org.id);
        diagramEditor.select([frame.id]); await wait();
        set('[data-dg-inspector] [data-dg-look]', 'frame'); await wait();
        click('[data-dg-arrange]'); await wait();
        g = await saved();
        const f = g.items.find(it => it.id === frame.id), members = S.entries.filter(e => e.kind === '人物' && (e.organizationIds || []).includes(org.id));
        const inside = g.items.filter(it => it.kind === 'entry' && it.id !== f.id && it.x >= f.x && it.y >= f.y && it.x + it.w <= f.x + f.w && it.y + it.h <= f.y + f.h);
        check(f.look === 'frame' && members.length > 0 && members.every(m => inside.some(it => it.ref === m.id)), 'organization frame arranges its members inside');
      }
      check(thrown === 0, 'no uncaught errors in diagram options');
      // 地図: 範囲選択でまとめて動かす（図を動かすのは中ボタンかSpace）
      selectBookTab('maps'); render();
      const map = activeDiagram('maps'), msvg = document.querySelector('.vis svg[data-camera^="maps:"]');
      const pins = [...msvg.querySelectorAll('[data-node][data-which="geo"]')];
      if (pins.length >= 2 && msvg) {
        const box = msvg.getBoundingClientRect(), opt = (x, y, b = 1) => ({ bubbles: true, cancelable: true, pointerId: 11, button: 0, buttons: b, clientX: x, clientY: y, isPrimary: true });
        const bg = msvg.querySelector('rect');
        bg.dispatchEvent(new PointerEvent('pointerdown', opt(box.left + 2, box.top + 2)));
        document.dispatchEvent(new PointerEvent('pointermove', opt(box.right - 2, box.bottom - 2)));
        document.dispatchEvent(new PointerEvent('pointerup', opt(box.right - 2, box.bottom - 2, 0)));
        check(mapSelection.size === pins.length && pins.every(p => p.classList.contains('is-selected')), 'map: dragging on empty space selects pins in the range');
        const before = JSON.stringify(map.positions), first = pins[0], r = first.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        first.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
        document.dispatchEvent(new PointerEvent('pointermove', opt(x + 30, y + 20)));
        document.dispatchEvent(new PointerEvent('pointerup', opt(x + 30, y + 20, 0))); await wait(); await writes.idle();
        const after = (await ouip.load()).world.maps.find(m => m.id === map.id).positions, prev = JSON.parse(before);
        const movedAll = Object.keys(prev).filter(id => !pinLocked(map, 'geo', id)).every(id => after[id][0] !== prev[id][0] || after[id][1] !== prev[id][1]);
        check(movedAll, 'map: dragging a selected pin moves all selected pins');
        check(document.querySelector('.canvas-guide') && document.querySelector('.canvas-guide').textContent.includes('範囲で選ぶ'), 'map shows the shared operation guide');
      }
      check(thrown === 0, 'no uncaught errors on the map');
    } finally { window.removeEventListener('error', count); window.removeEventListener('unhandledrejection', count); mapSelection.clear(); }
  });
  await stage('edit basic puts reading right after the name', async () => {
    openEntry(personId); click('[data-edit]');
    {
      const basic = document.querySelector('[data-edit-page="basic"]');
      const imgH = [...basic.querySelectorAll('h4.form-heading')].find(h => h.textContent === '画像');
      const name = basic.querySelector('#f-name'), reading = basic.querySelector('#f-reading');
      check(name && reading && (name.compareDocumentPosition(reading) & Node.DOCUMENT_POSITION_FOLLOWING), 'reading field comes right after the name');
      check(imgH && reading && (reading.compareDocumentPosition(imgH) & Node.DOCUMENT_POSITION_FOLLOWING), 'images come after the reading field');
    }
    $('drawer').hidden = true; cur = null;
    const word = S.entries.find(e => e.kind === '用語');
    if (!word) throw Error('missing 用語 entry for image order check');
    openEntry(word.id); click('[data-edit]');
    {
      const basic = document.querySelector('[data-edit-page="basic"]');
      const imgH = [...basic.querySelectorAll('h4.form-heading')].find(h => h.textContent === '画像');
      const desc = basic.querySelector('#f-desc');
      check(imgH && desc && (imgH.compareDocumentPosition(desc) & Node.DOCUMENT_POSITION_FOLLOWING), 'term image comes right after the name in basic edit');
    }
    $('drawer').hidden = true; cur = null;
  });
  await stage('tag / prose / field up-down order persists', async () => {
    openEntry(personId);
    check([...document.querySelectorAll('[data-entry-page-tab]')].every(t => !t.draggable), 'viewer page tabs are switches, not drag handles');
    click('[data-edit]');
    {
      const tabs = [...document.querySelectorAll('[data-edit-page-tab]')];
      if (tabs.length && tabs[0].getClientRects().length) {
        const hint = document.querySelector('.edit-pages-hint');
        check(tabs.every(t => t.draggable), 'edit page tabs can be drag-reordered');
        check(hint && hint.getClientRects().length && /ドラッグ/.test(hint.textContent), 'edit page tabs explain drag reordering');
      }
    }
    // 縦一列の見出しは↑↓、段組みのタグ・設定項目はつまみのドラッグ（番号が今の並び順）。
    // 人物のタグは共通と固有の2層なので、固有タグの層（#f-free）の中で確かめる。
    for (const [container, row, field] of [['#f-free','[data-trow]','[data-tk]'],['#f-sections','[data-section]','[data-section-title]'],['#f-fields','[data-frow]','[data-fk]']]) {
      const add = row === '[data-trow]' ? '[data-addtag]' : container === '#f-sections' ? '[data-addsection]' : '[data-addfield]';
      while (document.querySelectorAll(container + ' ' + row).length < 3) {
        click(add); const list = [...document.querySelectorAll(container + ' ' + row)]; list.at(-1).querySelector(field).value = '順序試験' + list.length;
      }
      await new Promise(r => setTimeout(r,0));
      const first = document.querySelector(container + ' ' + row); const name = first.querySelector(field).value;
      const rowsOf = () => [...document.querySelectorAll(container + ' ' + row)];
      if (row === '[data-section]') {
        first.querySelector('[data-editor-order="down"]').click();
        check(rowsOf()[1].querySelector(field).value === name, container + ' down action');
        first.querySelector('[data-editor-order="up"]').click();
        check(document.querySelector(container + ' ' + row).querySelector(field).value === name, container + ' up action');
        first.querySelector('[data-editor-order="down"]').click();
      } else {
        check(!first.querySelector('[data-editor-order="up"]') && first.querySelector('.editor-order-no'), container + ' has a number and a grip, no up/down');
        check(rowsOf().map(r => r.querySelector('.editor-order-no').textContent).join(',') === rowsOf().map((_, i) => String(i + 1)).join(','), container + ' numbers show the order');
        const dt = new DataTransfer();
        const handle = first.querySelector('[data-editor-order="handle"]');
        handle.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
        const last = rowsOf().at(-1), r = last.getBoundingClientRect(), y = r.height ? r.top + r.height - 2 : 1e6;
        last.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientY: y }));
        last.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientY: y }));
        await new Promise(r => setTimeout(r,0));
        check(rowsOf().at(-1).querySelector(field).value === name, container + ' drag moves the row to the end');
        check(rowsOf().map(r2 => r2.querySelector('.editor-order-no').textContent).join(',') === rowsOf().map((_, i) => String(i + 1)).join(','), container + ' numbers follow the new order');
      }
    }
    const orders = () => [ [...document.querySelectorAll('[data-tk]')].map(e => e.value), [...document.querySelectorAll('[data-section-title]')].map(e => e.value), [...document.querySelectorAll('[data-fk]')].map(e => e.value) ];
    const expected = orders(); $('ef').requestSubmit(); await wait();
    const saved = (await ouip.load()).entries.find(e => e.id === personId);
    check(JSON.stringify([Object.keys(saved.tags),saved.sections.map(s => s.title),saved.fields.map(f => f.key)]) === JSON.stringify(expected), 'tag/prose/field DOM order saved');
    click('[data-edit]'); check(JSON.stringify(orders()) === JSON.stringify(expected), 'tag/prose/field order reopens');
  });
  await stage('timeline side-top / whole year reorder save and reopen', async () => {
    $('drawer').hidden = true; cur = null; click('[data-kind="出来事"]');
    for (const year of [101,202]) {
      click('#addentry'); $('f-name').value = '年単位試験' + year; $('f-year').value = String(year); $('f-ylabel').value = '年号見出し' + year; $('ef').requestSubmit(); await wait(); click('[data-close]');
    }
    for (const position of ['top','side','top']) {
      set('[data-timeline-position]',position); await timelineController.waitForSave();
      check((await ouip.load()).world.timeline.yearPosition === position && document.querySelector('.timeline-layout').classList.contains('timeline-' + position), 'year display position saved/rendered: ' + position);
      if (position === 'side') {
        const head = document.querySelector('[data-timeline-year="year:101"] .year-head');
        const label = head.querySelector('.year-label'), number = head.querySelector('.year-number');
        check(label?.textContent === '年号見出し101' && number?.textContent.includes('101年') && Boolean(label.compareDocumentPosition(number) & Node.DOCUMENT_POSITION_FOLLOWING), 'side timeline DOM orders year-label before year-number');
      }
    }
    const storedCalendar = (await ouip.load()).world.calendar;
    $('erasf').closest('details').open = true;
    $('cal').value = '未確定の年表暦'; $('cal').dispatchEvent(new Event('input', {bubbles:true}));
    set('[data-timeline-position]', 'side'); await timelineController.waitForSave();
    check($('cal').value === '未確定の年表暦' && $('erasf').dataset.dirty === '1' && $('erasf').closest('details').open, 'timeline refresh preserves calendar draft and open state');
    check((await ouip.load()).world.calendar === storedCalendar, 'timeline controls do not save calendar draft');
    delete $('erasf').dataset.dirty; renderBook();
    set('[data-timeline-position]', 'top'); await timelineController.waitForSave();
    const order = () => [...document.querySelectorAll('.tl [data-timeline-year]')].map(e => e.dataset.timelineYear);
    const initial = order(); const first = document.querySelector('[data-timeline-down]'); first.click(); await timelineController.waitForSave();
    check(document.querySelector('[data-timeline-down]').textContent === '↓' && document.querySelector('.timeline-flow') && document.querySelector('[data-timeline-year]').draggable && !document.querySelector('[data-timeline-handle]'), 'timeline direct drag/quiet arrows/flow');
    const expected = order(); check(expected[0] === initial[1] && expected[1] === initial[0], 'whole year down action');
    const up = [...document.querySelectorAll('[data-timeline-up]')].find(b => b.dataset.timelineUp === initial[0]); up.click(); await timelineController.waitForSave();
    check(JSON.stringify(order()) === JSON.stringify(initial), 'whole year up action');
    set('[data-timeline-sort]', 'desc'); await timelineController.waitForSave();
    check(order()[0] === 'year:202' && (await ouip.load()).world.timeline.sortMode === 'desc', 'timeline descending persists');
    set('[data-timeline-sort]', 'asc'); await timelineController.waitForSave();
    const groups = [...document.querySelectorAll('.tl [data-timeline-year]')], transfer = new DataTransfer();
    const firstGroup = groups[0], targetGroup = groups[1], dropRect = targetGroup.getBoundingClientRect();
    firstGroup.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:91}));
    firstGroup.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:transfer}));
    targetGroup.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer,clientY:dropRect.bottom-1}));
    await timelineController.waitForSave();
    check(JSON.stringify(order()) === JSON.stringify(expected) && transfer.getData('text/x-ouip-timeline-year') === initial[0], 'direct year group DND keeps isolated payload and persists');
    set('[data-timeline-sort]', 'asc'); await timelineController.waitForSave();
    document.querySelector('[data-timeline-down]').click(); click('#save-btn'); await timelineController.waitForSave(); await wait();
    check(JSON.stringify((await ouip.load()).world.timeline.order) === JSON.stringify(expected), 'year order saved including immediate history save');
    click('[data-kind="人物"]'); click('[data-kind="出来事"]'); await refresh();
    check(JSON.stringify(order()) === JSON.stringify(expected) && document.querySelector('[data-timeline-position]').value === 'top', 'year layout/order reopens');
  });
  await stage('card reorder (drag) persists in the kind order', async () => {
    click('[data-kind="人物"]'); $('drawer').hidden = true; cur = null;
    const made = [];
    for (const name of ['並替一', '並替二', '並替三']) made.push((await ouip.saveEntry({ kind: '人物', name })).id);
    await refresh();
    const cards = () => [...document.querySelectorAll('#bookbody .entries .en')];
    const order = () => cards().map(el => el.dataset.drag);
    const mine = list => list.filter(id => made.includes(id));
    check($('reorder-btn').hidden === false, 'reorder button shows on a plain kind list');
    click('#reorder-btn'); await wait();
    check($('reorder-btn').getAttribute('aria-pressed') === 'true' && document.querySelector('#bookbody .entries.reordering'), 'reorder mode enters');
    {
      const grid = document.querySelector('#bookbody .entries.reordering'), card = grid.querySelector('.en');
      check(getComputedStyle(grid).outlineStyle === 'dashed' && getComputedStyle(card).borderStyle === 'dashed' && getComputedStyle($('reorder-btn')).backgroundColor !== 'rgba(0, 0, 0, 0)', 'reorder mode is visible on the list, cards and button');
    }
    check(cards().every(el => el.querySelectorAll('button').length === 1), 'cards carry no extra per-card controls; drag is the only reorder');
    check(/ドラッグ/.test(document.querySelector('#bookbody .reorder-note')?.textContent || ''), 'reorder mode explains dragging on the list');
    {
      const note = document.querySelector('#bookbody .reorder-note'), grid = document.querySelector('#bookbody .entries');
      check(note && grid && note.getBoundingClientRect().bottom <= grid.getBoundingClientRect().top - 10, 'reorder note stays clear of the list frame');
    }
    cards().at(-1).querySelector('.open-btn').click(); await wait();
    check($('drawer').hidden, 'opening a card is suppressed while reordering');
    // ドラッグで先頭カードを3枚目の後ろへ運ぶ。
    const list = cards(), transfer = new DataTransfer(), moving = list[0], target = list[2];
    const rect = target.getBoundingClientRect(), cx = rect.right - 2, cy = rect.top + rect.height / 2;
    moving.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: cx, clientY: cy }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: cx, clientY: cy }));
    await wait();
    check(transfer.getData('text/x-ouip-reorder') === moving.dataset.drag, 'reorder drag carries its own payload');
    check(order().indexOf(moving.dataset.drag) === order().indexOf(target.dataset.drag) + 1, 'drop places the card after the target');
    check(JSON.stringify(mine((await ouip.load()).world.order)) === JSON.stringify(mine(order())), 'kind order is saved to the world order');
    // モードを終えると操作が戻り、タブを往復しても並びは残る。
    const settled = order();
    click('#reorder-btn');
    check($('reorder-btn').getAttribute('aria-pressed') === 'false' && !document.querySelector('.entries.reordering') && !document.querySelector('.reorder-note'), 'reorder mode ends');
    click('[data-kind="用語"]'); click('[data-kind="人物"]');
    check(JSON.stringify(mine(order())) === JSON.stringify(mine(settled)), 'order survives tab switch');
    // 検索中は並び替えを止める（順の意味がぶれないように）。
    set('#q', '並替'); check($('reorder-btn').disabled, 'reorder is disabled while a search narrows the list');
    set('#q', '');
  });
  await stage('card views: three frames save, reopen, and reset', async () => {
    click('[data-kind="人物"]'); $('drawer').hidden = true; cur = null;
    openEntry(personId); click('[data-edit]');
    check(document.querySelector('[data-crop-summary]') && document.querySelectorAll('[data-crop-summary] .crop-summary-item').length === 3, 'crop summary shows three frames');
    check([...document.querySelectorAll('[data-crop-summary] [data-edit-crops]')].some(b => b.dataset.editCrops === '' && b.textContent.trim() === '表示を調整'), 'crop summary says 表示を調整');
    check(!document.querySelector('[data-image-crop]') && !document.querySelector('[data-image-adjust]'), 'old crop and adjust controls are gone');
    click('[data-edit-crops]'); await wait();
    check(document.querySelectorAll('[data-crop-tab]').length === 3 && document.querySelector('[data-crop-tab="large"]').getAttribute('aria-pressed') === 'true', 'large frame is the default');
    check($('viewer').querySelector('#crop-title')?.textContent === '表示を調整', 'crop editor title says 表示を調整');
    {
      const win = $('viewer').querySelector('[data-crop-window]');
      const handle = win.querySelector('[data-crop-handle="se"]');
      const beforeW = parseFloat(win.style.width);
      handle.setPointerCapture = () => {};
      const r = win.getBoundingClientRect();
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.right, clientY: r.bottom, pointerId: 8, bubbles: true }));
      handle.dispatchEvent(new PointerEvent('pointermove', { clientX: r.right - 30, clientY: r.bottom - 30, pointerId: 8, bubbles: true }));
      handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, bubbles: true }));
      check(parseFloat(win.style.width) < beforeW, 'dragging a corner shrinks the frame');
    }
    const zoom = $('viewer').querySelector('[data-crop-zoom]');
    zoom.value = '200'; zoom.dispatchEvent(new Event('input', { bubbles: true }));
    {
      // 見本は枠からはみ出した絵を切って、枠と同じ範囲だけを見せる。
      // 位置・切り抜きが style.css 頼みだと、古いCSSで「画像全体」に戻る。
      const previews = [...$('viewer').querySelectorAll('.crop-mini img')];
      check(previews.length === 3, 'three preview frames show the image');
      for (const img of previews) {
        const cs = getComputedStyle(img);
        const box = img.closest('.crop-mini').getBoundingClientRect();
        const r = img.getBoundingClientRect();
        check(cs.position === 'absolute' && cs.objectFit === 'cover', 'preview image is clipped to its frame');
        check(r.width >= box.width - 1 && r.height >= box.height - 1, 'preview image covers its frame');
      }
      const ctx = $('viewer').querySelector('.crop-context-card img');
      check(ctx && getComputedStyle(ctx).position === 'absolute' && getComputedStyle(ctx).objectFit === 'cover', 'card sample is clipped to the selected frame');
      check(getComputedStyle(ctx.parentElement).position === 'relative', 'card sample frame anchors its image');
    }
    {
      const win = $('viewer').querySelector('[data-crop-window]');
      const beforeLeft = parseFloat(win.style.left);
      win.setPointerCapture = () => {};
      const r = win.getBoundingClientRect();
      win.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 9, bubbles: true }));
      win.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + r.width / 2 - 40, clientY: r.top + r.height / 2, pointerId: 9, bubbles: true }));
      win.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, bubbles: true }));
      check(parseFloat(win.style.left) < beforeLeft, 'dragging the frame left moves it left');
    }
    $('viewer').querySelector('[data-crop-nudge="left"]').click();
    click('[data-crop-close]'); await wait();
    $('ef').requestSubmit(); await wait();
    let saved = (await ouip.load()).entries.find(e => e.id === personId);
    check(saved.crops && saved.crops.large && Math.abs(saved.crops.large.zoom - 2) < .001 && saved.crops.large.x < 50, 'large view saves position and zoom');
    click('[data-card-size="large"]'); await wait();
    const thumb = () => document.querySelector(`[data-entry="${personId}"] .face img`);
    check(/transform:scale\(2\)/.test(thumb().getAttribute('style') || ''), 'large card uses the saved view');
    check(/transform-origin:(?!50% 50%)/.test(thumb().getAttribute('style') || ''), 'large card zooms from the selected point, not the center');
    click('[data-edit]');
    click('[data-edit-crops]'); await wait();
    check(document.querySelector('[data-crop-tab="large"]').getAttribute('aria-pressed') === 'true', 'large frame reopens');
    check(Math.abs(Number($('viewer').querySelector('[data-crop-zoom]').value) - 200) < 1, 'saved zoom reopens');
    click('[data-crop-reset]'); await wait();
    click('[data-crop-close]'); await wait();
    $('ef').requestSubmit(); await wait();
    saved = (await ouip.load()).entries.find(e => e.id === personId);
    check(!saved.crops || !saved.crops.large, 'reset removes the saved view');
    click('[data-card-size="large"]'); await wait();
    check(/transform:scale\(1\)/.test(thumb().getAttribute('style') || ''), 'card returns to the default view');
  });
  await stage('複数画像・キャプション・サムネイル・詳細パネルとギャラリー', async () => {
    click('[data-kind="人物"]'); $('drawer').hidden = true; cur = null;
    let current = (await ouip.load()).entries.find(e => e.id === personId);
    if ((current.images || []).length < 2) {
      const c = document.createElement('canvas'); c.width = 4; c.height = 3;
      const g = c.getContext('2d'); g.fillStyle = '#6cc4b4'; g.fillRect(0, 0, 4, 3);
      const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
      const extra = await ouip.importEditedImage(new Uint8Array(await blob.arrayBuffer()));
      const images = [...(current.images || [{ image: current.image }]), { image: extra }];
      await ouip.saveEntry({ id: personId, kind: '人物', name: current.name, images, image: current.image, crops: current.crops });
      await refresh();
    }
    openEntry(personId); click('[data-edit]');
    check(!!document.querySelector('[data-image-set]'), 'person image editor shows the image set');
    const before = JSON.parse($('f-images').value).length;
    click('[data-image-add]'); await wait();
    const rows = [...document.querySelectorAll('[data-image-item]')];
    if (rows.length < 2) throw Error('need at least two images for the multiple-image stage');
    const secondRow = rows[1];
    const second = secondRow.querySelector('[data-image-thumb]');
    const secondImage = second.value;
    const caption = secondRow.querySelector('[data-image-caption]');
    caption.value = '2枚目'; caption.dispatchEvent(new Event('input', { bubbles: true }));
    check(rows.every(el => !el.querySelector('[data-image-up],[data-image-down]')), 'image order has no per-image arrows');
    const hint = document.querySelector('.image-set-hint');
    check(hint && !hint.hidden && /ドラッグ/.test(hint.textContent), 'image set explains that dragging changes the order');
    check(hint.getBoundingClientRect().bottom <= document.querySelector('.image-set-grid').getBoundingClientRect().top + 1, 'image drag hint sits above the grid without overlapping');
    // 折り返す格子なので、画像そのものをドラッグして順を変える。
    const beforeOrder = JSON.parse($('f-images').value).map(i => i.image);
    const imgItems = [...document.querySelectorAll('[data-image-item]')];
    const transfer = new DataTransfer(), dragged = imgItems.at(-1).querySelector('[data-image-drag]'), firstItem = imgItems[0];
    const dropRect = firstItem.getBoundingClientRect(), dropX = dropRect.left + 2, dropY = dropRect.top + dropRect.height / 2;
    dragged.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    firstItem.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: dropX, clientY: dropY }));
    firstItem.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: dropX, clientY: dropY }));
    await wait();
    const draggedImage = beforeOrder.at(-1), afterOrder = JSON.parse($('f-images').value).map(i => i.image);
    check(transfer.getData('text/x-ouip-image') === draggedImage, 'image drag carries the image path');
    check(afterOrder[0] === draggedImage && afterOrder.length === beforeOrder.length, 'dropping on the left half moves the image to the front');
    const secondAfter = [...document.querySelectorAll('[data-image-thumb]')].find(el => el.value === secondImage);
    secondAfter.click(); await wait();
    $('ef').requestSubmit(); await wait();
    const saved = (await ouip.load()).entries.find(e => e.id === personId);
    check(saved.images.length >= 2 && saved.image === secondImage, 'thumbnail selection is saved');
    check(saved.images.find(i => i.image === secondImage)?.caption === '2枚目', 'caption is saved');
    check(JSON.stringify(saved.images.map(i => i.image)) === JSON.stringify(afterOrder), 'dragged image order is saved');
    openEntry(personId);
    check(document.querySelectorAll('[data-image-panel] [data-entry-image]').length === saved.images.length, 'detail panel shows all images');
    click('[data-entry-gallery]');
    check($('viewer').classList.contains('art-gallery-viewer') && $('viewer').querySelector('[data-gallery-nav="1"]'), 'gallery page opens');
    const beforeCaption = $('viewer').querySelector('.art-gallery-stage figcaption')?.textContent;
    $('viewer').querySelector('[data-gallery-nav="1"]').click(); await wait();
    check($('viewer').querySelector('.art-gallery-stage figcaption')?.textContent !== beforeCaption, 'gallery page flips');
    click('[data-vclose]'); $('drawer').hidden = true; cur = null;
  });
  await stage('icon override and crop editor tabs', async () => {
    click('[data-kind="人物"]'); $('drawer').hidden = true; cur = null;
    openEntry(personId); click('[data-edit]');
    check(!document.querySelector('[data-image-control="icon"]'), 'separate icon registration is gone');
    check(!document.querySelector('[data-face]'), 'face choice is gone');
    click('[data-edit-crops]'); await wait();
    click('[data-crop-tab="icon"]'); await wait();
    check(document.querySelector('[data-crop-tab="icon"]').getAttribute('aria-pressed') === 'true', 'icon frame can be selected');
    check(document.querySelector('[data-crop-pick-icon]'), 'icon override can be chosen');
    const zoom = $('viewer').querySelector('[data-crop-zoom]');
    zoom.value = '140'; zoom.dispatchEvent(new Event('input', { bubbles: true }));
    click('[data-crop-close]'); await wait();
    $('ef').requestSubmit(); await wait();
    let saved = (await ouip.load()).entries.find(e => e.id === personId);
    check(saved.crops && saved.crops.icon && Math.abs(saved.crops.icon.zoom - 1.4) < .001, 'icon view saves zoom');
    const asset = saved.images[0].image;
    await ouip.saveEntry({ id: personId, kind: '人物', name: saved.name, icon: asset });
    await refresh(); openEntry(personId);
    const shown = document.querySelector('#drawer .character-icon img');
    check(shown && shown.src.endsWith(asset.split('/').pop()), 'icon override is shown next to the name');
    click('[data-edit]');
    check($('f-icon') && $('f-icon').value === asset, 'icon override is kept in the form');
    click('[data-edit-crops]'); await wait(); click('[data-crop-tab="icon"]'); await wait();
    const clear = document.querySelector('[data-crop-clear-icon]');
    check(clear, 'override can be removed');
    clear.click(); await wait();
    click('[data-crop-close]'); await wait();
    $('ef').requestSubmit(); await wait();
    saved = (await ouip.load()).entries.find(e => e.id === personId);
    check(!saved.icon, 'icon override is removed');
    const legacyIcon = await ouip.saveEntry({ kind: '人物', name: '旧アイコンの人', icon: asset });
    await refresh(); openEntry(legacyIcon.id); await wait();
    check(!document.querySelector('[data-adjust-detail="icon"]'), 'icon-only entry has no adjust button');
    check(document.querySelector('#drawer .character-icon img'), 'icon-only entry shows its icon');
    $('drawer').hidden = true; cur = null;
    await ouip.deleteEntry(legacyIcon.id); await refresh();
  });
  await stage('place image and 16:9 card', async () => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 600;
    const g = c.getContext('2d');
    g.fillStyle = '#315f63'; g.fillRect(0, 0, 900, 600);
    g.fillStyle = '#e8e2d2'; g.font = 'bold 80px sans-serif'; g.textAlign = 'center';
    g.fillText('PLACE', 450, 330);
    const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
    const image = await ouip.importEditedImage(new Uint8Array(await blob.arrayBuffer()));
    const place = await ouip.saveEntry({ kind: '場所', name: '検証の岬', image, crops: { place: { x: 50, y: 40, zoom: 1.2 } } });
    await refresh(); click('[data-kind="場所"]'); await wait();
    const face = document.querySelector(`[data-entry="${place.id}"] .place-face`);
    check(face, 'place card has a wide image frame');
    const r = face.getBoundingClientRect();
    check(Math.abs(r.width / r.height - 16 / 9) < .02, 'place card image is 16:9');
    openEntry(place.id); click('[data-edit]');
    check(document.querySelectorAll('[data-crop-summary] .crop-summary-item').length === 1, 'place has one crop frame');
    click('[data-edit-crops]'); await wait();
    check(document.querySelectorAll('[data-crop-tab]').length === 1 && document.querySelector('[data-crop-tab="place"]'), 'place crop editor uses the place frame');
    const zoom = $('viewer').querySelector('[data-crop-zoom]');
    zoom.value = '150'; zoom.dispatchEvent(new Event('input', { bubbles: true }));
    click('[data-crop-close]'); await wait();
    $('ef').requestSubmit(); await wait();
    const saved = (await ouip.load()).entries.find(e => e.id === place.id);
    check(saved.crops && Math.abs(saved.crops.place.zoom - 1.5) < .001, 'place crop is saved');
    await ouip.deleteEntry(place.id);
    await refresh(); click('[data-kind="人物"]'); render();
  });

  await stage('status definitions / organization dialogs open, round-trip and close without errors', async () => {
    let thrown = 0; const count = () => { thrown++; };
    window.addEventListener('error', count); window.addEventListener('unhandledrejection', count);
    const closed = async () => { for (let i = 0; i < 20 && !$('veil').hidden; i++) await wait(); };
    try {
      $('drawer').hidden = true; cur = null; page = 'book'; selectBookTab('statuses'); render();
      click('[data-ss-new]');
      check(!$('veil').hidden && $('status-set-form'), 'new status definition dialog opens');
      set('#ss-name', '試験の定義');
      click('[data-ss-add="rough"]');
      set('[data-ss-item="0"] [data-ss="name"]', '評価');
      set('[data-ss-item="0"] [data-ss="count"]', '12');
      check(document.querySelectorAll('[data-ss-item="0"] [data-ss-level]').length === 12, 'level count resizes the level name fields (over 9)');
      document.querySelectorAll('[data-ss-item="0"] [data-ss-level]').forEach((el, i) => { el.value = 'L' + i; });
      click('[data-ss-add="text"]');
      set('[data-ss-item="1"] [data-ss="name"]', '二つ名');
      {
        const moves = [...document.querySelectorAll('[data-ss-move]')];
        check(moves.length >= 2 && moves.every((b) => /^[↑↓]$/.test(b.textContent.trim()) && (b.getAttribute('aria-label') || '').includes('を') && b.title), 'definition item reorder uses labeled arrow buttons like other lists');
      }
      {
        const form = () => document.querySelector('#status-set-form');
        const tabs = [...form().querySelectorAll('[data-ss-preview-tab]')];
        check(tabs.length === 2 && tabs[0].getAttribute('aria-selected') === 'true', 'definition preview opens on the card tab');
        {
          const previewBox = tabs[0].closest('.ss-preview'), fieldsBox = form().querySelector('.ss-form-body');
          const pr = previewBox.getBoundingClientRect(), fr = fieldsBox.getBoundingClientRect();
          const cs = getComputedStyle, narrow = matchMedia('(max-width: 860px)').matches;
          // 広い画面は見本を左・入力欄を右に分けて別々にスクロールする。狭い画面は見本を上に積み、全体で1つスクロールする（UI_CONVENTIONS）。
          if (narrow) {
            check(pr.top < fr.top && Math.abs(pr.left - fr.left) < 40, '狭い画面: 定義の見本は入力欄の上に来る');
            check(cs(previewBox).overflowY === 'auto' && cs(form()).overflowY === 'auto' && cs(fieldsBox).overflowY === 'visible', '狭い画面: 見本の高さに上限があり、画面全体でスクロールする');
          } else {
            check(pr.left < fr.left && Math.abs(pr.top - fr.top) < 40, 'definition preview sits on the left of the fields');
            check(cs(previewBox).overflowY === 'auto' && cs(fieldsBox).overflowY === 'auto' && cs(form()).overflowY === 'hidden', 'preview and fields scroll separately');
          }
        }
        click('#status-set-form [data-ss-preview-tab="detail"]'); await wait();
        check(form().querySelector('[data-ss-preview] .ss-preview-detail') && form().querySelector('[data-ss-preview-tab="detail"]').getAttribute('aria-selected') === 'true', 'definition preview switches to the detail tab');
        click('#status-set-form [data-ss-preview-tab="card"]'); await wait();
        check(form().querySelector('[data-ss-preview] .ss-preview-card') && !form().querySelector('[data-ss-preview] .cs-radar'), 'definition preview switches back to the card tab');
        click('#status-set-form [data-ss-preview-view="graph"]'); await wait();
        check(form().querySelector('[data-ss-preview] .ss-preview-graph') && form().querySelector('[data-ss-preview-view="graph"]').getAttribute('aria-pressed') === 'true', 'card preview switches between lines and graph');
        form().querySelector('[data-ss-preview] [data-ss-focus="1"]').click(); await wait();
        const target = document.querySelector('[data-ss-item="1"] [data-ss="name"]');
        check(document.activeElement === target, 'preview item jumps to its editor field');
      }
      $('status-set-form').requestSubmit(); await closed();
      let def = (await ouip.load()).world.statusConcepts.find(c => c.name === '試験の定義');
      check(def && def.items.length === 2 && def.items[0].levels.length === 12 && def.items[1].mode === 'text', 'definition saves 12 levels and a text item');
      click(`[data-ss-edit="${def.id}"]`);
      set('#ss-name', '試験の定義2');
      $('status-set-form').requestSubmit(); await closed();
      const edited = (await ouip.load()).world.statusConcepts.find(c => c.id === def.id);
      check(edited.name === '試験の定義2' && edited.items[0].id === def.items[0].id, 'editing keeps item ids');
      click(`[data-ss-copy="${def.id}"]`);
      $('status-set-form').requestSubmit(); await closed();
      const copy = (await ouip.load()).world.statusConcepts.find(c => c.name === '試験の定義2のコピー');
      check(copy && copy.id !== def.id && copy.items[0].id !== def.items[0].id, 'copy makes a new definition with new item ids');
      document.querySelector('.status-preset-menu').open = true; click('[data-ss-from-preset="profile"]');
      $('status-set-form').requestSubmit(); await closed();
      check((await ouip.load()).world.statusConcepts.some(c => c.name === '二つ名・固有スキル'), 'preset can be saved as a definition');
      check(!document.querySelector('[data-ss-enabled]') && !document.querySelector('[data-ss-preset]'), 'status switch and preset select are gone from the status toolbar');
      check(!!document.querySelector('.status-assignees, .status-meta'), 'status row shows who is assigned');
      click('[data-open-settings]'); await wait();
      check(!!document.querySelector('[data-settings-status-enabled]'), 'status switch lives in settings');
      click('#viewer [data-vclose]'); await wait();
      for (const target of [def, copy]) {
        click(`[data-ss-delete="${target.id}"]`);
        $('status-set-delete').requestSubmit(); await closed();
      }
      check(!(await ouip.load()).world.statusConcepts.some(c => c.id === def.id || c.id === copy.id), 'definitions deleted after confirmation');
      selectBookTab('organizations'); render();
      for (const q of ['[data-new-organization]', '[data-edit-organization]']) {
        click(q); check(!$('veil').hidden, q + ' opens a dialog'); $('veil').hidden = true;
      }
      check(thrown === 0, 'no uncaught errors while opening dialogs');
    } finally { window.removeEventListener('error', count); window.removeEventListener('unhandledrejection', count); }
  });
  window.__ouipFeatureFailures = failures;
  await stage('attributes: promote, rename, view membership, and removal save through IPC', async () => {
    const temp = await ouip.saveEntry({ kind: '人物', name: '共通タグの確認', tags: { 下書き: ['A'] } }); await refresh();
    page = 'book'; selectBookTab('人物'); render();
    click('#attributes-btn');
    click('[data-attr-page="promote"]');
    click('[data-promote-none]');
    const candidate = document.querySelector('[data-promote-check][data-id="下書き"]');
    check(candidate, 'promotion candidate missing');
    candidate.click();
    check(!document.querySelector('[data-promote-run]').disabled, 'promotion can run after selecting a tag');
    click('[data-promote-run]'); await wait(); await wait();
    let loaded = await ouip.load();
    check(loaded.world.attributes.some((a) => a.id === '下書き'), 'promoted attribute is saved');
    check(loaded.entries.find((e) => e.id === temp.id)?.tags.下書き?.[0] === 'A', 'promoted attribute keeps its value');

    const row = document.querySelector('[data-attr-row="下書き"]');
    check(row, 'promoted attribute is listed');
    row.click(); await wait();
    $('viewer').querySelector('[data-attr-name]').value = '下書き名';
    click('[data-attr-save]'); await wait(); await wait();
    loaded = await ouip.load();
    check(loaded.world.attributes.some((a) => a.id === '下書き名') && !loaded.world.attributes.some((a) => a.id === '下書き'), 'attribute rename is saved');
    check(loaded.entries.find((e) => e.id === temp.id)?.tags.下書き名?.[0] === 'A', 'attribute rename moves the values');

    click('[data-attr-page="views"]');
    const cardCheck = document.querySelector('[data-attr-view-check="card"][data-id="下書き名"]');
    check(cardCheck?.checked, 'a promoted attribute joins the view');
    cardCheck.click(); await wait();
    loaded = await ouip.load();
    check(!loaded.world.attributeViews[0].card.includes('下書き名'), 'view card exclusion is saved');
    document.querySelector('[data-attr-view-check="card"][data-id="下書き名"]').click(); await wait();
    click('[data-attr-view-place]'); await wait();
    loaded = await ouip.load();
    check(loaded.world.attributeViews[0].filterPlace === 'top' && document.querySelector('.book-layout').dataset.filterPlace === 'top', 'filter placement saves and reaches the list');
    click('[data-attr-view-place]'); await wait();
    click('[data-attr-page="list"]'); await wait();
    const deleteRow = document.querySelector('[data-attr-row="下書き名"]');
    check(deleteRow, 'attribute row is back on the list');
    deleteRow.click(); await wait();
    const originalConfirm = window.confirm; window.confirm = () => true;
    try {
      click('[data-attr-delete]'); await wait(); await wait();
      loaded = await ouip.load();
      check(!loaded.world.attributes.some((a) => a.id === '下書き名'), 'attribute removal is saved');
      check(loaded.entries.find((e) => e.id === temp.id)?.tags.下書き名?.[0] === 'A', 'attribute removal keeps the value as a free tag');
    } finally { window.confirm = originalConfirm; }
    click('[data-vclose]');
    await ouip.deleteEntry(temp.id); await refresh();
  });
  await stage('story: create, edit beats/scenes/refs, vertical read, entry backlink, and delete', async () => {
    click('header [data-page="story"]'); await wait();
    const logoMark = document.querySelector('.logo .logo-mark');
    check(logoMark && logoMark.complete && logoMark.naturalWidth > 0, 'header displays decoded SVG logo mark');
    check(!$('p-story').hidden && $('p-book').hidden && $('p-world').hidden, 'story nav shows story workspace');
    check(document.documentElement.scrollWidth <= window.innerWidth + 1, 'story workspace has no horizontal overflow');
    click('[data-story-new="小説"]'); await writes.idle(); await wait();
    const titleInp = document.querySelector('[data-story-field="title"]');
    check(titleInp, 'created story opens title input');
    titleInp.value = 'テスト短編';
    titleInp.dispatchEvent(new Event('input', { bubbles: true }));
    click('[data-story-save]'); await writes.idle(); await wait();
    click('[data-story-tab="beats"]');
    click('[data-story-template="kishotenketsu"]'); await writes.idle(); await wait();
    check(document.querySelectorAll('.story-beat').length === 4, 'kishotenketsu template inserts 4 beats');
    click('[data-story-tab="scenes"]');
    const bodyEl = document.querySelector('[data-scene-field="body"]');
    check(bodyEl, 'new novel starts with one chapter body');
    bodyEl.value = '一二三四五';
    bodyEl.dispatchEvent(new Event('input', { bubbles: true }));
    check(document.querySelector('[data-story-total-chars]')?.textContent.includes('5 文字'), 'character count updates live');
    click('[data-scene-insert-btn]');
    check(bodyEl.value.includes('[['), 'quick insert adds setting reference marker');
    click('[data-story-save]'); await writes.idle();
    click('[data-story-tab="refs"]');
    const refChk = document.querySelector('[data-story-ref-toggle]');
    check(refChk, 'story refs lists setting entries');
    const firstRefId = refChk.dataset.storyRefToggle;
    refChk.click(); await writes.idle(); await wait();
    const refChip = document.querySelector('.story-linked-bar .chipbtn');
    const refIcon = refChip?.querySelector('svg.icon');
    check(refChip && refIcon, 'linked setting chip renders book icon');
    if (refChip && refIcon) {
      const b = refChip.getBoundingClientRect(), i = refIcon.getBoundingClientRect();
      check(i.left >= b.left - 0.5 && i.right <= b.right + 0.5 && i.top >= b.top - 0.5 && i.bottom <= b.bottom + 0.5, 'book icon fits strictly inside linked setting chip');
    }
    check(document.querySelector('.story-writing-toggle')?.hidden === true, 'writing toggle hides on tabs it does not affect');
    click('[data-story-tab="read"]');
    check(document.querySelector('.story-writing-toggle')?.hidden === false, 'writing toggle shows on the reader tab');
    click('[data-story-writing="vertical"]'); await wait();
    const readerEl = document.querySelector('.story-reader');
    check(readerEl && getComputedStyle(readerEl).writingMode === 'vertical-rl', 'reader toggles vertical writing mode');
    const jumpBtn = document.querySelector('.story-reader button.story-inline-ref[data-story-jump]');
    check(jumpBtn, 'vertical reader shows inline setting link button');
    if (jumpBtn) {
      const cs = getComputedStyle(jumpBtn);
      check(cs.borderTopWidth === '0px' && cs.textDecorationLine.includes('underline'), 'vertical inline setting link renders underline without pill border');
      jumpBtn.click(); await wait();
      check(!$('drawer').hidden, 'clicking inline setting link opens entry drawer');
    } else {
      openEntry(firstRefId); await wait();
    }
    check(document.querySelector('#drawer [data-open-story]'), 'entry detail shows referencing stories');
    click('[data-close]');
    click('[data-story-tab="scenes"]'); await wait();
    const vBody = document.querySelector('[data-scene-field="body"]');
    check(vBody && getComputedStyle(vBody).writingMode === 'vertical-rl', 'scene body editor follows vertical writing');
    if (vBody) {
      const r = vBody.getBoundingClientRect();
      check(r.height >= 300 && r.width > 200, 'vertical scene body keeps a usable writing area');
      const before = vBody.value.length;
      vBody.focus(); vBody.setSelectionRange(0, 0);
      click('[data-scene-insert-btn]');
      check(vBody.value.length > before && vBody.value.startsWith('[['), 'quick insert works in vertical scene body');
    }
    check(document.documentElement.scrollWidth <= window.innerWidth + 1, 'vertical scene body causes no page horizontal overflow');
    click('[data-story-save]'); await writes.idle(); await wait();
    check((await ouip.load()).stories.some((x) => x.title === 'テスト短編' && x.writing === 'vertical'), 'vertical writing is saved per story');
    const delSelector = '[data-story-delete]';
    click(delSelector);
    click(delSelector); await writes.idle(); await wait();
    const loadedAfter = await ouip.load();
    check(!(loadedAfter.stories || []).some((x) => x.title === 'テスト短編'), '2-click story delete removes story cleanly');
    await ouip.saveStory({ kind: '小説', status: '執筆中', title: '夜明け前の郵便船', summary: '昼と夜の境目に交わされる短い手紙。', refs: [firstRefId], beats: [{ act: '起', title: '夜明けのポスト', body: '灯台に手紙が届く。', status: '確定' }], scenes: [{ title: '第一章', body: '夜霧の晴れる頃、郵便船の鐘が鳴った。' }] });
    await refresh();
  });
  await stage('scroll & diagram inspector polish', async () => {
    click('header [data-page="book"]');
    selectBookTab('人物'); render(); await wait();
    const f = $('facets');
    const rootSum = f?.querySelector(':scope > details > summary');
    const cfgSum = f?.querySelector('.facet-config > summary');
    const fSearch = f?.querySelector('.facet-search');
    check(cfgSum && getComputedStyle(cfgSum).position !== 'sticky', 'facet-config summary is not sticky (never overlaps search)');
    if (matchMedia('(min-width: 1040px)').matches) {
      check(rootSum && getComputedStyle(rootSum).position === 'sticky', 'wide #facets root summary stays sticky');
    }
    if (f && fSearch && cfgSum) {
      const cfg = f.querySelector('.facet-config');
      if (cfg) cfg.open = true;
      if (f.scrollHeight > f.clientHeight + 10) {
        f.scrollTop = 20;
        check(cfgSum.getBoundingClientRect().top >= fSearch.getBoundingClientRect().bottom - 1, 'scrolled #facets keeps facet-config summary below facet search');
        const opt = f.querySelector('[data-fc]');
        if (opt) { opt.click(); await wait(); check(f.scrollTop >= 10, '#facets keeps scroll position across filter toggle'); }
      }
      const cfgAfter = f.querySelector('.facet-config');
      if (cfgAfter) cfgAfter.open = false;
    }
    selectBookTab('graphs'); render(); await wait();
    check(window.scrollY === 0, 'switching to graphs resets scrollY to 0');
    const freeG = (S.world.graphs || []).find(g => g.format === 'canvas' && (g.links || []).length > 0);
    if (freeG && $('diagram-select')?.value !== freeG.id) {
      $('diagram-select').value = freeG.id;
      $('diagram-select').dispatchEvent(new Event('change', { bubbles: true }));
      await wait();
    }
    const shell = document.querySelector('[data-dg-shell]');
    check(shell, 'free-placement diagram shell is rendered');
    if (shell) {
      let pal = shell.querySelector('[data-dg-palette]');
      if (pal && getComputedStyle(pal).display === 'none') {
        click('[data-dg-toggle="palette"]');
      }
      pal = shell.querySelector('[data-dg-palette]');
      const pHead = pal?.querySelector('.dg-palette-head');
      check(pal && pHead, 'diagram palette header is present');
      if (pal && pHead) {
        if (pal.scrollHeight > pal.clientHeight + 4) pal.scrollTop = 20;
        check(Math.abs(pHead.getBoundingClientRect().top - pal.getBoundingClientRect().top) <= 2, 'diagram palette sticky header stays flush with palette top (no peeking gap)');
      }
      const linkEl = shell.querySelector('[data-dg-link]');
      check(linkEl, 'diagram has link to inspect');
      if (linkEl) {
        linkEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
        let ins = shell.querySelector('[data-dg-inspector]');
        if (ins && getComputedStyle(ins).display === 'none') {
          click('[data-dg-toggle="inspector"]');
        }
        await wait();
        const swap = shell.querySelector('[data-dg-swap-ends]');
        const ep = shell.querySelector('.dg-endpoints')?.textContent || '';
        check(swap && shell.querySelector('[data-dg-apply-tpl]'), 'link inspector offers swap button and template quick chips');
        if (swap) {
          swap.click(); await writes.idle();
          const epAfter = shell.querySelector('.dg-endpoints')?.textContent || '';
          check(epAfter !== ep, 'swap ends reverses arrow endpoints');
        }
      }
    }
    click('header [data-page="world"]'); await wait();
    check(window.__sepGaps().length === 0, 'all header separators keep --space-line clearance after additions');
    page = 'book'; selectBookTab('人物'); render(); await wait();
  });
  window.__ouipFeatureFailures = failures;
  console.log('FEATURE SUMMARY: failures=' + failures);
}

(async () => {
  const tmp = await fs.mkdtemp(path.join(process.env.OUIP_TEST_TEMP_ROOT || os.tmpdir(), "ouip-smoke-"));
  let child;
  try {
    await fs.mkdir(path.join(tmp, 'profile'));
    const s = new Store(path.join(tmp, "data")); await s.init();
    const src = path.join(tmp, "test.png");
    await fs.writeFile(src, testPNG());
    const image = await s.importImage(src);
    await s.updateWorld({ image, map: { image } });
    await s.saveEntry({ kind: "人物", name: "灯", image, icon: image });
    await s.saveEntry({ kind: "人物", name: "固有タグの人", tags: { 種族: ['人間'] } });
    await s.saveEntry({ kind: "用語", name: "紋章", image });
    await s.saveEntry({ kind: "場所", name: "灯台" });
    // 共通タグの画面と、共通タグ・固有タグの2層を実画面で確かめるための最小の定義。
    await s.saveAttributes([
      { id: '年齢', type: 'number', unit: '歳' },
      { id: '身長', type: 'number', unit: 'cm' },
      { id: '所属', type: 'select', options: ['灯台', '郵便局'] },
      { id: '体重', type: 'number', unit: 'kg' },
    ]);
    await s.saveAttributeViews([
      { id: 'view-basic', name: '基本', card: ['年齢', '所属', '体重'], detail: ['年齢', '身長', '体重', '所属'], filter: ['年齢', '所属'], filterPlace: 'left' },
    ]);
    const main = path.resolve(__dirname, "../main.ts");
    const harness = path.join(tmp, "main.cjs");
    const scenarioFile = path.join(tmp,'scenario.js');
    await fs.writeFile(scenarioFile, `${freeGraphScenario.toString()}\n${featureScenario.toString()}\n(${scenario.toString()})().catch(e=>{console.error('SMOKE FAILED: '+e.stack);window.__ouipFeatureFailures=(window.__ouipFeatureFailures||0)+1;})`);
    console.log('HARNESS: actual main=' + main + '; TEMP=' + tmp);
    await fs.writeFile(harness, `const {app,dialog}=require('electron');if(process.env.OUIP_UI_SMALL){let sized=false;app.on('browser-window-created',(_e,w)=>{if(!sized){sized=true;w.setSize(720,520);}});}if(process.env.OUIP_UI_AT){const [x,y]=process.env.OUIP_UI_AT.split(',').map(Number);const {BrowserWindow,screen}=require('electron');const setPosition=BrowserWindow.prototype.setPosition;BrowserWindow.prototype.setPosition=function(px,py,...rest){const p=screen.getPrimaryDisplay().bounds;const inside=px>=p.x&&px<p.x+p.width&&py>=p.y&&py<p.y+p.height;return setPosition.call(this,inside?x+px-p.x:px,inside?y+py-p.y:py,...rest);};app.on('browser-window-created',(_e,w)=>w.setPosition(x,y));}dialog.showOpenDialog=async(w,o)=>({canceled:false,filePaths:[o.title==='ボードを読み込む'?${JSON.stringify(path.join(tmp,'shared.ouip-board'))}:${JSON.stringify(src)}]});dialog.showSaveDialog=async(w,o)=>({canceled:false,filePath:o.title==='ボードを書き出す'?${JSON.stringify(path.join(tmp,'shared.ouip-board'))}:${JSON.stringify(path.join(tmp,'board.png'))}});const original=app.setPath.bind(app);app.setPath=(n,v)=>original(n,n==='userData'?${JSON.stringify(path.join(tmp,"profile"))}:v);require(${JSON.stringify(main)});`);
    let errors = "";
    const harnessText = await fs.readFile(harness,'utf8');
    const artifactBase = process.env.OUIP_UI_ARTIFACT ? path.resolve(process.env.OUIP_UI_ARTIFACT).replace(/\.png$/i,'') : null;
    const captures = artifactBase ? `if(code==='OUIP_SMOKE_SCENARIO')await (${captureViews.toString()})(w,execute,${JSON.stringify(screenshotView.toString())},${JSON.stringify(artifactBase)});` : '';
    // 実利用の開発版が前面でも、試験所有windowの画像decode/描画を止めない。
    const captureWindow = 'w.setFocusable(false);w.webContents.setBackgroundThrottling(false);w.showInactive();';
    await fs.writeFile(harness, harnessText.replace('require(' + JSON.stringify(main) + ');', `app.on('browser-window-created',(_e,w)=>{${captureWindow}const execute=w.webContents.executeJavaScript.bind(w.webContents);w.webContents.executeJavaScript=async(code,...args)=>{const result=await execute(code==='OUIP_SMOKE_SCENARIO'?require('node:fs').readFileSync(${JSON.stringify(scenarioFile)},'utf8'):code,...args);${captures}return result;};});require(${JSON.stringify(main)});`));
    // 生成したハーネスも起動前に構文確認。失敗時にElectronのエラーダイアログを残さない。
    await new Promise((resolve,reject) => execFile(process.execPath,['--check',harness],{windowsHide:true,timeout:5000},(error,_stdout,stderr)=>error?reject(Error(stderr)):resolve()));
    const env = { ...process.env };
    for (const name of Object.keys(env)) if (name.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete env[name];
    const diagnosticFlags = process.env.OUIP_TEST_NO_SANDBOX === '1' ? ['--no-sandbox'] : [];
    console.log('HARNESS: diagnostic flags=' + JSON.stringify(diagnosticFlags));
    child = spawn(require("electron"), [harness, ...diagnosticFlags, "--dev", `--data=${s.dir}`, `--shot=${path.join(tmp,"shot.png")}`, '--do=OUIP_SMOKE_SCENARIO'], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env });
    console.log('HARNESS: owned Electron PID=' + child.pid);
    child.stderr.on("data", (b) => { errors += b; process.stderr.write(b); });
    child.stdout.on("data", (b) => { errors += b; process.stdout.write(b); });
    await new Promise((resolve, reject) => {
      const timeout = Math.min(240000, Math.max(55000, Number(process.env.OUIP_UI_TIMEOUT_MS) || 150000)); // 全体で約85秒（2026-11-19 測定）。既定のまま通る値にする
      const timer = setTimeout(() => reject(Error("timeout: " + errors)), timeout);
      child.once('error', e => { clearTimeout(timer); reject(e); });
      child.once("close", (code) => { clearTimeout(timer); console.log('HARNESS: actual main screenshot exit=' + code); code === 0 ? resolve() : reject(Error(errors)); });
    });
    await fs.access(path.join(tmp,"shot.png"));
    if (process.env.OUIP_UI_ARTIFACT) await fs.copyFile(path.join(tmp,"shot.png"), path.resolve(process.env.OUIP_UI_ARTIFACT));
    if (/FEATURE FAILED:|SMOKE FAILED:|CAPTURE FAILED:|Uncaught|Error occurred in handler/.test(errors) || !errors.includes('FEATURE SUMMARY: failures=0') || (artifactBase && !/CAPTURE SUMMARY: distinct outputs=(\d+)\/\1/.test(errors))) throw Error('UI regression/capture failed (valid screenshots retained); see FEATURE/SMOKE/CAPTURE failures above');
    console.log("PASS: 実Electron actual main撮影/exit=0、既存地図/画像/ボード回帰、旧図の人物・組織ドラッグ/取消/座標のみ保存/再読込・複製元保持、自由図/ノード/矢印CRUD・縦横文字/色/方向・grid/位置保存/重なり回避・組織と独立、人物の旧relf不在/draft保持、kg/lb、数値rough・カード詳細グラフ、タグ文章項目順、年の横上/ラベル順/年単位順。OSダイアログ/pointer capture/DNDは模擬");
  } finally {
    await stopOwnedChild(child);
    await fs.rm(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
    console.log('CLEANUP: owned Electron closed PID=' + child?.pid + '; TEMP removed=' + tmp);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
