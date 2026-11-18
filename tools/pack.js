#!/usr/bin/env node
/**
 * 用本机 Chromium 内核浏览器把扩展目录打成 CRX3。
 *
 *   npm run pack
 *   PT_BROWSER="浏览器exe路径" npm run pack
 *
 * 产物写到扩展目录的父级：just-text.crx / just-text.pem。
 * 私钥用于以后重打包保持扩展 ID 不变，已在 .gitignore 中排除，请勿提交。
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const common = require('./update-common.js');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.dirname(ROOT);
const NAME = path.basename(ROOT);
const CRX = path.join(OUT, NAME + '.crx');
const PEM = path.join(OUT, NAME + '.pem');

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
  const explicit = process.env.PT_BROWSER;
  if (explicit) return explicit;
  for (const p of CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function main() {
  const browser = findBrowser();
  if (!browser) {
    console.error('FAIL：未找到 Chromium 内核浏览器。可用 PT_BROWSER 指定可执行文件路径。');
    process.exit(1);
  }

  // 已有产物先移除，避免内核因目标存在而跳过打包
  fs.rmSync(CRX, { force: true });

  // 上一次自托管更新用的 CRX 不能打进新包，否则每版都会自我膨胀
  let stagedUpdate = null;
  if (fs.existsSync(common.UPDATE_CRX)) {
    stagedUpdate = fs.readFileSync(common.UPDATE_CRX);
    fs.rmSync(common.UPDATE_CRX, { force: true });
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-pack-'));
  try {
    const args = [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--no-first-run',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--user-data-dir=' + tmp,
      '--pack-extension=' + ROOT
    ];
    if (fs.existsSync(PEM)) args.push('--pack-extension-key=' + PEM);

    execFileSync(browser, args, {
      cwd: OUT,
      encoding: 'utf8',
      timeout: 45000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    if (stagedUpdate) fs.writeFileSync(common.UPDATE_CRX, stagedUpdate);
    console.error('FAIL：打包命令执行失败：' + String(err.message || err).split('\n')[0]);
    process.exit(1);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  if (!fs.existsSync(CRX)) {
    console.error('FAIL：未生成 ' + CRX);
    process.exit(1);
  }

  const head = fs.readFileSync(CRX).subarray(0, 8);
  if (head.toString('ascii', 0, 4) !== 'Cr24') {
    console.error('FAIL：产物不是合法的 CRX 文件');
    process.exit(1);
  }

  console.log('浏览器：' + browser);
  console.log('CRX：' + CRX + '  (CRX' + head.readUInt32LE(4) + ', ' +
    fs.statSync(CRX).size + ' bytes)');
  if (fs.existsSync(PEM)) {
    console.log('私钥：' + PEM + '  — 请勿提交到仓库或分发给他人');
  }

  try {
    const info = common.publish();
    console.log('更新清单：' + info.xml);
    console.log('自托管 CRX：' + info.crx + '（' + fs.statSync(info.crx).size + ' bytes）');
    console.log('扩展 ID：' + info.id);
  } catch (e) {
    console.warn('WARN：生成自托管更新文件失败：' + e.message);
  }
}

main();
