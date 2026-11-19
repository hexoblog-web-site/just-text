/**
 * popup.js —— 工具栏弹出面板
 * 读取当前标签页选区的纯文本、调整清洗选项、复制 / 下载 / 原位净化。
 * 同时兼容 MV2 / MV3：优先 declarative content script，缺失时按需注入。
 *
 * 默认开启「点图标自动复制」：打开面板即完成一次纯文本复制，
 * 不必再去右键菜单里找按钮；面板仍可继续编辑、下载、调选项。
 */
(function () {
  'use strict';

  var PT = window.PureText;
  var $ = function (id) { return document.getElementById(id); };
  var options = PT.mergeOptions({});
  var uiSettings = { autoCopy: true, floatingButton: true };
  var currentTabId = null;
  var toastTimer = null;
  var renderToken = 0;

  /* ---------------- UI 小工具 ---------------- */

  function setStatus(message, kind) {
    var el = $('status');
    el.textContent = message;
    el.className = 'status' + (kind ? ' ' + kind : '');
    $('badge').textContent = kind === 'error' ? '失败' : kind === 'warn' ? '提示' : '就绪';
  }

  // 面板高 588px、flex 布局：文本框自动吃掉剩余空间，展开选项时自动收缩，
  // 不需要 JS 算高度，也就不会把总高撑过弹窗上限而产生外层滚动条
  function setText(value) {
    var el = $('text');
    el.value = value || '';
    el.scrollTop = 0;
  }

  function toast(message, isError) {
    var el = $('toast');
    el.textContent = message;
    el.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 2200);
  }

  function statsLine(stats) {
    if (!stats) return '文本来自上次提取结果';
    var parts = [stats.chars + ' 字', stats.lines + ' 行', stats.paragraphs + ' 段'];
    if (stats.widthFixed) parts.push('规范 ' + stats.widthFixed + ' 处');
    if (stats.images) parts.push('图片 ' + stats.images);
    if (stats.links) parts.push('链接 ' + stats.links);
    if (stats.headings) parts.push('标题 ' + stats.headings);
    if (stats.tables) parts.push('表格 ' + stats.tables);
    if (stats.removedTags) parts.push('清除节点 ' + stats.removedTags);
    return parts.join(' · ');
  }

  function render(result, cached, autoCopy) {
    var token = ++renderToken;
    setText(result.text || '');
    $('stats').textContent = statsLine(result.stats);
    if (autoCopy && uiSettings.autoCopy && !cached && result.text) {
      setStatus('正在复制…');
      copyFromPopup(result.text, true).then(function (ok) {
        if (token !== renderToken) return;
        setStatus(
          ok ? '已自动复制 · ' + result.text.length + ' 字（下方可继续编辑）'
             : '已提取 · ' + result.text.length + ' 字，但自动复制被浏览器拦截，请点「复制纯文本」',
          ok ? 'ok' : 'warn'
        );
      });
    } else if (cached) {
      setStatus('当前没有新选区，显示上次提取的文本', 'warn');
    } else {
      setStatus('已提取 · ' + (result.text ? result.text.length + ' 字' : '无内容'), 'ok');
    }
  }

  /* ---------------- 清洗选项 ---------------- */

  function syncOptionsUI() {
    var nodes = document.querySelectorAll('[data-opt]');
    Array.prototype.forEach.call(nodes, function (el) {
      var key = el.getAttribute('data-opt');
      el.checked = key === 'blankLine' ? options.maxBlankLines > 0 : !!options[key];
    });
    var sel = $('widthMode');
    if (sel) sel.value = options.widthMode || 'smart';
  }

  function loadOptions(done) {
    try {
      chrome.storage.local.get({ pt_options: null }, function (res) {
        options = PT.mergeOptions(res && res.pt_options);
        syncOptionsUI();
        if (done) done();
      });
    } catch (e) {
      options = PT.mergeOptions({});
      syncOptionsUI();
      if (done) done();
    }
  }

  function saveOptions() {
    try { chrome.storage.local.set({ pt_options: options }); } catch (e) { /* ignore */ }
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-opt]'), function (el) {
    el.addEventListener('change', function () {
      var key = el.getAttribute('data-opt');
      if (key === 'blankLine') {
        options.maxBlankLines = el.checked ? 1 : 0;
        options.collapseBlankLines = true;
      } else {
        options[key] = el.checked;
      }
      saveOptions();
      refresh(true, false);
    });
  });

  $('widthMode').addEventListener('change', function () {
    options.widthMode = this.value;
    saveOptions();
    refresh(true, false);
  });

  /* 点图标自动复制、页面浮动图标为固定默认行为，不提供开关 */

  /* ---------------- GitHub 更新检查 ---------------- */

  function currentVersion() {
    try { return chrome.runtime.getManifest().version || ''; } catch (e) { return ''; }
  }

  var pendingUpdate = false;

  function appendLink(el, href, text) {
    var a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = text;
    el.appendChild(a);
  }

  function setUpdateButton(label, enabled) {
    var btn = $('update-check');
    btn.textContent = label;
    btn.disabled = enabled === false;
  }

  function showUpdate(res) {
    var el = $('update-status');
    el.textContent = '';
    el.className = '';
    pendingUpdate = false;

    if (!res || !res.ok) {
      setUpdateButton('检查更新');
      el.textContent = (res && res.message) || '暂时无法检查更新';
      if (res && (res.error === 'no-tags' || res.error === 'http404')) {
        el.textContent += ' · ';
        appendLink(el, 'https://github.com/hexoblog-web-site/just-text/releases', '去创建版本');
      }
      return;
    }
    if (res.hasUpdate) {
      pendingUpdate = true;
      setUpdateButton('一键更新');
      el.className = 'new';
      el.textContent = '发现新版本 ' + res.latest + '，点右侧「一键更新」';
    } else {
      setUpdateButton('检查更新');
      el.textContent = '已是最新版本' + (res.cached ? '（缓存）' : '') +
        ' · v' + (res.latest || res.current || currentVersion());
    }
  }

  function checkUpdate(force) {
    var btn = $('update-check');
    btn.disabled = true;
    $('update-status').textContent = '正在查询 GitHub…';
    try {
      chrome.runtime.sendMessage({ type: 'PT_CHECK_UPDATE', force: !!force }, function (res) {
        btn.disabled = false;
        if (chrome.runtime.lastError) {
          void chrome.runtime.lastError.message;
          $('update-status').textContent = '检查失败：后台未响应';
          return;
        }
        showUpdate(res);
      });
    } catch (e) {
      btn.disabled = false;
      $('update-status').textContent = '检查失败：无法连接后台';
    }
  }

  /** 一键更新：先让内核自己更新（可静默装好），不行再退回下载 CRX */
  function applyUpdate() {
    var btn = $('update-check');
    var el = $('update-status');
    btn.disabled = true;
    el.className = '';
    el.textContent = '正在请求浏览器更新…';
    var fellBack = false;
    var timer = setTimeout(fallback, 4000); // 内核不回调时别把按钮卡死

    function fallback() {
      if (fellBack) return;
      fellBack = true;
      clearTimeout(timer);
      downloadUpdate();
    }

    try {
      chrome.runtime.sendMessage({ type: 'PT_NATIVE_UPDATE' }, function (res) {
        var failed = false;
        try { failed = !!chrome.runtime.lastError; } catch (e) { failed = true; }
        if (!failed && res && res.ok && res.status === 'update_available') {
          if (timer) clearTimeout(timer);
          fellBack = true;
          btn.disabled = false;
          pendingUpdate = false;
          setUpdateButton('检查更新');
          el.className = 'new';
          el.textContent = '浏览器已在后台下载新版本，装好后自动生效';
          return;
        }
        fallback();
      });
    } catch (e) {
      fallback();
    }
  }

  function downloadUpdate() {
    var btn = $('update-check');
    var el = $('update-status');
    btn.disabled = true;
    el.className = '';
    el.textContent = '正在下载新版本…';
    try {
      chrome.runtime.sendMessage({ type: 'PT_UPDATE_APPLY' }, function (res) {
        btn.disabled = false;
        if (chrome.runtime.lastError) {
          void chrome.runtime.lastError.message;
          el.textContent = '更新失败：后台未响应';
          return;
        }
        if (res && res.ok && res.action === 'downloaded') {
          pendingUpdate = false;
          setUpdateButton('检查更新');
          el.className = 'new';
          el.textContent = '已下载 ' + res.filename +
            '，若没弹出安装提示，到下载文件夹把它拖进扩展页即可';
          return;
        }
        if (res && res.ok && res.action === 'latest') {
          pendingUpdate = false;
          setUpdateButton('检查更新');
          el.textContent = '已是最新版本 · v' + (res.latest || currentVersion());
          return;
        }
        el.textContent = (res && res.message) || '自动更新失败';
        if (res && res.url) {
          el.textContent += ' · ';
          appendLink(el, res.url, '打开发布页');
        }
      });
    } catch (e) {
      btn.disabled = false;
      el.textContent = '更新失败：无法连接后台';
    }
  }

  $('update-check').addEventListener('click', function () {
    if (pendingUpdate) applyUpdate();
    else checkUpdate(true);
  });

  /* ---------------- 与页面通信 ---------------- */

  function send(tabId, message, done) {
    try {
      chrome.tabs.sendMessage(tabId, message, function (response) {
        if (chrome.runtime.lastError) void chrome.runtime.lastError.message;
        done(response || null);
      });
    } catch (e) {
      done(null);
    }
  }

  function injectScripts(tabId, done) {
    if (chrome.scripting && chrome.scripting.executeScript) {
      // Manifest V3
      chrome.scripting.executeScript(
        { target: { tabId: tabId }, files: ['purify.js', 'content.js'] },
        function () {
          if (chrome.runtime.lastError) void chrome.runtime.lastError.message;
          done();
        }
      );
    } else if (chrome.tabs.executeScript) {
      // Manifest V2
      chrome.tabs.executeScript(tabId, { file: 'purify.js' }, function () {
        chrome.tabs.executeScript(tabId, { file: 'content.js' }, function () {
          if (chrome.runtime.lastError) void chrome.runtime.lastError.message;
          done();
        });
      });
    } else {
      done();
    }
  }

  function fallbackToCache(reason) {
    try {
      chrome.storage.local.get({ pt_last: '' }, function (res) {
        if (res && res.pt_last) {
          render({ text: res.pt_last, stats: null }, true, false);
        } else {
          setText('');
          $('stats').textContent = '—';
          setStatus(reason, 'error');
        }
      });
    } catch (e) {
      setStatus(reason, 'error');
    }
  }

  function read(tabId, autoCopy) {
    send(tabId, { type: 'PT_GET', options: options }, function (res) {
      if (res && res.ok && res.text) {
        render(res, false, autoCopy);
      } else if (res && res.text && res.text.trim()) {
        render(res, true, false);
      } else {
        fallbackToCache('请先在网页中选中一段文字，再打开面板');
      }
    });
  }

  function refresh(allowInject, autoCopy) {
    setStatus('正在读取网页选区…');
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || tab.id === undefined) {
        fallbackToCache('无法访问当前标签页');
        return;
      }
      currentTabId = tab.id;
      var url = tab.url || '';
      if (/^(chrome|sogou|edge|about|devtools|chrome-extension|extension):/i.test(url)) {
        setStatus('浏览器内部页面不支持内容脚本，请到普通网页使用', 'error');
        setText('');
        $('stats').textContent = '—';
        return;
      }
      send(tab.id, { type: 'PT_PING' }, function (ping) {
        if (ping && ping.ok) {
          read(tab.id, autoCopy);
        } else if (allowInject !== false) {
          // 安装扩展前就已打开的标签页没有注入脚本，按需补注入
          injectScripts(tab.id, function () { read(tab.id, autoCopy); });
        } else {
          read(tab.id, autoCopy);
        }
      });
    });
  }

  /* ---------------- 按钮 ---------------- */

  function copyFromPopup(text, silent) {
    if (!text) {
      if (!silent) toast('没有可复制的文本', true);
      return Promise.resolve(false);
    }
    function finish(ok) {
      if (!silent) {
        toast(ok ? '已复制纯文本 · ' + text.length + ' 字' : '复制失败，请手动全选复制', !ok);
      }
      return ok;
    }
    function legacy() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      return finish(ok);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        return navigator.clipboard.writeText(text).then(
          function () { return finish(true); },
          legacy
        );
      } catch (e) {
        return Promise.resolve(legacy());
      }
    }
    return Promise.resolve(legacy());
  }

  $('copy').addEventListener('click', function () { copyFromPopup($('text').value); });

  $('download').addEventListener('click', function () {
    var text = $('text').value;
    if (!text) { toast('没有可导出的文本', true); return; }
    PT.downloadText(text);
    toast('已导出 .txt');
  });

  $('reload').addEventListener('click', function () { refresh(false, false); });

  $('purify').addEventListener('click', function () {
    var text = $('text').value;
    if (!text.trim()) { toast('没有可净化的文本', true); return; }
    if (currentTabId === null) { toast('无法访问当前标签页', true); return; }
    send(currentTabId,
      { type: 'PT_PURIFY', options: options, text: text },
      function (res) {
        var p = res && res.purify;
        if (p && p.ok) {
          toast('已原位净化为 ' + p.count + ' 段（刷新可还原）');
          setStatus('已在页面中替换为纯文本，刷新网页即可恢复', 'ok');
        } else {
          var map = {
            empty: '没有可写入的文本',
            'no-range': '页面选区已失效，请重新选中',
            editable: '输入框 / 可编辑区域不支持',
            'dom-error': '页面结构不允许替换'
          };
          toast('净化失败：' + (map[p && p.reason] || '页面未响应'), true);
        }
      });
  });

  /* ---------------- 启动 ---------------- */

  loadOptions(function () { refresh(true, true); });
  $('update-status').textContent = '当前 v' + currentVersion();
  checkUpdate(false);
})();
