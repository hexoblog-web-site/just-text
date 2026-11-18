/**
 * background.js
 * 同时兼容 Manifest V3 (service_worker / chrome.action) 与
 * Manifest V2 (后台页 / chrome.browserAction)，用于搜狗浏览器不同内核版本。
 *
 * 职责：创建右键菜单、响应快捷键、把指令转发给当前标签页的 content script。
 * 剪贴板与 DOM 操作全部在 content script 中完成，后台不触碰页面。
 */
(function () {
  'use strict';

  var MENU_ROOT = 'pt-root';
  var MENU_COPY = 'pt-copy';
  var MENU_PANEL = 'pt-panel';
  var MENU_PURIFY = 'pt-purify';

  var MENU_MESSAGE = {};
  MENU_MESSAGE[MENU_COPY] = 'PT_COPY';
  MENU_MESSAGE[MENU_PANEL] = 'PT_PANEL';
  MENU_MESSAGE[MENU_PURIFY] = 'PT_PURIFY';

  function swallowError() {
    // 读取 lastError 可避免 "Unchecked runtime.lastError" 告警
    if (chrome.runtime && chrome.runtime.lastError) {
      void chrome.runtime.lastError.message;
    }
  }

  function sendToTab(tabId, message) {
    if (tabId === undefined || tabId === null) return;
    try {
      chrome.tabs.sendMessage(tabId, message, function () {
        swallowError();
      });
    } catch (e) {
      // chrome:// 、扩展页等禁止注入的页面，忽略即可
    }
  }

  /**
   * 幂等创建右键菜单：不先 removeAll，避免 service worker 被右键点击唤醒时
   * 把正在使用的菜单清空导致竞态；重复 id 的错误由 swallowError 吞掉。
   * MV2 事件后台页每次唤醒也会走这里，正好兜住菜单未持久化的旧内核。
   */
  function ensureMenus() {
    if (!chrome.contextMenus || !chrome.contextMenus.create) return;
    var ctx = ['selection'];
    [
      { id: MENU_ROOT, title: '只保留文本', contexts: ctx },
      { id: MENU_COPY, parentId: MENU_ROOT, title: '复制为纯文本', contexts: ctx },
      { id: MENU_PANEL, parentId: MENU_ROOT, title: '打开纯文本面板', contexts: ctx },
      { id: MENU_PURIFY, parentId: MENU_ROOT, title: '在页面里原位净化', contexts: ctx }
    ].forEach(function (item) {
      chrome.contextMenus.create(item, swallowError);
    });
  }

  if (chrome.runtime.onInstalled) {
    chrome.runtime.onInstalled.addListener(ensureMenus);
  }
  if (chrome.runtime.onStartup) {
    chrome.runtime.onStartup.addListener(ensureMenus);
  }
  // MV2 事件后台页每次唤醒都会执行顶层；MV3 service worker 亦然。
  ensureMenus();

  if (chrome.contextMenus && chrome.contextMenus.onClicked) {
    chrome.contextMenus.onClicked.addListener(function (info, tab) {
      var type = MENU_MESSAGE[info.menuItemId];
      if (!type || !tab) return;
      sendToTab(tab.id, { type: type, source: 'contextMenu' });
    });
  }

  if (chrome.commands && chrome.commands.onCommand) {
    chrome.commands.onCommand.addListener(function (command) {
      var type = command === 'pt-copy' ? 'PT_COPY' : command === 'pt-panel' ? 'PT_PANEL' : null;
      if (!type) return;
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (tabs && tabs[0]) sendToTab(tabs[0].id, { type: type, source: 'shortcut' });
      });
    });
  }

  // 兜底：若某天去掉 default_popup，点图标直接打开页面内面板。
  // 当前 MV3/MV2 都配置了 popup，有 popup 时此事件不会触发，无副作用。
  var action = chrome.action || chrome.browserAction;
  if (action && action.onClicked) {
    action.onClicked.addListener(function (tab) {
      if (tab && tab.id !== undefined) {
        sendToTab(tab.id, { type: 'PT_PANEL', source: 'action' });
      }
    });
  }

  /* ---------------- GitHub 更新检查 ----------------
   * 只读取公开 Releases API，不上传任何数据；结果缓存 6 小时，
   * 失败只提示不强打扰。文本处理本身依然完全离线。
   */
  var RELEASES_API = 'https://api.github.com/repos/hexoblog-web-site/just-text/releases/latest';
  var TAGS_API = 'https://api.github.com/repos/hexoblog-web-site/just-text/tags';
  var REPO_PAGE = 'https://github.com/hexoblog-web-site/just-text';
  // raw.githubusercontent.com 在部分网络（含本机实测）不可达，改造 jsDelivr CDN：
  // 它按扩展名返回正确 MIME（.xml => text/xml），是浏览器自托管更新能接受的前提。
  var CDN_BASE = 'https://cdn.jsdelivr.net/gh/hexoblog-web-site/just-text@main';
  var UPDATE_MANIFEST = CDN_BASE + '/updates.xml';
  var CRX_URL = CDN_BASE + '/updates/just-text.crx';
  var UPDATE_TTL = 6 * 60 * 60 * 1000;
  var ERROR_TTL = 10 * 60 * 1000;

  function httpGet(url, done) {
    var headers = { Accept: 'application/vnd.github+json' };
    try {
      if (typeof fetch === 'function') {
        fetch(url, { method: 'GET', headers: headers, cache: 'no-store' })
          .then(function (resp) {
            if (!resp || !resp.ok) {
              done(null, 'http' + (resp ? resp.status : '?'));
              return null;
            }
            return resp.text();
          })
          .then(function (text) {
            if (text === null || text === undefined) return;
            try { done(JSON.parse(text), null); } catch (e) { done(null, 'json'); }
          })
          .catch(function () { done(null, 'network'); });
        return;
      }
    } catch (e) { /* 老内核退回 XHR */ }

    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.setRequestHeader('Accept', headers.Accept);
      xhr.onload = function () {
        if (xhr.status < 200 || xhr.status >= 300) {
          done(null, 'http' + xhr.status);
          return;
        }
        try { done(JSON.parse(xhr.responseText), null); } catch (e) { done(null, 'json'); }
      };
      xhr.onerror = function () { done(null, 'network'); };
      xhr.send();
    } catch (e) {
      done(null, 'unsupported');
    }
  }

  /** 拉纯文本（更新清单是 XML，不能走 JSON 解析） */
  function httpGetText(url, done) {
    try {
      if (typeof fetch === 'function') {
        fetch(url, { method: 'GET', cache: 'no-store' })
          .then(function (resp) {
            if (!resp || !resp.ok) {
              done(null, 'http' + (resp ? resp.status : '?'));
              return null;
            }
            return resp.text();
          })
          .then(function (text) {
            if (text === null || text === undefined) return;
            done(text, null);
          })
          .catch(function () { done(null, 'network'); });
        return;
      }
    } catch (e) { /* 老内核退回 XHR */ }

    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.onload = function () {
        if (xhr.status < 200 || xhr.status >= 300) {
          done(null, 'http' + xhr.status);
          return;
        }
        done(xhr.responseText, null);
      };
      xhr.onerror = function () { done(null, 'network'); };
      xhr.send();
    } catch (e) {
      done(null, 'unsupported');
    }
  }

  function versionArray(v) {
    var m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i.exec(String(v || ''));
    return m
      ? [parseInt(m[1], 10) || 0, parseInt(m[2], 10) || 0, parseInt(m[3], 10) || 0]
      : [0, 0, 0];
  }

  function versionNewer(a, b) {
    var x = versionArray(a);
    var y = versionArray(b);
    for (var i = 0; i < 3; i++) {
      if (x[i] !== y[i]) return x[i] > y[i];
    }
    return false;
  }

  function handleUpdateCheck(force, reply) {
    var current = '';
    try { current = chrome.runtime.getManifest().version || ''; } catch (e) { /* ignore */ }
    var now = Date.now();

    function finish(res) {
      res.current = current;
      res.checkedAt = now;
      try {
        if (chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ pt_update: res }, swallowError);
        }
      } catch (e) { /* 存储不可用不影响本次结果 */ }
      reply(res);
    }

    // 最后一层兜底：直接读自托管更新清单（与浏览器自更新取的是同一个源）
    function fromManifest(reason) {
      httpGetText(UPDATE_MANIFEST, function (text, err) {
        if (err || !text) {
          finish({
            ok: false,
            error: reason || err || 'manifest',
            message: (reason === 'no-tags' || reason === 'http404')
              ? '仓库还没有发布版本'
              : '暂时无法检查更新'
          });
          return;
        }
        var m = /version\s*=\s*['"]([^'"]+)['"]/i.exec(text);
        if (!m) {
          finish({ ok: false, error: 'manifest-invalid', message: '更新清单格式异常' });
          return;
        }
        var latest = m[1];
        finish({
          ok: true,
          latest: latest,
          hasUpdate: versionNewer(latest, current),
          url: REPO_PAGE + '/releases',
          source: 'manifest',
          cached: false
        });
      });
    }

    function fromTags() {
      httpGet(TAGS_API, function (list, err) {
        if (err || !Array.isArray(list) || !list.length) {
          fromManifest(err || 'no-tags');
          return;
        }
        var tag = list[0].name || '';
        finish({
          ok: true,
          latest: tag,
          hasUpdate: versionNewer(tag, current),
          url: list[0].commit && list[0].commit.html_url
            ? list[0].commit.html_url
            : REPO_PAGE + '/tree/' + encodeURIComponent(tag),
          cached: false
        });
      });
    }

    function fromNetwork() {
      httpGet(RELEASES_API, function (data, err) {
        // 没发正式 Release 时退回 Git 标签，打一个 vX.Y.Z 标签即可生效
        if (err === 'http404') { fromTags(); return; }
        if (err || !data) {
          // API 被限流/网络不通时，改用更新清单里的版本号
          fromManifest(err || 'empty');
          return;
        }
        var tag = data.tag_name || data.name || '';
        finish({
          ok: true,
          latest: tag,
          hasUpdate: versionNewer(tag, current),
          url: data.html_url || REPO_PAGE + '/releases',
          cached: false
        });
      });
    }

    var canReadStorage = false;
    try {
      canReadStorage = !!(chrome.storage && chrome.storage.local && chrome.storage.local.get);
    } catch (e) { /* ignore */ }
    if (!canReadStorage) { fromNetwork(); return; }

    chrome.storage.local.get({ pt_update: null }, function (res) {
      var c = res && res.pt_update;
      var age = c && typeof c.checkedAt === 'number' ? now - c.checkedAt : Infinity;
      if (!force && c && age < (c.ok ? UPDATE_TTL : ERROR_TTL)) {
        c.cached = true;
        c.current = current;
        reply(c);
        return;
      }
      fromNetwork();
    });
  }

  /** 等下载真正完成再打开，避免把 404 的网页当成 CRX 交给浏览器 */
  function waitDownload(id, done) {
    var finished = false;
    var timer = null;

    function finish(ok, reason) {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      try {
        if (chrome.downloads.onChanged) {
          chrome.downloads.onChanged.removeListener(onChanged);
        }
      } catch (e) { /* ignore */ }
      done(ok, reason);
    }

    function onChanged(delta) {
      if (!delta || delta.id !== id || !delta.state) return;
      if (delta.state.current === 'complete') finish(true);
      else if (delta.state.current === 'interrupted') {
        finish(false, (delta.error && delta.error.current) || 'interrupted');
      }
    }

    if (chrome.downloads.onChanged) {
      chrome.downloads.onChanged.addListener(onChanged);
    }
    timer = setTimeout(function () { finish(false, 'timeout'); }, 30000);

    // 有些内核在监听器注册前就下载完了，补查一次当前状态
    try {
      chrome.downloads.search({ id: id }, function (items) {
        if (items && items[0] && items[0].state === 'complete') finish(true);
      });
    } catch (e) { /* ignore */ }
  }

  /**
   * 一键更新：检查 -> 下载新版 CRX -> 尝试直接调起浏览器的安装确认。
   * 浏览器安全策略不允许扩展静默替换自身，最后一步需要用户在
   * 「添加扩展程序」弹窗点一次确认；这是 Chromium 的硬限制。
   */
  function applyUpdate(reply) {
    handleUpdateCheck(true, function (res) {
      if (!res || !res.ok) {
        reply(res || { ok: false, message: '检查失败，请稍后重试' });
        return;
      }
      if (!res.hasUpdate) {
        reply({ ok: true, action: 'latest', latest: res.latest, current: res.current });
        return;
      }
      if (!chrome.downloads || !chrome.downloads.download) {
        reply({
          ok: false,
          message: '当前浏览器不支持自动下载，请到发布页手动更新',
          url: res.url
        });
        return;
      }
      var tag = String(res.latest || '').replace(/^v/i, '');
      var filename = 'just-text-' + (tag || 'latest') + '.crx';
      chrome.downloads.download({
        url: CRX_URL + '?v=' + encodeURIComponent(tag || String(Date.now())),
        filename: filename,
        conflictAction: 'overwrite',
        saveAs: false
      }, function (id) {
        if (chrome.runtime.lastError || !id) {
          swallowError();
          reply({
            ok: false,
            message: '下载失败，请到发布页手动下载 CRX',
            url: res.url
          });
          return;
        }
        waitDownload(id, function (ok, reason) {
          if (!ok) {
            reply({
              ok: false,
              message: '下载失败（' + (reason || '未知原因') + '），请到发布页手动下载',
              url: res.url
            });
            return;
          }
          // 尽量直接打开下载好的 CRX，触发浏览器的安装确认
          try {
            if (chrome.downloads.open) chrome.downloads.open(id);
            else if (chrome.downloads.show) chrome.downloads.show(id);
          } catch (e) { /* 用户可到下载文件夹手动拖入扩展页 */ }
          reply({
            ok: true,
            action: 'downloaded',
            latest: res.latest,
            current: res.current,
            downloadId: id,
            filename: filename,
            url: res.url
          });
        });
      });
    });
  }

  /**
   * 浏览器原生更新：清单里带 update_url 的 CRX 安装版，可以让内核自己去
   * 更新清单取版本、下载 CRX 并静默安装 —— 这是真正「点一下就更新」的路径。
   * 解压版（加载文件夹）没有 update_url，内核不会响应，只能退回手动下载。
   */
  function requestNativeUpdate(reply) {
    var api = null;
    try { api = chrome.runtime && chrome.runtime.requestUpdateCheck; } catch (e) { api = null; }
    if (typeof api !== 'function') {
      reply({ ok: false, error: 'unsupported', message: '当前内核不支持原生更新检查' });
      return;
    }
    try {
      api.call(chrome.runtime, function (status) {
        var err = null;
        try { err = chrome.runtime.lastError; } catch (e) { err = null; }
        if (err) {
          reply({ ok: false, error: 'runtime', message: err.message || '原生更新被拒绝' });
          return;
        }
        reply({ ok: true, status: status || 'unknown' });
      });
    } catch (e) {
      reply({ ok: false, error: 'throw', message: '原生更新调用失败' });
    }
  }

  if (chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
      if (!message) return false;
      if (message.type === 'PT_NATIVE_UPDATE') {
        requestNativeUpdate(function (res) {
          try { sendResponse(res); } catch (e) { /* 面板已关闭 */ }
        });
        return true; // 异步回复
      }
      if (message.type === 'PT_UPDATE_APPLY') {
        applyUpdate(function (res) {
          try { sendResponse(res); } catch (e) { /* 面板已关闭 */ }
        });
        return true; // 异步回复
      }
      if (message.type !== 'PT_CHECK_UPDATE') return false;
      handleUpdateCheck(!!message.force, function (res) {
        try { sendResponse(res); } catch (e) { /* 面板已关闭 */ }
      });
      return true; // 异步回复
    });
  }
})();
