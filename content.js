/**
 * content.js —— 页面侧执行
 * 负责：读取/缓存选区、清洗为纯文本、写剪贴板、页面浮层、原位净化、提示。
 * 所有 UI 都放在 Shadow DOM 里，不会污染或继承宿主页面样式。
 */
(function () {
  'use strict';
  if (window.__ptContentLoaded) return;
  window.__ptContentLoaded = true;

  var PT = window.PureText;
  if (!PT || !chrome || !chrome.runtime || !chrome.runtime.onMessage) return;

  var cachedOptions = PT.mergeOptions({});
  var uiSettings = { autoCopy: true, floatingButton: true };
  var cachedRange = null;
  var panelHost = null;
  var toastHost = null;
  var fabHost = null;
  var fabHiddenThisPage = false;
  var toastTimer = null;
  var selectionTimer = null;

  /* ---------------- 配置 ---------------- */

  try {
    chrome.storage.local.get({ pt_options: null, pt_ui: null }, function (res) {
      if (res && res.pt_options) cachedOptions = PT.mergeOptions(res.pt_options);
      if (res && res.pt_ui && typeof res.pt_ui.floatingButton === 'boolean') {
        uiSettings.floatingButton = res.pt_ui.floatingButton;
      }
      syncFab();
    });
  } catch (e) { /* 存储不可用时用默认值 */ }

  try {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local') return;
      if (changes.pt_options) cachedOptions = PT.mergeOptions(changes.pt_options.newValue);
      if (changes.pt_ui) {
        var v = changes.pt_ui.newValue;
        uiSettings.floatingButton = !(v && v.floatingButton === false);
        syncFab();
      }
    });
  } catch (e) { /* ignore */ }

  // 存储不可访问时的兜底：仍显示常驻图标
  setTimeout(syncFab, 800);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncFab, { once: true });
  }

  // 首次进入页面时明确告知入口位置，避免用户找不到浮标（每个标签页只提示一次）
  try {
    if (!sessionStorage.getItem('pt_ready_shown')) {
      sessionStorage.setItem('pt_ready_shown', '1');
      setTimeout(function () {
        showToast('只要文字已就绪 · 浮标在页面右下角', 'ok');
      }, 900);
    }
  } catch (e) { /* 无痕模式或禁用存储时静默跳过 */ }

  function saveLast(text) {
    if (!text) return;
    try { chrome.storage.local.set({ pt_last: text }); } catch (e) { /* ignore */ }
  }

  /* ---------------- 选区 ---------------- */

  function rememberSelection() {
    try {
      var sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed && sel.toString().trim()) {
        cachedRange = sel.getRangeAt(0).cloneRange();
      }
    } catch (e) { /* ignore */ }
    updateFabState();
  }

  document.addEventListener('selectionchange', function () {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(rememberSelection, 120);
  }, { passive: true });
  setTimeout(rememberSelection, 300);

  function getLiveRange() {
    try {
      var sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed && sel.toString().trim()) {
        return sel.getRangeAt(0);
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function getRange() {
    return getLiveRange() || cachedRange;
  }

  function extract(opts) {
    var range = getRange();
    if (!range) {
      return { ok: false, reason: 'no-selection', text: '', stats: null };
    }
    try {
      var res = PT.extractFromRange(range, opts);
      return { ok: !!res.text.trim(), reason: res.text.trim() ? '' : 'empty', text: res.text, stats: res.stats };
    } catch (e) {
      return { ok: false, reason: 'extract-error', message: String(e), text: '', stats: null };
    }
  }

  /* ---------------- 剪贴板 ---------------- */

  function restoreSelection() {
    if (!cachedRange) return;
    try {
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(cachedRange);
    } catch (e) { /* ignore */ }
  }

  function legacyCopy(text) {
    var ta = null;
    try {
      ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:-99999px;opacity:0;pointer-events:none;';
      (document.body || document.documentElement).appendChild(ta);
      ta.focus();
      ta.select();
      return document.execCommand('copy');
    } catch (e) {
      return false;
    } finally {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
    }
  }

  function copyText(text) {
    rememberSelection();
    return new Promise(function (resolve) {
      function done(ok) { restoreSelection(); resolve(!!ok); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          function () { done(true); },
          function () { done(legacyCopy(text)); }
        );
      } else {
        done(legacyCopy(text));
      }
    });
  }

  /* ---------------- Toast ---------------- */

  var TOAST_CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '.box{opacity:0;transform:translateY(-8px);transition:opacity .18s,transform .18s;',
    'background:#18233a;color:#fff;padding:9px 16px;border-radius:10px;',
    'font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;',
    'box-shadow:0 8px 24px rgba(15,23,42,.24);white-space:nowrap;pointer-events:none}',
    '.box.show{opacity:1;transform:translateY(0)}',
    '.box.err{background:#b42318}'
  ].join('');

  function toastRoot() {
    if (toastHost && toastHost.isConnected && toastHost.shadowRoot) return toastHost.shadowRoot;
    toastHost = document.createElement('div');
    toastHost.id = 'pt-toast-host';
    toastHost.style.cssText = 'position:fixed;z-index:2147483647;top:16px;left:50%;transform:translateX(-50%);pointer-events:none;';
    var sr = toastHost.attachShadow({ mode: 'open' });
    sr.innerHTML = '<style>' + TOAST_CSS + '</style><div id="box" class="box"></div>';
    (document.body || document.documentElement).appendChild(toastHost);
    return sr;
  }

  function showToast(message, kind) {
    try {
      var sr = toastRoot();
      var box = sr.getElementById('box');
      box.textContent = message;
      box.className = 'box show' + (kind === 'error' ? ' err' : '');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { box.className = 'box'; }, 2600);
    } catch (e) { /* 极少数页面禁用了 shadow DOM */ }
  }

  /* ---------------- 常驻浮动图标 ---------------- */

  var FAB_CSS = [
    '*{box-sizing:border-box}',
    '.wrap{position:fixed;right:18px;bottom:18px;display:flex;align-items:center;gap:8px;',
    'pointer-events:none;',
    'font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}',
    '.fab{width:52px;height:52px;padding:0;border:0;border-radius:50%;cursor:pointer;',
    'background:linear-gradient(135deg,#4f6bff,#7c4dff);color:#fff;',
    'font:700 21px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;',
    'box-shadow:0 6px 18px rgba(79,107,255,.45);opacity:1;pointer-events:auto;',
    'transition:opacity .18s,transform .18s,box-shadow .18s}',
    '.fab:hover{transform:translateY(-2px);box-shadow:0 9px 24px rgba(79,107,255,.6)}',
    '.wrap.active .fab{transform:scale(1.06)}',
    '.label{padding:7px 11px;border-radius:8px;background:#fff;color:#4f46b8;',
    'border:1px solid #d8dcf5;font-size:12px;font-weight:600;white-space:nowrap;',
    'opacity:1;transform:translateX(0);pointer-events:none;',
    'box-shadow:0 4px 14px rgba(15,23,42,.14)}',
    '.hide{position:absolute;top:-7px;right:-7px;width:22px;height:22px;padding:0;',
    'border:1px solid #d8dcf5;border-radius:50%;background:#fff;color:#667085;cursor:pointer;',
    'font:14px/18px Arial,sans-serif;text-align:center;opacity:1;pointer-events:auto;',
    'box-shadow:0 2px 8px rgba(15,23,42,.22)}'
  ].join('');

  function createFab() {
    try {
      if (fabHost && fabHost.isConnected && fabHost.shadowRoot) return fabHost.shadowRoot;
      if (!document.body && !document.documentElement) return null;

      var host = document.createElement('div');
      host.id = 'pt-fab-host';
      host.style.cssText =
        'position:fixed;right:0;bottom:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483646;';
      var sr = host.attachShadow({ mode: 'open' });
      sr.innerHTML =
        '<style>' + FAB_CSS + '</style>' +
        '<div class="wrap" id="wrap">' +
        '  <span class="label">只要文字 · 点一下复制纯文本</span>' +
        '  <button class="fab" id="fab" type="button" title="把选中内容复制为纯文本">T</button>' +
        '  <button class="hide" id="hide" type="button" title="本页隐藏此图标">×</button>' +
        '</div>';
      (document.body || document.documentElement).appendChild(host);
      fabHost = host;

      sr.getElementById('fab').addEventListener('click', function () {
        var res = extract(cachedOptions);
        if (!res.ok) { showToast('请先选中网页中的文字', 'error'); return; }
        saveLast(res.text);
        copyText(res.text).then(function (ok) {
          showToast(
            ok ? '已复制纯文本 · ' + res.stats.chars + ' 字'
               : '复制受限，请点工具栏图标打开面板手动复制',
            ok ? 'ok' : 'error'
          );
        });
      });
      sr.getElementById('hide').addEventListener('click', function () {
        fabHiddenThisPage = true;
        syncFab();
        showToast('本页已隐藏图标，可在扩展面板重新开启');
      });
      return sr;
    } catch (e) {
      // 极少数页面禁用 Shadow DOM / 拒绝挂载节点：静默降级，不影响复制主流程
      fabHost = null;
      return null;
    }
  }

  function updateFabState(sr) {
    if (!fabHost || !fabHost.shadowRoot) return;
    var root = sr || fabHost.shadowRoot;
    var wrap = root.getElementById('wrap');
    if (!wrap) return;
    wrap.className = getLiveRange() ? 'wrap active' : 'wrap';
  }

  function syncFab() {
    try {
      if (!uiSettings.floatingButton || fabHiddenThisPage) {
        if (fabHost) fabHost.style.display = 'none';
        return;
      }
      if (document.readyState === 'loading') return;
      var sr = createFab();
      if (!sr) return;
      fabHost.style.display = '';
      updateFabState(sr);
    } catch (e) { /* 浮标异常不影响复制主流程 */ }
  }

  /* ---------------- 页面浮层 ---------------- */

  var PANEL_CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '.card{position:fixed;top:18px;right:18px;width:460px;max-width:calc(100vw - 36px);',
    'max-height:78vh;display:flex;flex-direction:column;background:#fff;',
    'border:1px solid #e3e8f0;border-radius:14px;overflow:hidden;',
    'box-shadow:0 18px 48px rgba(23,38,77,.18),0 2px 8px rgba(23,38,77,.08);',
    'font:13px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;',
    'color:#1f2937;z-index:2147483647}',
    '.head{display:flex;align-items:center;gap:10px;padding:12px 14px;',
    'background:linear-gradient(100deg,#4f6bff,#7c4dff);color:#fff;flex:none}',
    '.dot{width:22px;height:22px;border-radius:7px;background:rgba(255,255,255,.22);',
    'display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700}',
    '.title{font-size:14px;font-weight:600;letter-spacing:.2px;flex:1}',
    '.close{width:26px;height:26px;border:0;border-radius:7px;background:rgba(255,255,255,.16);',
    'color:#fff;font-size:17px;line-height:1;cursor:pointer}',
    '.close:hover{background:rgba(255,255,255,.32)}',
    '.meta{padding:9px 14px;background:#f7f9fd;border-bottom:1px solid #eef1f7;',
    'color:#5b6b8c;font-size:12px;flex:none}',
    'textarea{flex:1;min-height:210px;margin:0;padding:14px;border:0;outline:none;resize:vertical;',
    'background:#fff;color:#1f2937;font:13px/1.8 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",monospace;',
    'white-space:pre-wrap;word-break:break-word}',
    '.foot{display:flex;flex-wrap:wrap;gap:8px;padding:11px 14px;background:#fafbfe;',
    'border-top:1px solid #eef1f7;flex:none}',
    'button{font:12px/1 inherit;font-family:inherit;padding:8px 13px;border-radius:8px;cursor:pointer;',
    'border:1px solid #dde3ee;background:#fff;color:#374151}',
    'button:hover{border-color:#9db2e8;background:#f2f5ff}',
    'button.primary{background:#4f6bff;border-color:#4f6bff;color:#fff;font-weight:600}',
    'button.primary:hover{background:#3f57e6}',
    '.tip{padding:0 14px 10px;background:#fafbfe;color:#98a2b3;font-size:11px;flex:none}'
  ].join('');

  function statsLine(stats) {
    if (!stats) return '还没有读到内容';
    var parts = [stats.chars + ' 字', stats.lines + ' 行', stats.paragraphs + ' 段'];
    if (stats.images) parts.push('去图片 ' + stats.images);
    if (stats.links) parts.push('去链接 ' + stats.links);
    if (stats.headings) parts.push('标题 ' + stats.headings);
    if (stats.removedTags) parts.push('清节点 ' + stats.removedTags);
    return parts.join(' · ');
  }

  function panelRoot() {
    if (panelHost && panelHost.isConnected && panelHost.shadowRoot) return panelHost.shadowRoot;
    panelHost = document.createElement('div');
    panelHost.id = 'pt-panel-host';
    var sr = panelHost.attachShadow({ mode: 'open' });
    sr.innerHTML =
      '<style>' + PANEL_CSS + '</style>' +
      '<div class="card" id="card">' +
      '  <div class="head"><span class="dot">T</span>' +
      '    <span class="title">Just Text · 只要文字</span>' +
      '    <button class="close" id="close" title="关闭 (Esc)">×</button></div>' +
      '  <div class="meta" id="meta"></div>' +
      '  <textarea id="text" spellcheck="false" placeholder="先在网页中选中一段文字……"></textarea>' +
      '  <div class="foot">' +
      '    <button class="primary" id="copy">复制纯文本</button>' +
      '    <button id="download">下载 .txt</button>' +
      '    <button id="purify">原位净化</button>' +
      '    <button id="reload">重新读取选区</button>' +
      '  </div>' +
      '  <div class="tip">文本可直接编辑 · 原位净化只改变当前页面的显示，刷新即恢复</div>' +
      '</div>';
    (document.body || document.documentElement).appendChild(panelHost);

    var text = sr.getElementById('text');
    var meta = sr.getElementById('meta');
    var card = sr.getElementById('card');
    var currentOptions = cachedOptions;

    sr.getElementById('close').addEventListener('click', function () { card.style.display = 'none'; });
    sr.getElementById('copy').addEventListener('click', function () {
      copyText(text.value).then(function (ok) {
        showToast(ok ? '已复制纯文本 · ' + text.value.length + ' 字' : '复制受限，请手动全选复制', ok ? 'ok' : 'error');
      });
    });
    sr.getElementById('download').addEventListener('click', function () {
      PT.downloadText(text.value);
      showToast('已导出 .txt');
    });
    sr.getElementById('purify').addEventListener('click', function () {
      var res = purifyInPlace(text.value);
      if (res.ok) {
        card.style.display = 'none';
        showToast('已原位净化为 ' + res.count + ' 段纯文本（刷新可还原）');
      } else {
        showToast('原位净化失败：' + purifyReason(res.reason), 'error');
      }
    });
    sr.getElementById('reload').addEventListener('click', function () {
      var res = extract(currentOptions);
      text.value = res.text;
      meta.textContent = res.ok ? statsLine(res.stats) : '未选中文字，或当前页面不支持读取选区';
    });

    sr.__ptSetOptions = function (opts) { currentOptions = opts; };
    return sr;
  }

  function openPanel(result, opts) {
    var sr = panelRoot();
    if (sr.__ptSetOptions) sr.__ptSetOptions(opts);
    sr.getElementById('text').value = result.text;
    sr.getElementById('meta').textContent = result.ok
      ? statsLine(result.stats)
      : '未选中文字，或当前页面不支持读取选区';
    sr.getElementById('card').style.display = 'flex';
    try { sr.getElementById('text').focus(); } catch (e) { /* ignore */ }
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !panelHost || !panelHost.shadowRoot) return;
    var card = panelHost.shadowRoot.getElementById('card');
    if (card && card.style.display !== 'none') {
      card.style.display = 'none';
      e.stopPropagation();
    }
  }, true);

  /* ---------------- 原位净化 ---------------- */

  function purifyReason(reason) {
    var map = {
      empty: '没有可写入的文本',
      'no-range': '选区已失效，请重新选中',
      editable: '输入框 / 可编辑区域不支持该操作',
      'dom-error': '页面结构不允许替换'
    };
    return map[reason] || '未知原因';
  }

  function purifyInPlace(text) {
    if (!text || !text.trim()) return { ok: false, reason: 'empty' };
    var range = getRange();
    if (!range) return { ok: false, reason: 'no-range' };

    try {
      var anchor = range.commonAncestorContainer;
      var el = anchor.nodeType === 1 ? anchor : anchor.parentElement;
      if (el && el.closest && el.closest('input,textarea,[contenteditable="true"],[contenteditable=""]')) {
        return { ok: false, reason: 'editable' };
      }
    } catch (e) { /* ignore */ }

    try {
      var frag = document.createDocumentFragment();
      var nodes = [];
      text.split(/\n+/).forEach(function (line) {
        var value = line.trim();
        if (!value) return;
        var p = document.createElement('p');
        p.setAttribute('data-pt-purified', '1');
        p.style.cssText = 'margin:0 0 .8em;line-height:1.75;font:inherit;color:inherit;' +
          'background-color:#fff3b0;transition:background-color .6s;';
        p.textContent = value;
        frag.appendChild(p);
        nodes.push(p);
      });
      if (!nodes.length) return { ok: false, reason: 'empty' };

      range.deleteContents();
      range.insertNode(frag);
      cachedRange = null;
      setTimeout(function () {
        nodes.forEach(function (p) { p.style.backgroundColor = 'transparent'; });
      }, 1400);
      return { ok: true, count: nodes.length };
    } catch (e) {
      return { ok: false, reason: 'dom-error', message: String(e) };
    }
  }

  /* ---------------- 消息入口 ---------------- */

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !msg.type) return;
    var opts = PT.mergeOptions(msg.options || cachedOptions);

    switch (msg.type) {
      case 'PT_PING':
        sendResponse({ ok: true });
        return false;

      case 'PT_GET': {
        var got = extract(opts);
        if (got.text) saveLast(got.text);
        sendResponse(got);
        return false;
      }

      case 'PT_COPY': {
        var copied = extract(opts);
        if (!copied.ok) {
          showToast('请先选中网页中的文字', 'error');
          sendResponse(Object.assign({}, copied, { copied: false }));
          return false;
        }
        saveLast(copied.text);
        copyText(copied.text).then(function (ok) {
          showToast(
            ok ? '已复制纯文本 · ' + copied.stats.chars + ' 字'
               : '复制受限，请点工具栏图标打开面板手动复制',
            ok ? 'ok' : 'error'
          );
          sendResponse(Object.assign({}, copied, { copied: ok }));
        });
        return true; // 异步 sendResponse
      }

      case 'PT_PANEL': {
        var shown = extract(opts);
        saveLast(shown.text);
        openPanel(shown, opts);
        sendResponse(shown);
        return false;
      }

      case 'PT_PURIFY': {
        var base = extract(opts);
        var text = typeof msg.text === 'string' && msg.text.trim() ? msg.text : base.text;
        var res = purifyInPlace(text);
        if (res.ok) showToast('已原位净化为 ' + res.count + ' 段纯文本（刷新可还原）');
        else showToast('原位净化失败：' + purifyReason(res.reason), 'error');
        sendResponse(Object.assign({}, base, { purify: res }));
        return false;
      }

      case 'PT_TOAST':
        showToast(String(msg.message || ''), msg.kind);
        sendResponse({ ok: true });
        return false;

      default:
        return false;
    }
  });
})();
