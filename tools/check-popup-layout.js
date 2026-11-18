#!/usr/bin/env node
/**
 * 面板布局实测：把 popup.html 放进真实 Chromium（headless）里，
 * 注入 chrome API 桩，再用长/短两种文本触发自动展开，
 * 量出 documentElement.scrollHeight 与 clientHeight 判断是否有外层滚动条。
 *
 * 运行：node tools/check-popup-layout.js
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const TMP = path.join(ROOT, 'test', '.popup-harness.html');

const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'
];

function findBrowser() {
  for (const p of BROWSERS) if (fs.existsSync(p)) return p;
  return null;
}

const STUB = `
<script>
  // 最小 chrome API 桩，让 popup.js 能在普通页面里跑起来
  window.chrome = {
    runtime: {
      getManifest: function () { return { version: '1.2.1' }; },
      sendMessage: function (msg, cb) { if (cb) cb({ ok: false, message: 'stub' }); },
      lastError: null,
      onMessage: { addListener: function () {} }
    },
    storage: {
      local: {
        get: function (d, cb) { cb(d); },
        set: function (d, cb) { if (cb) cb(); }
      },
      onChanged: { addListener: function () {} }
    },
    tabs: {
      query: function (q, cb) { cb([{ id: 1 }]); },
      sendMessage: function (t, m, cb) { if (cb) cb({ ok: false }); }
    }
  };
</script>
`;

const MEASURE = `
<script>
  (function () {
    function run() {
      var ta = document.getElementById('text');
      var cases = [
        { name: 'short', text: '一段很短的文字。' },
        { name: 'long', text: new Array(200).join('这是一段用来测试长文本自动展开行为的正文内容。\\n') }
      ];
      var out = [];
      cases.forEach(function (c) {
        ta.value = c.text;
        ta.dispatchEvent(new Event('input'));
        // 立刻量，避免面板初始化里的异步刷新把内容清掉
        var de = document.documentElement;
        out.push({
          name: c.name,
          textarea: Math.round(ta.getBoundingClientRect().height),
          page: de.scrollHeight,
          view: de.clientHeight,
          len: ta.value.length,
          overflow: de.scrollHeight > de.clientHeight + 1
        });
      });
      // 再测一次「展开清洗选项」
      var box = document.getElementById('optionsBox');
      box.open = true;
      box.dispatchEvent(new Event('toggle'));
      var de2 = document.documentElement;
      out.push({
        name: 'options-open',
        textarea: Math.round(ta.getBoundingClientRect().height),
        page: de2.scrollHeight,
        view: de2.clientHeight,
        overflow: de2.scrollHeight > de2.clientHeight + 1
      });
      document.title = 'RESULT:' + JSON.stringify(out);
    }
    if (document.readyState === 'complete') setTimeout(run, 1500);
    else window.addEventListener('load', function () { setTimeout(run, 1500); });
  })();
</script>
`;

function buildHarness() {
  const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  const patched = html
    .replace('<link rel="stylesheet" href="popup.css">',
      '<link rel="stylesheet" href="../popup.css">')
    .replace('<script src="purify.js"></script>',
      '<script src="../purify.js"></script>')
    .replace('<script src="popup.js"></script>', STUB + MEASURE + '<script src="../popup.js?v=' + Date.now() + '"></script>');
  fs.writeFileSync(TMP, patched, 'utf8');
  return TMP;
}

function main() {
  const browser = findBrowser();
  if (!browser) {
    console.error('未找到 Chromium 内核浏览器，跳过布局实测');
    process.exit(2);
  }
  const file = buildHarness();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-popup-'));
  const url = 'file:///' + file.replace(/\\/g, '/');

  let dom = '';
  try {
    dom = execFileSync(browser, [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
      '--allow-file-access-from-files',
      '--user-data-dir=' + profile,
      '--window-size=400,760',
      '--virtual-time-budget=4000',
      '--dump-dom', url
    ], { encoding: 'utf8', timeout: 60000, maxBuffer: 32 * 1024 * 1024 });
  } catch (err) {
    console.error('浏览器执行失败：' + String(err.message || err).split('\n')[0]);
    process.exit(1);
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { force: true }); } catch (e) { /* ignore */ }
  }

  const m = /RESULT:(\[[\s\S]*?\])/.exec(dom);
  if (!m) {
    console.error('FAIL：没拿到测量结果（页面脚本可能报错）');
    process.exit(1);
  }

  let rows;
  try { rows = JSON.parse(m[1].replace(/&quot;/g, '"')); } catch (e) {
    console.error('FAIL：结果解析失败');
    process.exit(1);
  }

  let bad = 0;
  console.log('场景            文本框  文本长度  页面高  可视高  外层滚动条');
  rows.forEach(function (r) {
    const flag = r.overflow ? '有 ✗' : '无 ✓';
    if (r.overflow) bad++;
    console.log(
      r.name.padEnd(14) + String(r.textarea).padStart(6) + '  ' +
      String(r.len).padStart(8) + '  ' +
      String(r.page).padStart(6) + '  ' + String(r.view).padStart(6) + '   ' + flag
    );
  });

  if (bad) {
    console.error('\nFAIL：' + bad + ' 个场景出现外层滚动条');
    process.exit(1);
  }
  console.log('\nPASS：所有场景均无外层滚动条');
}

main();
