#!/usr/bin/env node
/**
 * 构建书签小工具：把 purify.js 注入 bookmarklet.src.js，产出 bookmarklet.js。
 *
 *   npm run build:bookmarklet
 *
 * 产物 bookmarklet.js 自包含（含清洗引擎），托管到 GitHub 后
 * 由瘦 loader 通过 jsDelivr 加载。更新此文件即全用户升级。
 *
 * 同时把瘦 loader 注入 bookmarklet.html，保证安装页里的链接
 * 指向正确的 CDN 地址。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'bookmarklet.src.js');
const PURIFY = path.join(ROOT, 'purify.js');
const OUT = path.join(ROOT, 'bookmarklet.js');
const HTML = path.join(ROOT, 'bookmarklet.html');

const CDN_BASE = 'https://cdn.jsdelivr.net/gh/hexoblog-web-site/just-text@main';

function getVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  return pkg.version;
}

/**
 * 瘦 loader：只负责加载远程核心脚本 + 失败时用内联精简逻辑兜底。
 * 它本身要极简且稳定——用户的书签里存的就是这段，尽量不改动它。
 */
function buildLoader(cdnUrl, version) {
  return `(function(){
var K='__JUST_TEXT_BOOKMARKLET_RUNNING__';
if(window[K])return;
var done=false;
function mark(){if(done)return false;done=true;window[K]=true;return true}
function toast(m,err){
try{
var h=document.getElementById('pt-bm-toast');
if(!h){h=document.createElement('div');h.id='pt-bm-toast';h.style.cssText='position:fixed;z-index:2147483647;top:16px;left:50%;transform:translateX(-50%);background:'+(err?'#b42318':'#18233a')+';color:#fff;padding:9px 16px;border-radius:10px;font:13px/1.4 sans-serif;box-shadow:0 8px 24px rgba(15,23,42,.24);white-space:nowrap;pointer-events:none';(document.body||document.documentElement).appendChild(h)}
h.textContent=m;clearTimeout(h._t);h._t=setTimeout(function(){if(h.parentNode)h.parentNode.removeChild(h)},2600)
}catch(e){try{console.log('[Just Text]',m)}catch(x){}}
}
function copy(t){
return new Promise(function(res){
if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(function(){res(true)},function(){res(legacy())})}
else res(legacy());
function legacy(){var a=null;try{a=document.createElement('textarea');a.value=t;a.setAttribute('readonly','');a.style.cssText='position:fixed;top:0;left:-99999px;opacity:0';(document.body||document.documentElement).appendChild(a);a.focus();a.select();return document.execCommand('copy')}catch(e){return false}finally{if(a&&a.parentNode)a.parentNode.removeChild(a)}}
})}
// 内联兜底：远程脚本加载失败时的极简清洗（去零宽/nbsp、全角转半角、合并空行）
function fallback(){
if(!mark())return;
var sel=window.getSelection();
if(!sel||sel.isCollapsed||!String(sel).trim()){toast('请先选中要复制的文字',true);return}
var t=sel.toString().replace(/[\\u200B-\\u200D\\uFEFF\\u3000]/g,' ').replace(/\\u00A0/g,' ').replace(/\\r/g,'');
t=t.replace(/[\\uFF01-\\uFF5E]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0)});
t=t.split('\\n').map(function(l){return l.trim().replace(/ {2,}/g,' ')}).filter(function(l,i,a){return l!==''||(a[i-1]!=='')}).join('\\n').trim();
if(!t){toast('选区里没有可提取的文字',true);return}
copy(t).then(function(ok){toast(ok?'已复制(精简版) · '+t.length+' 字':'复制失败，请检查页面权限',!ok)})
}
var s=document.createElement('script');
s.src='${cdnUrl}?t='+Date.now();
s.onerror=fallback;
(document.head||document.body).appendChild(s);
setTimeout(function(){if(!done&&!window.PureText)fallback()},3000);
})();`;
}

function writeLoaderText(loader) {
  const out = path.join(ROOT, 'bookmarklet-loader.txt');
  fs.writeFileSync(out, 'javascript:' + loader + '\n', 'utf8');
  console.log('  loader:  ' + out + ' (' + Buffer.byteLength(loader) + ' bytes)');
}

function build() {
  const version = getVersion();
  const template = fs.readFileSync(SRC, 'utf8');
  const purify = fs.readFileSync(PURIFY, 'utf8');

  if (!template.includes('%%PURIFY_SOURCE%%')) {
    throw new Error('模板缺少 %%PURIFY_SOURCE%% 占位符');
  }
  if (!template.includes('%%VERSION%%')) {
    throw new Error('模板缺少 %%VERSION%% 占位符');
  }

  // 用函数形式替换：purify.js 源码里含 $1 / $& 等序列，
  // 字符串形式的 replace 会把它们当特殊替换模式展开，导致注入内容被截断。
  const output = template
    .replace('%%PURIFY_SOURCE%%', () => purify)
    .replace('%%VERSION%%', () => version);

  fs.writeFileSync(OUT, output, 'utf8');

  // 更新落地页：CDN 地址、版本号、瘦 loader 的拖拽链接
  if (fs.existsSync(HTML)) {
    const cdnUrl = CDN_BASE + '/bookmarklet.js';
    const loader = buildLoader(cdnUrl, version);
    const href = 'javascript:' + encodeURIComponent(loader);
    let html = fs.readFileSync(HTML, 'utf8');
    html = html.replace(/__BOOKMARKLET_URL__/g, cdnUrl);
    html = html.replace(/__BOOKMARKLET_HREF__/g, href);
    html = html.replace(/__VERSION__/g, version);
    fs.writeFileSync(HTML, html, 'utf8');
    writeLoaderText(loader);
  }

  const size = Buffer.byteLength(output, 'utf8');
  console.log('bookmarklet.js 已生成');
  console.log('  版本: ' + version);
  console.log('  体积: ' + size + ' bytes (' + (size / 1024).toFixed(1) + ' KB)');
  console.log('  CDN:  ' + CDN_BASE + '/bookmarklet.js');
  console.log('  提示: 发布后 push 到 GitHub，jsDelivr 会自动同步（@main 缓存最长 12 小时）');
}

build();
