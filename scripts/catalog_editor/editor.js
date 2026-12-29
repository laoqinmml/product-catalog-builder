(() => {
  'use strict';
  const config = document.currentScript.dataset;
  const storageKey = 'product-catalog-editor-' + location.pathname + ':' + config.revision;
  const viewKey = 'product-catalog-editor-view-v1';
  const body = document.body;
  const sheets = [...document.querySelectorAll('section.sheet:not(.sku-index)')];
  const pageNumbers = new Map(sheets.map((sheet,i) => [sheet,i+1]));
  const entries = new Map();
  const pageEntries = new Map();
  const edits = new Map();
  const undo = [], redo = [];
  const stateDefaults = { x: 0, y: 0, scale: 100, fit: '' };
  const imageScaleLimits = { min: .01, max: 10000 };
  const textSelector = 'h1,h2,h3,p,dt,dd,td,th,.page-head span,.cover-top span,.toc-list b,.toc-list small';
  const styleKeys = ['translate', 'scale', 'object-fit', 'position', 'left', 'top'];
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const bounds = (n, min, max, fallback) => Number.isFinite(Number(n))
    ? Math.min(max, Math.max(min, Number(n))) : fallback;
  const cleanImage = (v = {}) => ({
    x: bounds(v.x, -1200, 1200, 0), y: bounds(v.y, -1200, 1200, 0),
    scale: bounds(v.scale, imageScaleLimits.min, imageScaleLimits.max, 100),
    fit: ['contain', 'cover'].includes(v.fit) ? v.fit : ''
  });
  const cleanText = v => typeof v === 'string' ? { text:v, x:0, y:0 } : {
    text:String(v.text ?? ''), x:bounds(v.x,-1200,1200,0), y:bounds(v.y,-1200,1200,0)
  };
  const readText = el => [...el.childNodes].map(n => n.nodeName === 'BR' ? '\n' : n.textContent).join('');
  const writeText = (el, str) => {
    const nodes = [];
    str.split(/\r?\n/).forEach((line, i) => {
      if (i) nodes.push(document.createElement('br'));
      nodes.push(document.createTextNode(line));
    });
    el.replaceChildren(...nodes);
  };
  for (const sheet of sheets) {
    sheet.dataset.editorSheet = '';
    const items = [];
    pageEntries.set(sheet, items);
    sheet.querySelectorAll('img,' + textSelector).forEach((el, i) => {
      if (el.closest('footer,.footer,.pn,[data-editor-ignore]')) return;
      const kind = el.tagName === 'IMG' ? 'image' : 'text';
      if (kind === 'text' && (!readText(el).trim() || el.querySelector(textSelector))) return;
      const key = pageNumbers.get(sheet) + '/' + i;
      el.dataset.editorKey = key;
      const entry = {
        key, el, kind, sheet, initial: kind === 'image' ? stateDefaults : cleanText(readText(el)),
        markup: el.innerHTML, styles: styleKeys.map(p => [p, el.style.getPropertyValue(p), el.style.getPropertyPriority(p)])
      };
      entries.set(key, entry);
      items.push(entry);
    });
  }

  const nav = document.createElement('header');
  nav.className = 'editor-top';
  nav.dataset.editorOnly = '';
  nav.innerHTML = `
    <div class="editor-bar">
      <div class="editor-brand"><strong>产品图册编辑器</strong><span class="editor-kicker">A4 · 本地编辑</span></div>
      <span id="ed-state" class="editor-state" role="status"></span>
      <button id="ed-undo">撤销</button><button id="ed-redo">重做</button>
      <button id="ed-export" class="editor-primary">导出新 HTML</button>
    </div>
    <div class="editor-nav" aria-label="页码与缩放">
      <button id="ed-prev" aria-label="上一页">‹</button>
      <label for="ed-page">页码</label><input id="ed-page" class="editor-page-number" type="number" min="1" step="1">
      <span id="ed-count"></span><button id="ed-next" aria-label="下一页">›</button>
      <label for="ed-zoom">缩放</label>
      <select id="ed-zoom"><option value="fit">适合宽度</option><option value="sheet">适合整页</option><option value=".5">50%</option><option value=".75">75%</option><option value="1">100%</option><option value="1.25">125%</option></select>
      <button id="ed-box" aria-pressed="false" title="开启后，拖动鼠标画出选择区域">框选</button>
      <button id="ed-clear" disabled>清除选择</button>
      <button id="ed-snap" aria-pressed="true" title="拖动时吸附到参考线和同页元素。按住 Alt 可临时关闭">自动吸附</button>
      <button id="ed-guides" aria-pressed="true" title="显示或隐藏所有页面上的参考线">参考线</button>
    </div>`;
  const panel = document.createElement('aside');
  panel.className = 'editor-panel';
  panel.dataset.editorOnly = '';
  panel.innerHTML = `
    <div class="editor-kicker" id="ed-page-label"></div>
    <h1 id="ed-title">编辑页面</h1>
    <p class="editor-note" id="ed-help">滚动浏览页面。按住 Ctrl 或 Shift 点击可多选，也可以使用“框选”。拖动时按住 Alt 可暂时跳过吸附。</p>
    <div class="editor-section">
      <label for="ed-item">本页元素</label><select id="ed-item"></select>
    </div>
    <div id="ed-image-controls" class="editor-section editor-hidden">
      <label for="ed-size">图片大小</label><input id="ed-size" type="range" min="20" max="300" step="1">
      <div class="editor-fields">
        <label>大小 %<input id="ed-size-number" type="number" min="${imageScaleLimits.min}" max="${imageScaleLimits.max}" step="any"></label>
        <label>图片宽度 px<input id="ed-width" type="number" min="1" step="any" aria-describedby="ed-width-note"></label>
        <label class="editor-field-wide">显示方式<select id="ed-fit"><option value="">沿用当前</option><option value="contain">完整显示</option><option value="cover">填满裁切</option></select></label>
        <label>横移 px<input id="ed-x" type="number" step="1"></label>
        <label>纵移 px<input id="ed-y" type="number" step="1"></label>
      </div>
      <p id="ed-width-note" class="editor-note editor-width-note">宽度按页面 100% 缩放计算，高度等比调整。</p>
      <div id="ed-width-status" class="editor-width-status" role="status"></div>
      <div id="ed-warning" class="editor-warning" role="status"></div>
    </div>
    <div id="ed-text-controls" class="editor-section editor-hidden">
      <label for="ed-text">文字内容</label><textarea id="ed-text" spellcheck="false"></textarea>
      <div class="editor-actions"><button id="ed-apply" class="editor-primary">应用文字</button></div>
    </div>
    <div id="ed-group-controls" class="editor-section editor-hidden">
      <div class="editor-label" id="ed-selection-count"></div>
      <p class="editor-note">拖动任一已选元素，就能一起移动。</p>
    </div>
    <details class="editor-section editor-guide-settings">
      <summary>全局参考线设置</summary>
      <p class="editor-note">每页默认显示页边距和中线。自定义线的位置按纸张宽高百分比计算，所有页通用。</p>
      <form id="ed-guide-form" class="editor-guide-form">
        <label for="ed-guide-axis">方向<select id="ed-guide-axis"><option value="x">竖线</option><option value="y">横线</option></select></label>
        <label for="ed-guide-position">位置 %<input id="ed-guide-position" type="number" min="1" max="99" step=".1" value="25" required></label>
        <button type="submit">添加</button>
      </form>
      <ul id="ed-guide-list" class="editor-guide-list"></ul>
      <p id="ed-guide-status" class="editor-note" role="status"></p>
    </details>
    <div class="editor-section">
      <div class="editor-actions"><button id="ed-reset" disabled>恢复此元素</button></div>
      <p class="editor-note" style="margin-top:12px">导出后将 HTML 放回原图册所在目录，图片和样式的相对路径才能继续使用。</p>
    </div>`;
  body.prepend(nav);
  body.append(panel);
  body.classList.add('editor-active');
  const $ = id => document.getElementById('ed-' + id);
  $('page').max = sheets.length;
  $('count').textContent = '/ ' + sheets.length;
  let pageNo = 0, selected = null, drag = null, sliding = null, draftWorks = true;
  let selection = new Set(), marquee = null, boxMode = false;
  const paper = { x: 210, y: 297 };
  const [topInset,rightInset,bottomInset,leftInset] = config.margins.split(',').map(Number);
  const standardGuides = {
    x: [leftInset/paper.x, .5, 1-rightInset/paper.x],
    y: [topInset/paper.y, .5, 1-bottomInset/paper.y]
  };
  const view = { snap: true, guides: true, custom: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(viewKey) || '{}') || {};
    if (typeof saved.snap === 'boolean') view.snap = saved.snap;
    if (typeof saved.guides === 'boolean') view.guides = saved.guides;
    if (Array.isArray(saved.custom)) view.custom = saved.custom.filter(({axis,pos} = {}) =>
      (axis === 'x' || axis === 'y') && Number.isFinite(pos) && pos >= 1 && pos <= 99).slice(0,12);
  } catch {}
  const guideCanvas = new Map();
  const smartX = guideLine('x', 'smart'), smartY = guideLine('y', 'smart');
  const makeOverlay = () => {
    const layer = document.createElement('div');
    layer.className = 'editor-guides-layer';
    layer.dataset.editorOnly = '';
    layer.setAttribute('aria-hidden','true');
    return layer;
  };
  const smartCanvas = makeOverlay();
  smartCanvas.classList.add('editor-smart-layer','editor-hidden');
  smartCanvas.append(smartX, smartY);
  body.append(smartCanvas);
  const rubber = document.createElement('div');
  rubber.className = 'editor-marquee editor-hidden';
  rubber.dataset.editorOnly = '';
  body.append(rubber);

  function guideLine(axis, kind, fraction) {
    const line = document.createElement('span');
    line.className = 'editor-guide editor-guide-' + axis + ' editor-guide-' + kind;
    if (fraction !== undefined) line.style[axis === 'x' ? 'left' : 'top'] = (fraction * 100) + '%';
    return line;
  }
  function saveView() {
    try { localStorage.setItem(viewKey, JSON.stringify(view)); }
    catch { $('guide-status').textContent = '该浏览器无法保存参考线设置。'; }
  }
  function paintGuides() {
    $('snap').setAttribute('aria-pressed', String(view.snap));
    $('guides').setAttribute('aria-pressed', String(view.guides));
    const lines = document.createDocumentFragment();
    for (const axis of ['x','y']) {
      standardGuides[axis].forEach((pos, i) => lines.append(guideLine(axis, i === 1 ? 'center' : 'margin', pos)));
      view.custom.filter(g => g.axis === axis).forEach(g => lines.append(guideLine(axis,'custom',g.pos/100)));
    }
    for (const sheet of sheets) {
      let layer = guideCanvas.get(sheet);
      if (!layer && view.guides) {
        layer = makeOverlay();
        guideCanvas.set(sheet,layer);
        sheet.append(layer);
      }
      if (layer) {
        layer.classList.toggle('editor-hidden', !view.guides);
        if (view.guides) layer.replaceChildren(lines.cloneNode(true));
      }
    }
    $('guide-list').replaceChildren(...view.custom.map(({axis,pos},i) => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = (axis === 'x' ? '竖线 ' : '横线 ') + pos + '%';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '移除';
      remove.setAttribute('aria-label','移除' + label.textContent);
      remove.onclick = () => {
        view.custom.splice(i,1);
        $('guide-status').textContent = '已移除' + label.textContent;
        paintGuides();
        saveView();
      };
      row.append(label,remove);
      return row;
    }));
  }

  function showState(message) {
    $('state').textContent = message || (draftWorks ? (edits.size ? '本机草稿已保存' : '原始版面') : '本机草稿不可用，请导出');
    $('undo').disabled = !undo.length;
    $('redo').disabled = !redo.length;
  }
  function saveDraft() {
    try {
      if (edits.size) localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(edits)));
      else localStorage.removeItem(storageKey);
    } catch { draftWorks = false; }
    showState();
  }
  const scaleNumber = v => parseFloat(v) / (v.endsWith('%') ? 100 : 1);
  const addOffset = (base,delta) => !delta ? base : /^-?[\d.]+px$/.test(base)
    ? (parseFloat(base)+delta)+'px' : `calc(${base} + ${delta}px)`;
  function translateElement(el, x, y) {
    const original = getComputedStyle(el).translate;
    const [tx='0px',ty='0px',tz] = original === 'none' ? [] : original.match(/calc\([^)]*\)|\S+/g) || [];
    el.style.translate = [addOffset(tx,x),addOffset(ty,y),tz].filter(Boolean).join(' ');
  }
  function apply(entry, value) {
    const { el, key, kind, initial } = entry;
    const next = kind === 'image' ? cleanImage(value) : cleanText(value);
    const original = same(next, initial);
    if (original) edits.delete(key);
    else edits.set(key, next);
    for (const [key, value, priority] of entry.styles) {
      if (value) el.style.setProperty(key, value, priority);
      else el.style.removeProperty(key);
    }
    if (kind === 'text') {
      if (next.text === initial.text) {
        if (el.innerHTML !== entry.markup) el.innerHTML = entry.markup;
      } else if (readText(el) !== next.text) writeText(el, next.text);
    } else {
      if (next.scale !== 100) {
        const originalScale = getComputedStyle(el).scale;
        const components = originalScale === 'none' ? ['1'] : originalScale.split(/\s+/);
        el.style.scale = components.map(part => scaleNumber(part) * next.scale / 100).join(' ');
      }
      if (next.fit) el.style.setProperty('object-fit', next.fit, 'important');
    }
    if (next.x || next.y) {
      const style = getComputedStyle(el);
      if (kind === 'text' && ['static','relative'].includes(style.position)) {
        const base = (start,end) => start !== 'auto' ? start : end === 'auto' ? '0px' : `calc(-1 * ${end})`;
        const left = style.position === 'relative' ? base(style.left,style.right) : '0px';
        const top = style.position === 'relative' ? base(style.top,style.bottom) : '0px';
        el.style.position = 'relative';
        if (next.x) el.style.left = addOffset(left,next.x);
        if (next.y) el.style.top = addOffset(top,next.y);
      } else translateElement(el,next.x,next.y);
    }
    if (!el.style.length) el.removeAttribute('style');
  }
  const valueOf = entry => edits.get(entry.key) ?? entry.initial;
  function recordMany(steps) {
    const ops = steps.map(({entry,before}) => ({key:entry.key,before,after:valueOf(entry)}))
      .filter(op => !same(op.before,op.after));
    if (ops.length) {
      undo.push(ops);
      redo.length = 0;
      saveDraft();
    }
    $('reset').disabled = ![...selection].some(entry => edits.has(entry.key));
  }
  const record = (entry,before) => recordMany([{entry,before}]);
  function fitPage() {
    const right = innerWidth <= 620 ? 20 : innerWidth <= 840 ? 264 : 330;
    const fitWidth = (document.documentElement.clientWidth - right - 24) / (paper.x * 96 / 25.4);
    const visibleHeight = viewportBottom() - nav.offsetHeight;
    const fitHeight = (visibleHeight - 28) / (paper.y * 96 / 25.4);
    const zoom = $('zoom').value;
    const ratio = zoom === 'fit' || zoom === 'sheet'
      ? Math.max(.19, Math.min(1, fitWidth, zoom === 'sheet' ? fitHeight : 1))
      : Number(zoom);
    body.style.setProperty('--editor-zoom', ratio);
    body.style.setProperty('--editor-top', nav.offsetHeight + 'px');
    body.style.setProperty('--editor-tail', Math.max(innerWidth <= 620 ? innerHeight - viewportBottom() : 20,
      innerHeight - nav.offsetHeight - 12 - paper.y * 96 / 25.4 * ratio - 24) + 'px');
  }
  const viewportBottom = () => innerWidth <= 620 ? panel.getBoundingClientRect().top : innerHeight;
  function warning() {
    if (!selected || selected.kind !== 'image') return;
    const box = selected.el.getBoundingClientRect(), rect = selected.sheet.getBoundingClientRect();
    const outside = other => box.left < other.left - 1 || box.top < other.top - 1 ||
      box.right > other.right + 1 || box.bottom > other.bottom + 1;
    let cropWarning = outside(rect) ? '图片超出纸张边缘，导出后可能被裁切。' : '';
    if (!cropWarning && (edits.has(selected.key) || selected.el.hasAttribute('data-user-layout'))) {
      for (let parent = selected.el.parentElement; parent !== selected.sheet; parent = parent.parentElement) {
        if (['hidden', 'clip'].includes(getComputedStyle(parent).overflow) && outside(parent.getBoundingClientRect())) {
          cropWarning = '图片超出图库边界，导出后可能被裁切。';
          break;
        }
      }
    }
    $('warning').textContent = cropWarning;
  }
  function fillImage() {
    const value = valueOf(selected);
    $('size').value = value.scale;
    $('size-number').value = Number(value.scale.toFixed(6));
    const width = imageWidth(selected);
    $('width').value = width > 0 ? Number(width.toFixed(2)) : '';
    $('width').disabled = !(width > 0);
    $('width-status').textContent = '';
    $('x').value = value.x;
    $('y').value = value.y;
    $('fit').value = value.fit;
    warning();
  }
  function imageWidth(entry) {
    const zoom = entry.sheet.currentCSSZoom ?? (parseFloat(getComputedStyle(entry.sheet).zoom) || 1);
    return entry.el.getBoundingClientRect().width / zoom;
  }
  function pickMany(items) {
    for (const entry of selection) entry.el.removeAttribute('data-editor-selected');
    selection = new Set(items);
    for (const entry of selection) entry.el.dataset.editorSelected = '';
    selected = selection.size === 1 ? selection.values().next().value : null;
    $('item').value = selected?.key || '';
    $('image-controls').classList.toggle('editor-hidden', selected?.kind !== 'image');
    $('text-controls').classList.toggle('editor-hidden', selected?.kind !== 'text');
    $('group-controls').classList.toggle('editor-hidden', selection.size < 2);
    $('selection-count').textContent = '已选中 ' + selection.size + ' 个元素';
    $('clear').disabled = !selection.size;
    $('reset').textContent = selection.size > 1 ? '恢复所选元素' : '恢复此元素';
    $('reset').disabled = ![...selection].some(entry => edits.has(entry.key));
    if (!selected) return;
    if (selected.kind === 'text') $('text').value = valueOf(selected).text;
    else fillImage();
  }
  const pick = entry => pickMany(entry ? [entry] : []);
  function itemLabel(entry, n) {
    if (entry.kind === 'text') return '文字 · ' + valueOf(entry).text.replace(/\s+/g, ' ').slice(0, 42);
    return '图片 ' + n + ' · ' + (entry.el.alt || '产品图片');
  }
  function rebuildList() {
    let n = 0;
    $('item').replaceChildren(new Option('选择图片或文字', ''));
    for (const entry of pageEntries.get(sheets[pageNo - 1])) {
      if (entry.kind === 'image') n++;
      $('item').add(new Option(itemLabel(entry, n), entry.key));
    }
    $('item').value = selected?.key || '';
  }
  function activatePage(n) {
    const index = Math.round(bounds(n, 1, sheets.length, pageNo || 1));
    if (index !== pageNo) {
      if (pageNo) sheets[pageNo - 1].removeAttribute('data-editor-page');
      pick(null);
      pageNo = index;
      const sheet = sheets[pageNo - 1];
      sheet.dataset.editorPage = '';
      $('page-label').textContent = 'PAGE ' + pageNo + ' / ' + sheets.length;
      $('title').textContent = (sheet.querySelector('h1,.collection-title h2') || sheet.querySelector('.page-head span,h2,h3'))?.textContent || '编辑页面';
      $('prev').disabled = pageNo === 1;
      $('next').disabled = pageNo === sheets.length;
      rebuildList();
      try { history.replaceState(null, '', '#page-' + pageNo); } catch {}
    }
    if (document.activeElement !== $('page')) $('page').value = pageNo;
  }
  function goto(n) {
    activatePage(n);
    $('page').value = pageNo;
    const sheet = sheets[pageNo - 1];
    window.scrollTo({ top: window.scrollY + sheet.getBoundingClientRect().top - nav.offsetHeight - 12, behavior:'instant' });
  }
  function syncPage() {
    if (!pageNo || drag || marquee) return;
    const navBottom = nav.getBoundingClientRect().bottom;
    const height = sheets[pageNo - 1].getBoundingClientRect().height;
    const focusY = navBottom + Math.max(18, Math.min((viewportBottom() - navBottom) * .4, height * .55));
    let lo = 0, hi = sheets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sheets[mid].getBoundingClientRect().bottom < focusY - 12) lo = mid + 1;
      else hi = mid;
    }
    activatePage(lo + 1);
  }
  let trackingFrame = 0;
  function trackScroll() {
    if (!trackingFrame) trackingFrame = requestAnimationFrame(() => {
      trackingFrame = 0;
      syncPage();
    });
  }
  function refit() {
    const sheet = sheets[pageNo - 1];
    const offset = sheet?.getBoundingClientRect().top;
    fitPage();
    if (sheet) window.scrollBy({ top: sheet.getBoundingClientRect().top - offset, behavior: 'instant' });
    warning();
    trackScroll();
  }
  function stepHistory(from, to, field) {
    const ops = from.pop();
    if (!ops) return;
    const affected = ops.map(op => {
      const entry = entries.get(op.key);
      apply(entry, op[field]);
      return entry;
    });
    to.push(ops);
    goto(pageNumbers.get(affected[0].sheet));
    rebuildList();
    pickMany(affected);
    saveDraft();
  }
  function elementRect(entry) {
    if (entry.kind === 'image') return entry.el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(entry.el);
    return range.getBoundingClientRect();
  }
  function anchors(start, end) {
    return [start, (start + end) / 2, end];
  }
  function pointerToElement(entry) {
    let transform = new DOMMatrix();
    for (let parent=entry.el.parentElement; parent; parent=parent.parentElement) {
      const style = getComputedStyle(parent);
      let matrix = style.transform === 'none' ? new DOMMatrix() : new DOMMatrix(style.transform);
      if (style.scale !== 'none') {
        const [x,y=x] = style.scale.split(/\s+/).map(scaleNumber);
        matrix = new DOMMatrix().scale(x,y).multiply(matrix);
      }
      const rotation = style.rotate.match(/^(-?[\d.]+)(deg|rad|turn)$/);
      if (rotation) {
        const degrees = Number(rotation[1]) * ({deg:1,rad:180/Math.PI,turn:360})[rotation[2]];
        matrix = new DOMMatrix().rotate(degrees).multiply(matrix);
      }
      transform = matrix.multiply(transform);
    }
    const {a,b,c,d} = transform;
    const zoom = entry.el.currentCSSZoom || parseFloat(getComputedStyle(entry.sheet).zoom) || 1;
    const divisor = (a*d-b*c)*zoom;
    return divisor ? (x,y) => [(d*x-c*y)/divisor,(a*y-b*x)/divisor] : (x,y) => [x/zoom,y/zoom];
  }
  function prepareSnap(sheet, rect) {
    const x = [], y = [], moving = [...selection].map(elementRect).filter(r => r.width && r.height);
    if (!moving.length) return null;
    const box = {
      l: Math.min(...moving.map(r=>r.left)) - rect.left,
      r: Math.max(...moving.map(r=>r.right)) - rect.left,
      t: Math.min(...moving.map(r=>r.top)) - rect.top,
      b: Math.max(...moving.map(r=>r.bottom)) - rect.top
    };
    for (const [axis, length, targets] of [['x',rect.width,x], ['y',rect.height,y]]) {
      [0, .5, 1].forEach(pos => targets.push({at:pos * length,priority:1}));
      if (view.guides) {
        standardGuides[axis].forEach(pos => targets.push({at:pos * length,priority:1}));
        view.custom.filter(g=>g.axis === axis).forEach(g => targets.push({at:g.pos * length / 100,priority:2}));
      }
    }
    for (const entry of pageEntries.get(sheet)) {
      if (selection.has(entry)) continue;
      const r = elementRect(entry);
      if (!r.width || !r.height || r.right <= rect.left || r.left >= rect.right ||
          r.bottom <= rect.top || r.top >= rect.bottom) continue;
      for (const at of anchors(r.left - rect.left,r.right - rect.left)) {
        if (at >= 0 && at <= rect.width) x.push({at,priority:0});
      }
      for (const at of anchors(r.top - rect.top,r.bottom - rect.top)) {
        if (at >= 0 && at <= rect.height) y.push({at,priority:0});
      }
    }
    return { x, y, fromX:anchors(box.l,box.r), fromY:anchors(box.t,box.b) };
  }
  function nearestLine(moving, shift, targets, lock) {
    const limit = 7;
    if (lock) {
      const diff = lock.at - (lock.start + shift);
      if (Math.abs(diff) <= 9) return { ...lock, diff };
    }
    let best = null;
    for (const start of moving) for (const mark of targets) {
      const diff = mark.at - (start + shift);
      const distance = Math.abs(diff);
      if (distance > limit) continue;
      if (!best || distance < best.distance - .01 ||
          (Math.abs(distance - best.distance) <= .01 && mark.priority > best.priority)) {
        best = { at:mark.at, start, priority:mark.priority, distance, diff };
      }
    }
    return best;
  }
  function showSnap(sheet, rect, x, y) {
    if (!x && !y) {
      smartCanvas.classList.add('editor-hidden');
      return;
    }
    if (smartCanvas.parentElement !== sheet) sheet.append(smartCanvas);
    smartX.classList.toggle('editor-hidden', !x);
    smartY.classList.toggle('editor-hidden', !y);
    if (x) smartX.style.left = x.at / rect.width * 100 + '%';
    if (y) smartY.style.top = y.at / rect.height * 100 + '%';
    smartCanvas.classList.remove('editor-hidden');
  }
  function finishDrag(event, cancel = false) {
    if (drag?.pointer !== event.pointerId) return;
    const { steps, moved } = drag;
    drag = null;
    showSnap();
    for (const {entry,before} of steps) {
      entry.el.removeAttribute('data-editor-dragging');
      if (cancel) apply(entry, before);
    }
    if (!cancel && moved) recordMany(steps);
    if (selected?.kind === 'image') fillImage();
  }
  function boxRect(e) {
    const left=Math.min(marquee.x,e.clientX), top=Math.min(marquee.y,e.clientY);
    const right=Math.max(marquee.x,e.clientX), bottom=Math.max(marquee.y,e.clientY);
    return {left,top,right,bottom,width:right-left,height:bottom-top};
  }
  function setBoxMode(on) {
    boxMode=on;
    $('box').setAttribute('aria-pressed', String(on));
    body.classList.toggle('editor-box-mode', on);
  }
  function finishBox(e, cancel=false) {
    if (marquee?.pointer !== e.pointerId) return;
    const box=boxRect(e), {sheet, prior}=marquee;
    marquee=null;
    rubber.classList.add('editor-hidden');
    setBoxMode(false);
    if (cancel) return;
    const found=new Set(prior);
    if (box.width>3 && box.height>3) {
      for (const entry of pageEntries.get(sheet)) {
        const r = elementRect(entry);
        if (r.width && r.height && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top) found.add(entry);
      }
    }
    pickMany(found);
  }
  for (const sheet of sheets) {
    sheet.addEventListener('click', e => {
      const jump = e.target.closest('.toc-list a');
      if (jump) e.preventDefault();
    });
    sheet.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return;
      const el = e.target.closest('[data-editor-key]');
      const additive=e.ctrlKey || e.metaKey || e.shiftKey;
      activatePage(pageNumbers.get(sheet));
      if (boxMode) {
        e.preventDefault();
        marquee={sheet,pointer:e.pointerId,x:e.clientX,y:e.clientY,prior:additive ? [...selection] : []};
        rubber.classList.remove('editor-hidden');
        Object.assign(rubber.style,{left:e.clientX+'px',top:e.clientY+'px',width:'0',height:'0'});
        sheet.setPointerCapture(e.pointerId);
        return;
      }
      if (!el) { if (!additive) pick(null); return; }
      e.preventDefault();
      const entry = entries.get(el.dataset.editorKey);
      if (additive) {
        const next = new Set(selection);
        if (next.has(entry)) next.delete(entry);
        else next.add(entry);
        pickMany(next);
        return;
      }
      if (!selection.has(entry)) pick(entry);
      const rect = sheet.getBoundingClientRect();
      drag = { steps:[...selection].map(entry=>({entry,before:valueOf(entry),convert:pointerToElement(entry)})), pointer:e.pointerId,
        x:e.clientX - rect.left, y:e.clientY - rect.top,
        snap:view.snap ? prepareSnap(sheet,rect) : null, moved:false };
      sheet.setPointerCapture(e.pointerId);
    });
    sheet.addEventListener('pointermove', e => {
      if (marquee?.pointer === e.pointerId) {
        const {left,top,width,height}=boxRect(e);
        Object.assign(rubber.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
        return;
      }
      if (drag?.pointer !== e.pointerId) return;
      const { steps, x, y, snap } = drag;
      const rect = sheet.getBoundingClientRect();
      const screenX = e.clientX - rect.left - x, screenY = e.clientY - rect.top - y;
      if (!drag.moved && Math.hypot(screenX,screenY) < 3) return;
      drag.moved = true;
      const snapX = drag.lockX = snap && !e.altKey ? nearestLine(snap.fromX,screenX,snap.x,drag.lockX) : null;
      const snapY = drag.lockY = snap && !e.altKey ? nearestLine(snap.fromY,screenY,snap.y,drag.lockY) : null;
      for (const {entry,before,convert} of steps) {
        const [dx,dy] = convert(screenX + (snapX?.diff ?? 0),screenY + (snapY?.diff ?? 0));
        entry.el.dataset.editorDragging = '';
        apply(entry, { ...before,
          x: Math.round((before.x + dx) * 100) / 100, y: Math.round((before.y + dy) * 100) / 100 });
      }
      showSnap(sheet,rect,snapX,snapY);
      if (selected?.kind === 'image') fillImage();
    });
    sheet.addEventListener('pointerup', e => { finishBox(e);finishDrag(e); });
    sheet.addEventListener('pointercancel', e => { finishBox(e,true);finishDrag(e,true); });
    sheet.addEventListener('lostpointercapture', e => { finishBox(e,true);finishDrag(e,true); });
    sheet.addEventListener('dragstart', e => { if (e.target.closest('img')) e.preventDefault(); });
  }
  function applyText() {
    if (selected?.kind !== 'text') return;
    const before = valueOf(selected);
    apply(selected, { ...before, text:$('text').value });
    record(selected, before);
    rebuildList();
  }
  $('apply').onclick = applyText;
  $('text').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') applyText(); });
  $('text').addEventListener('change', applyText);
  const updateImg = (key, value) => {
    if (selected?.kind !== 'image') return;
    const before = valueOf(selected);
    apply(selected, { ...before, [key]: value });
    record(selected, before);
    fillImage();
  };
  for (const [input, key] of [['x','x'], ['y','y'], ['fit','fit']]) {
    $(input).addEventListener('change', e => updateImg(key, e.target.value));
  }
  $('size-number').addEventListener('change', e => {
    if (selected?.kind !== 'image') return;
    if (Number.isFinite(e.target.valueAsNumber)) updateImg('scale', e.target.valueAsNumber);
    else fillImage();
  });
  $('width').addEventListener('change', e => {
    if (selected?.kind !== 'image') return;
    const width = e.target.valueAsNumber, current = imageWidth(selected);
    if (!Number.isFinite(width) || width < 1 || current <= 0) {
      fillImage();
      $('width-status').textContent = '请输入至少 1 px 的宽度。';
      return;
    }
    const scale = valueOf(selected).scale * width / current;
    if (scale < imageScaleLimits.min || scale > imageScaleLimits.max) {
      fillImage();
      $('width-status').textContent = '该宽度超出图片可设置的范围。';
      return;
    }
    updateImg('scale', scale);
  });
  $('width').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  });
  document.addEventListener('load', e => {
    if (e.target === selected?.el && $('width').disabled) fillImage();
  }, true);
  $('size').addEventListener('input', e => {
    if (selected?.kind !== 'image') return;
    sliding ??= { entry: selected, before: valueOf(selected) };
    apply(selected, { ...sliding.before, scale: e.target.value });
    fillImage();
  });
  $('size').addEventListener('change', () => {
    if (!sliding) return;
    record(sliding.entry, sliding.before);
    sliding = null;
  });
  $('item').addEventListener('change', e => {
    const entry = entries.get(e.target.value);
    pick(entry);
    entry?.el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });
  $('reset').onclick = () => {
    const steps=[...selection].map(entry=>({entry,before:valueOf(entry)}));
    for (const {entry} of steps) apply(entry,entry.initial);
    recordMany(steps);
    rebuildList();
    pickMany([...selection]);
  };
  $('box').onclick = () => setBoxMode(!boxMode);
  $('snap').onclick = () => {
    view.snap = !view.snap;
    $('snap').setAttribute('aria-pressed', String(view.snap));
    saveView();
  };
  $('guides').onclick = () => {
    view.guides = !view.guides;
    paintGuides();
    saveView();
  };
  $('guide-form').addEventListener('submit', e => {
    e.preventDefault();
    const axis = $('guide-axis').value, pos = Number($('guide-position').value);
    const say = text => $('guide-status').textContent = text;
    if (!['x','y'].includes(axis) || !Number.isFinite(pos) || pos < 1 || pos > 99) return;
    if (view.custom.some(g => g.axis === axis && g.pos === pos) || standardGuides[axis].some(g=>Math.abs(g*100-pos)<.05)) {
      say('该位置已有参考线。');
      return;
    }
    if (view.custom.length >= 12) { say('最多可保留 12 条自定义参考线。'); return; }
    view.custom.push({ axis,pos });
    view.guides = true;
    say('已添加到所有页面。');
    paintGuides();
    saveView();
  });
  $('clear').onclick = () => pick(null);
  $('undo').onclick = () => stepHistory(undo, redo, 'before');
  $('redo').onclick = () => stepHistory(redo, undo, 'after');
  $('prev').onclick = () => goto(pageNo - 1);
  $('next').onclick = () => goto(pageNo + 1);
  $('page').addEventListener('change', e => goto(e.target.value || pageNo));
  $('page').addEventListener('keydown', e => { if (e.key === 'Enter') goto(e.target.value || pageNo); });
  $('page').addEventListener('blur', () => { $('page').value = pageNo; });
  addEventListener('hashchange', () => {
    const target=location.hash.match(/^#page-(\d+)$/);
    if(target)goto(Number(target[1]));
  });
  $('zoom').addEventListener('change', refit);
  addEventListener('resize', refit);
  addEventListener('scroll', trackScroll, { passive:true });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { setBoxMode(false); pick(null); }
    if (e.target.closest?.('textarea,input,select') || !(e.ctrlKey || e.metaKey)) return;
    if (e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? $('redo') : $('undo')).click(); }
    if (e.key.toLowerCase() === 'y') { e.preventDefault(); $('redo').click(); }
  });
  function exportHtml() {
    if (selected?.kind === 'text' && $('text').value !== valueOf(selected).text) applyText();
    const root = document.documentElement.cloneNode(true);
    root.querySelectorAll('[data-editor-only]').forEach(el => el.remove());
    root.querySelectorAll('[data-editor-loading]').forEach(el => {
      el.removeAttribute('loading');
      el.removeAttribute('data-editor-loading');
    });
    const clean = root.querySelector('body');
    clean.classList.remove('editor-active','editor-box-mode');
    if (!clean.classList.length) clean.removeAttribute('class');
    for (const cssVar of ['--editor-zoom','--editor-top','--editor-tail']) clean.style.removeProperty(cssVar);
    if (!clean.style.length) clean.removeAttribute('style');
    root.querySelectorAll('[data-editor-key],[data-editor-selected],[data-editor-page],[data-editor-dragging],[data-editor-sheet]').forEach(el => {
      for (const attr of ['key','selected','page','dragging','sheet']) el.removeAttribute('data-editor-' + attr);
    });
    const names = new Map();
    for (const card of root.querySelectorAll('article[data-search]')) {
      const name = card.querySelector('.product-heading h2,.product-heading h3')?.textContent;
      if (name) {
        const oldName = document.querySelector('.sku-index tr a[href="#' + CSS.escape(card.id) + '"]')?.closest('tr')?.cells[1]?.textContent;
        if (oldName && name !== oldName) {
          const prefix = card.id + ' ' + oldName;
          const tail = card.dataset.search.startsWith(prefix) ? card.dataset.search.slice(prefix.length) : '';
          card.dataset.search = card.id + ' ' + name + tail;
          names.set(card.id, name);
        }
      }
    }
    for (const tr of root.querySelectorAll('.sku-index tr[data-search]')) {
      const sku = tr.querySelector('a[href^="#"]')?.getAttribute('href').slice(1);
      if (names.has(sku)) {
        const prefix = sku + ' ' + tr.cells[1].textContent;
        const tail = tr.dataset.search.startsWith(prefix) ? tr.dataset.search.slice(prefix.length) : '';
        tr.cells[1].textContent = names.get(sku);
        tr.dataset.search = sku + ' ' + names.get(sku) + tail;
      }
    }
    const blob = new Blob(['<!doctype html>\n' + root.outerHTML], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = config.exportName;
    body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    showState('HTML 已导出');
  }
  $('export').onclick = exportHtml;
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '{}');
    for (const [key, next] of Object.entries(stored)) {
      const entry = entries.get(key);
      if (!entry || !next || !['object','string'].includes(typeof next)) continue;
      apply(entry, next);
    }
  } catch { draftWorks = false; }
  paintGuides();
  fitPage();
  goto(Number(location.hash.match(/^#page-(\d+)$/)?.[1]) || 1);
  showState();
})();
