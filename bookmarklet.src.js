/**
 * bookmarklet.src.js —— 书签小工具的「远程核心脚本」源码模板
 *
 * 构建时 tools/build-bookmarklet.js 会把 purify.js 的完整内容
 * 注入到下方的引擎占位处，产出 bookmarklet.js。
 *
 * 发布后托管在：
 *   https://cdn.jsdelivr.net/gh/hexoblog-web-site/just-text@main/bookmarklet.js
 *
 * 用户书签（瘦 loader）只负责把这个文件插进当前页面，
 * 所以更新本文件 = 所有用户下次点击即拿到新版，无需换书签。
 */
(function () {
  'use strict';

  var VERSION = '%%VERSION%%';

  /* ==== purify 引擎（构建时注入，下面是占位） ==== */
  %%PURIFY_SOURCE%%

  /* ==== 书签小工具运行时 ==== */

  // 避免重复注入或重复执行
  if (window.__JUST_TEXT_BOOKMARKLET_RUNNING__) return;
  window.__JUST_TEXT_BOOKMARKLET_RUNNING__ = true;

  var tag = '[Just Text v' + VERSION + ']';

  function options() {
    // 与扩展默认行为保持一致：智能全半角、去空行、去代码/图注
    return window.PureText.DEFAULTS ? {} : {};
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
    return new Promise(function (resolve) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          function () { resolve(true); },
          function () { resolve(legacyCopy(text)); }
        );
      } else {
        resolve(legacyCopy(text));
      }
    });
  }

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

  var toastHost = null;

  function showToast(message, kind) {
    try {
      if (!toastHost || !toastHost.isConnected || !toastHost.shadowRoot) {
        toastHost = document.createElement('div');
        toastHost.id = 'pt-bookmarklet-toast';
        toastHost.style.cssText = 'position:fixed;z-index:2147483647;top:16px;left:50%;transform:translateX(-50%);pointer-events:none;';
        var sr = toastHost.attachShadow({ mode: 'open' });
        sr.innerHTML = '<style>' + TOAST_CSS + '</style><div id="box" class="box"></div>';
        (document.body || document.documentElement).appendChild(toastHost);
      }
      var box = toastHost.shadowRoot.getElementById('box');
      box.textContent = message;
      box.className = 'box' + (kind === 'err' ? ' err' : '');
      // 强制回流后再加 show，保证动画触发
      void box.offsetWidth;
      box.classList.add('show');
      clearTimeout(toastHost._timer);
      toastHost._timer = setTimeout(function () {
        box.classList.remove('show');
      }, 2600);
    } catch (e) {
      // toast 失败不能影响复制，降级为 console
      try { console.log(tag, message); } catch (ignore) {}
    }
  }

  function run() {
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !String(sel).trim()) {
      showToast('请先选中要复制的文字', 'err');
      return;
    }

    var result;
    try {
      result = window.PureText.extractFromSelection(sel, options());
    } catch (e) {
      showToast('提取失败：' + (e && e.message ? e.message : '未知错误'), 'err');
      return;
    }

    var text = result && result.text ? result.text : '';
    if (!text.trim()) {
      showToast('选区里没有可提取的文字', 'err');
      return;
    }

    copyText(text).then(function (ok) {
      if (ok) {
        showToast('已复制 · ' + text.length + ' 字');
      } else {
        // 自动复制失败：弹出可手动复制的文本框兜底
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;z-index:2147483647;top:50%;left:50%;transform:translate(-50%,-50%);width:min(80vw,600px);height:min(60vh,420px);padding:12px;border:1px solid #ccc;border-radius:8px;font:14px/1.6 monospace;';
        (document.body || document.documentElement).appendChild(ta);
        ta.focus();
        ta.select();
        showToast('自动复制被拦截，已弹出文本请手动复制', 'err');
        ta.addEventListener('blur', function () {
          if (ta.parentNode) ta.parentNode.removeChild(ta);
        });
      }
    });
  }

  run();
})();
