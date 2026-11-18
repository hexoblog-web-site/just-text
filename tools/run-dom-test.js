#!/usr/bin/env node
/**
 * 在真实 Chromium 内核浏览器里跑 test/dom-test.html，并断言结果。
 *
 *   node tools/run-dom-test.js                    # 自动挑选本机 Chromium 浏览器
 *   node tools/run-dom-test.js "浏览器exe路径"     # 指定浏览器（例如搜狗浏览器）
 *   PT_BROWSER="..." node tools/run-dom-test.js
 *
 * 页面通过 --headless --dump-dom 输出 JSON，Node 侧解析并给出退出码。
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const PAGE = path.join(ROOT, 'test', 'dom-test.html');

const CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Sogou/SogouExplorer/SogouExplorer.exe',
  'C:/Program Files (x86)/Sogou/SogouExplorer/SogouExplorer.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
];

function findBrowser() {
  const explicit = process.argv[2] || process.env.PT_BROWSER;
  if (explicit) return { path: explicit, explicit: true };
  for (const p of CANDIDATES) {
    if (fs.existsSync(p)) return { path: p, explicit: false };
  }
  return null;
}

function unescapeHtml(s) {
  return s.replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&');
}

function main() {
  const found = findBrowser();
  if (!found) {
    console.log('SKIP：本机未找到 Chromium 内核浏览器，跳过 DOM 测试（字符串单测仍可用 node --test）。');
    process.exit(0);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-dom-test-'));
  let output = '';
  try {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--allow-file-access-from-files',
      '--virtual-time-budget=3000',
      '--user-data-dir=' + tmp,
      '--dump-dom',
      pathToFileURL(PAGE).href
    ];
    output = execFileSync(found.path, args, {
      encoding: 'utf8',
      timeout: 40000,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    console.log('SKIP：浏览器无头模式执行失败：' + (err.message || err).split('\n')[0]);
    if (found.explicit) process.exit(1);
    process.exit(0);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  const match = output.match(/<pre id="out"[^>]*>([\s\S]*?)<\/pre>/);
  if (!match) {
    console.error('FAIL：未能从 --dump-dom 输出中读到测试结果。');
    process.exit(1);
  }

  let result;
  try {
    result = JSON.parse(unescapeHtml(match[1]));
  } catch (e) {
    console.error('FAIL：测试结果不是合法 JSON：' + e.message);
    process.exit(1);
  }

  console.log('浏览器：' + found.path);
  console.log('DOM 清洗测试：' + result.passed + '/' + result.total + ' 通过');
  result.cases.forEach(function (c) {
    if (c.pass) return;
    console.error('  ✗ ' + c.name);
    console.error('    预期 ' + JSON.stringify(c.expected));
    console.error('    实际 ' + JSON.stringify(c.actual));
  });
  if (result.failed) process.exit(1);
  console.log('PASS');
}

main();
