#!/usr/bin/env node
/**
 * 更新检查诊断：在 Node 里模拟扩展后台，直接调用 background.js 的
 * PT_CHECK_UPDATE 逻辑并打印结果。用于区分「接口不通」和「仓库没版本」。
 * 运行：node tools/check-update.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const listeners = {};

const noopListener = { addListener: function () {} };
const chrome = {
  runtime: {
    getManifest: function () { return { version: require('../package.json').version }; },
    lastError: null,
    onInstalled: noopListener,
    onStartup: noopListener,
    onMessage: {
      addListener: function (fn) { listeners.message = fn; }
    }
  },
  storage: {
    local: {
      get: function (defaults, done) { done(defaults); },
      set: function (data, done) { if (done) done(); }
    },
    onChanged: noopListener
  },
  contextMenus: { create: function () {}, onClicked: noopListener },
  commands: { onCommand: noopListener },
  tabs: { query: function () {}, sendMessage: function () {} },
  action: { onClicked: noopListener }
};

const sandbox = {
  chrome: chrome,
  fetch: fetch,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  console: console,
  URL: URL,
  Date: Date,
  Math: Math,
  JSON: JSON,
  parseInt: parseInt,
  RegExp: RegExp,
  Array: Array,
  Object: Object,
  String: String,
  Number: Number,
  Error: Error
};

vm.createContext(sandbox);
vm.runInContext(
  fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'),
  sandbox,
  { filename: 'background.js' }
);

const handler = listeners.message;
if (typeof handler !== 'function') {
  console.error('FAIL: background.js 中没有注册 PT_CHECK_UPDATE 监听器');
  process.exit(1);
}

console.log('正在查询 GitHub Releases / Tags …');
const timer = setTimeout(function () {
  console.error('FAIL: 15 秒内接口无响应，可能是网络受限');
  process.exit(2);
}, 15000);

handler({ type: 'PT_CHECK_UPDATE', force: true }, {}, function (res) {
  clearTimeout(timer);
  console.log(JSON.stringify(res, null, 2));
  if (!res || !res.ok) {
    console.log('结论：无法取得版本信息 —— ' + ((res && res.message) || '未知原因'));
  } else if (res.hasUpdate) {
    console.log('结论：发现新版本 ' + res.latest + '，当前 v' + res.current);
  } else {
    console.log('结论：已是最新版本 ' + res.latest);
  }
  process.exit(0);
});
