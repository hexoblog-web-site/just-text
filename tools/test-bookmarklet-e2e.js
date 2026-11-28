#!/usr/bin/env node
/**
 * 用 Edge 无头 + CDP（Node 原生 WebSocket，零依赖）跑 bookmarklet 端到端测试。
 * 验证：远程核心脚本提取 → 复制 → 内联兜底清洗，两条链路都能拿到纯文本。
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333;

function findChrome() {
  const candidates = [
    EDGE,
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe'
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function get(url) {
  return new Promise((resolve, reject) => {
    const http = require('node:http');
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

function wsConnect(wsUrl) {
  return new Promise((resolve, reject) => {
    const WebSocket = globalThis.WebSocket;
    if (!WebSocket) return reject(new Error('Node 无内置 WebSocket'));
    const ws = new WebSocket(wsUrl);
    // 内置 WebSocket 支持 onopen 属性；兼容 addEventListener 实现
    if ('onopen' in ws) {
      ws.onopen = () => resolve(ws);
      ws.onerror = () => reject(new Error('WebSocket 连接失败'));
    } else {
      ws.addEventListener('open', () => resolve(ws), { once: true });
      ws.addEventListener('error', () => reject(new Error('WebSocket 连接失败')), { once: true });
    }
  });
}

let seq = 0;
const pending = new Map();
function cdp(ws, method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error('CDP 超时: ' + method));
      }
    }, 15000);
  });
}

function onMessage(ws, raw) {
  const msg = JSON.parse(raw.toString());
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) return p.reject(new Error(msg.error.message));
    p.resolve(msg.result);
  }
}

async function main() {
  const chrome = findChrome();
  if (!chrome) throw new Error('未找到 Chromium 内核浏览器');

  // 内嵌静态服务器，测试自包含
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(ROOT, rel === '/' ? 'bookmarklet.html' : rel);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    try {
      const buf = fs.readFileSync(file);
      const ext = path.extname(file);
      const type = ext === '.html' ? 'text/html; charset=utf-8' :
                   ext === '.js' ? 'application/javascript; charset=utf-8' : 'text/plain';
      res.writeHead(200, { 'Content-Type': type });
      res.end(buf);
    } catch (e) { res.writeHead(404); res.end('not found'); }
  });
  await new Promise((r) => server.listen(PORT + 1, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${PORT + 1}`;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-e2e-'));
  const proc = spawn(chrome, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
    '--disable-extensions', '--disable-background-networking',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + profile,
    'about:blank'
  ], { stdio: 'ignore', windowsHide: true });

  let ws;
  try {
    // 等调试端口就绪
    let targets = null;
    for (let i = 0; i < 30; i++) {
      try {
        targets = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
        if (targets.length) break;
      } catch (e) { /* 稍后重试 */ }
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!targets || !targets.length) throw new Error('无法连接 CDP 调试端口');

    const page = targets.find((t) => t.type === 'page');
    ws = await wsConnect(page.webSocketDebuggerUrl);
    const handleMsg = (ev) => onMessage(ws, ev.data !== undefined ? ev.data : ev);
    if (ws.addEventListener) ws.addEventListener('message', handleMsg);
    else ws.on('message', handleMsg);

    await cdp(ws, 'Runtime.enable');
    await cdp(ws, 'Page.enable');
    await cdp(ws, 'Page.navigate', { url: BASE + '/test/bookmarklet-e2e.html' });
    await new Promise((r) => setTimeout(r, 1500));

    async function evalJs(expr) {
      const r = await cdp(ws, 'Runtime.evaluate', {
        expression: expr, awaitPromise: true, returnByValue: true
      });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result.value;
    }

    const coreReady = await evalJs('typeof window.PureText === "object"');
    console.log((coreReady ? 'PASS' : 'FAIL') + ' 远程核心脚本已加载并暴露 PureText');

    // 测 1：远程核心脚本清洗
    await evalJs('document.getElementById("btn-select").click()');
    await evalJs('document.getElementById("btn-run").click()');
    await new Promise((r) => setTimeout(r, 400));
    const core = await evalJs('window.__TEST_RESULT__ || ""');
    if (process.env.DEBUG) console.log('  [debug] core = ' + JSON.stringify(core));
    const coreOk = core.includes('测 试文字') && core.includes('English words') && !core.includes('<div>') && core.includes('HTML');
    console.log((coreOk ? 'PASS' : 'FAIL') + ' 远程核心脚本提取纯文本（含全半角转换、去 HTML 碎片）');

    // 测 2：内联兜底清洗
    await evalJs('document.getElementById("btn-select").click()');
    await evalJs('window.__TEST_RESULT__ = null');
    await evalJs('document.getElementById("btn-fallback").click()');
    await new Promise((r) => setTimeout(r, 400));
    const fb = await evalJs('window.__TEST_RESULT__ || ""');
    if (process.env.DEBUG) console.log('  [debug] fb = ' + JSON.stringify(fb));
    const fbOk = fb.includes('测 试文字') && !fb.includes('　') && fb.includes('HTML');
    console.log((fbOk ? 'PASS' : 'FAIL') + ' 内联兜底清洗（去全角空格、全角转半角）');

    // 测 3：真实 bookmarklet href 语法
    const href = fs.readFileSync(path.join(ROOT, 'bookmarklet.html'), 'utf8')
      .match(/href="(javascript:[^"]+)"/)[1];
    const code = decodeURIComponent(href.slice('javascript:'.length));
    const syntaxOk = await evalJs('(function(){try{new Function(' + JSON.stringify(code) + ');return true}catch(e){return false}})()');
    console.log((syntaxOk ? 'PASS' : 'FAIL') + ' 落地页 bookmarklet 链接语法有效');

    if (!coreReady || !coreOk || !fbOk || !syntaxOk) process.exitCode = 1;
  } finally {
    if (ws) { try { ws.close(); } catch (e) {} }
    try { proc.kill(); } catch (e) {}
    try { server.close(); } catch (e) {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
}

main().catch((e) => { console.error('FAIL ' + e.message); process.exit(1); });
