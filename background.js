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
})();
