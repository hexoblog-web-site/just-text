/**
 * purify.js —— 选区「只保留文本」核心引擎
 *
 * 不依赖任何第三方库。浏览器里挂载到 window.PureText，
 * Node 中可通过 require('./purify.js') 对纯字符串逻辑做单元测试。
 *
 * 处理流程：
 *   选区 Range -> cloneContents() -> 脱离文档的容器 -> 清除无内容节点
 *   -> <br>/块级元素还原为换行 -> 收集文本节点 -> 空白归一化 -> 纯文本
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PureText = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULTS = {
    keepParagraphBreak: true,  // 保留段落换行（关闭后全文合并为一行）
    collapseBlankLines: true,  // 合并多余空行
    maxBlankLines: 0,          // 合并后允许保留的空行数（0 = 段间不留空行）
    trimLines: true,           // 去掉每行首尾空白
    collapseSpaces: true,      // 合并行内连续空格
    keepImageAlt: false,       // 图片是否保留为 [图片：说明]
    appendLinkUrl: false,      // 链接后是否附加地址
    removeZeroWidth: true,     // 去掉零宽字符 / 软连字符
    stripAds: true,            // 去掉明显的广告容器
    joinWrappedLines: false,   // 合并被硬换行拆断的中文句子
    dropCode: true,            // 去掉代码片段 / HTML 源码碎片
    dropCaptions: true         // 去掉图注、图片说明等非正文信息
  };

  /** 完全不含正文文本、需要整体移除的元素 */
  var DROP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, SVG: 1, CANVAS: 1,
    IFRAME: 1, FRAME: 1, FRAMESET: 1, OBJECT: 1, EMBED: 1, APPLET: 1,
    VIDEO: 1, AUDIO: 1, SOURCE: 1, TRACK: 1, MAP: 1, AREA: 1,
    FORM: 1, INPUT: 1, SELECT: 1, TEXTAREA: 1, BUTTON: 1, OPTION: 1,
    DATALIST: 1, PROGRESS: 1, METER: 1, META: 1, LINK: 1, BASE: 1,
    NAV: 1, HEADER: 1, FOOTER: 1, ASIDE: 1, MENU: 1, DIALOG: 1,
    PRE: 1, CODE: 1, KBD: 1, SAMP: 1, VAR: 1, LISTING: 1, XMP: 1,
    FIGURE: 1, FIGCAPTION: 1, CAPTION: 1, PICTURE: 1
  };

  /** 视觉上另起一行的元素，前面补一个换行 */
  var BLOCK_TAGS = {
    ADDRESS: 1, ARTICLE: 1, BLOCKQUOTE: 1, CENTER: 1, DD: 1,
    DETAILS: 1, DIV: 1, DL: 1, DT: 1, FIELDSET: 1,
    H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, HR: 1, LI: 1, MAIN: 1,
    OL: 1, P: 1, PRE: 1, SECTION: 1, SUMMARY: 1, TABLE: 1, TBODY: 1,
    TFOOT: 1, THEAD: 1, TR: 1, UL: 1
    // TD / TH 不在此列：单元格之间用制表符分隔，不能换行
  };

  var AD_RE = /(^|[\s_-])(ad|ads|adbox|advert|advertisement|sponsor|sponsored|ad-container|ad-wrapper)([\s_-]|$)/i;
  var CAPTION_RE = /(^|[\s_-])(caption|figcaption|image-caption|img-caption|photo-caption|description|image-desc|img-desc|photo-credit|credit|srcset|alt)([\s_-]|$)/i;
  var MARKUP_RE = /<!--[\s\S]*?-->|<\/?[A-Za-z][^>]{0,300}>|<\?[^>]*\?>|<!\[CDATA\[[\s\S]*?\]\]>/g;
  var ESCAPED_MARKUP_RE = /&lt;!--[\s\S]*?--&gt;|&lt;\/?[A-Za-z][^&]{0,300}&gt;/g;
  var ENTITY_RE = /&[A-Za-z#][A-Za-z0-9#]{1,12};/g;
  var NOISE_LINE_RE = /^(?:(?:https?:\/\/|www\.)\S+|[<>{}#*\/=]{2,}|(?:art|alt|src|href|class|id|style|title|img|div|span|ul|li|br|hr|meta|link|data|png|jpe?g|gif|webp|px|em|rem|vh|vw|url|true|false|null|undefined))$/i;
  var HIDDEN_STYLE_RE = /display\s*:\s*none|visibility\s*:\s*hidden/i;
  var ZERO_WIDTH_RE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;
  var SENTENCE_END_RE = /[。！？!?；;：:…）)\]】」』”"'’.]$/;
  var LIST_START_RE = /^\s*(第[一二三四五六七八九十百\d]+[章节部分]|\d+[.、)]|[-*•·]|#{1,6}\s)/;

  function mergeOptions(options) {
    var out = {};
    var key;
    for (key in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) out[key] = DEFAULTS[key];
    }
    if (options && typeof options === 'object') {
      for (key in options) {
        if (Object.prototype.hasOwnProperty.call(options, key) &&
            Object.prototype.hasOwnProperty.call(DEFAULTS, key)) {
          out[key] = options[key];
        }
      }
    }
    return out;
  }

  function emptyStats() {
    return {
      removedTags: 0, images: 0, links: 0, headings: 0, tables: 0,
      rawChars: 0, chars: 0, lines: 0, paragraphs: 0
    };
  }

  function shouldRemove(el, opts) {
    var tag = (el.tagName || '').toUpperCase();
    if (DROP_TAGS[tag]) return true;
    if (el.hasAttribute && (el.hasAttribute('hidden') ||
        el.getAttribute('aria-hidden') === 'true')) return true;
    var style = (el.getAttribute && el.getAttribute('style')) || '';
    if (HIDDEN_STYLE_RE.test(style)) return true;
    var marker = ((el.getAttribute && el.getAttribute('class')) || '') + ' ' +
                 ((el.getAttribute && el.getAttribute('id')) || '');
    if (opts.stripAds && AD_RE.test(marker)) return true;
    if (opts.dropCaptions && CAPTION_RE.test(marker)) return true;
    return false;
  }

  /** 递归清洗容器：删除节点、把 <br>/块级元素转成换行文本节点 */
  function transform(node, opts, stats) {
    var children = Array.prototype.slice.call(node.childNodes);
    for (var i = 0; i < children.length; i++) {
      var child = children[i];

      if (child.nodeType === 3 || child.nodeType === 8) continue; // 文本 / 注释
      if (child.nodeType !== 1) { node.removeChild(child); continue; }

      var tag = (child.tagName || '').toUpperCase();

      if (tag === 'IMG') {
        stats.images++;
        if (opts.keepImageAlt) {
          var alt = (child.getAttribute('alt') || '').trim();
          var replacement = document.createTextNode(alt ? '[图片：' + alt + ']' : '[图片]');
          node.replaceChild(replacement, child);
        } else {
          node.removeChild(child);
        }
        continue;
      }

      if (tag === 'BR') {
        node.replaceChild(document.createTextNode('\n'), child);
        continue;
      }
      if (tag === 'HR') {
        node.replaceChild(document.createTextNode('\n\n'), child);
        continue;
      }

      if (shouldRemove(child, opts)) {
        stats.removedTags++;
        node.removeChild(child);
        continue;
      }

      if (tag === 'A') stats.links++;
      if (/^H[1-6]$/.test(tag)) stats.headings++;
      if (tag === 'TABLE') stats.tables++;

      transform(child, opts, stats);

      // 表格单元格之间用制表符分隔，避免文字粘连
      if (tag === 'TD' || tag === 'TH') {
        node.insertBefore(document.createTextNode('\t'), child.nextSibling);
      }

      // 链接可选附加真实地址（忽略锚点 / javascript: 伪协议）
      if (tag === 'A' && opts.appendLinkUrl) {
        var href = child.getAttribute('href');
        if (href && !/^\s*(#|javascript:|data:)/i.test(href)) {
          var absolute = href;
          try { absolute = new URL(href, document.baseURI).href; } catch (e) { /* 保持原值 */ }
          node.insertBefore(document.createTextNode('（' + absolute + '）'), child.nextSibling);
        }
      }

      // 块级元素前补「双换行」作为段落分隔；
      // 与 <br> 的单换行区分开，才能支持「段间保留空行」开关。
      if (BLOCK_TAGS[tag]) {
        node.insertBefore(document.createTextNode('\n\n'), child);
      }
    }
  }

  function collectText(holder) {
    var raw = '';
    var walker = document.createTreeWalker(holder, window.NodeFilter.SHOW_TEXT, null, false);
    while (walker.nextNode()) raw += walker.currentNode.nodeValue;
    return raw;
  }

  /** 纯字符串归一化（可在 Node 中单测） */
  function normalizeText(raw, options) {
    var opts = mergeOptions(options);
    var s = String(raw == null ? '' : raw);

    if (opts.removeZeroWidth) s = s.replace(ZERO_WIDTH_RE, '');
    s = s.replace(/\r\n?/g, '\n');
    s = s.replace(/\u00A0/g, ' ');      // &nbsp; -> 普通空格
    s = s.replace(/\t/g, ' ');          // 表格分隔 -> 空格

    // 去掉选区里混入的 HTML 源码碎片（转义标签、实体等只保留文字）
    if (opts.dropCode) {
      s = s.replace(MARKUP_RE, '')
           .replace(ESCAPED_MARKUP_RE, '')
           .replace(ENTITY_RE, '');
    }

    var lines = s.split('\n');
    if (opts.trimLines) {
      lines = lines.map(function (line) { return line.trim(); });
    }
    if (opts.collapseSpaces) {
      lines = lines.map(function (line) { return line.replace(/ {2,}/g, ' '); });
    }

    // 剔除零散的标记残片与元数据，只留下真正的文章内容
    lines = lines.filter(function (line) {
      return line === '' || !NOISE_LINE_RE.test(line);
    });

    if (!opts.keepParagraphBreak) {
      // 全部合并为一行，去掉行与行之间多余的空格
      return lines.join(' ').replace(/ {2,}/g, ' ').trim();
    }

    if (opts.collapseBlankLines) {
      var max = Math.max(0, Number(opts.maxBlankLines) || 0);
      var out = [];
      var blank = 0;
      for (var i = 0; i < lines.length; i++) {
        if (lines[i] === '') {
          blank++;
          if (blank <= max) out.push('');
        } else {
          blank = 0;
          out.push(lines[i]);
        }
      }
      lines = out;
    }

    while (lines.length && lines[0] === '') lines.shift();
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    var text = lines.join('\n');

    if (opts.joinWrappedLines) text = joinWrapped(text);
    return text;
  }

  /** 把中文网页常见的「硬换行断句」重新接起来 */
  function joinWrapped(text) {
    var lines = text.split('\n');
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var prev = out.length ? out[out.length - 1] : '';
      if (line === '' || prev === '' || SENTENCE_END_RE.test(prev) || LIST_START_RE.test(line)) {
        out.push(line);
        continue;
      }
      var glue = /[A-Za-z0-9]$/.test(prev) && /^[A-Za-z0-9]/.test(line) ? ' ' : '';
      out[out.length - 1] = prev + glue + line;
    }
    return out.join('\n');
  }

  function finish(raw, opts, stats) {
    var text = normalizeText(raw, opts);
    stats.rawChars = raw.length;
    stats.chars = text.length;
    stats.lines = text ? text.split('\n').length : 0;
    stats.paragraphs = text.split(/\n+/).filter(function (line) {
      return line.trim() !== '';
    }).length;
    return { text: text, stats: stats };
  }

  function extractFromFragment(fragment, options) {
    var opts = mergeOptions(options);
    var stats = emptyStats();
    var holder = document.createElement('div');
    holder.appendChild(fragment);       // 注意：fragment 会被搬空，调用方需自行 clone
    transform(holder, opts, stats);
    var raw = collectText(holder);
    return finish(raw, opts, stats);
  }

  function extractFromRange(range, options) {
    if (!range) {
      return { text: '', stats: emptyStats() };
    }
    return extractFromFragment(range.cloneContents(), options);
  }

  function extractFromSelection(selection, options) {
    if (!selection || !selection.rangeCount || selection.isCollapsed) {
      return { text: '', stats: emptyStats() };
    }
    var merged = document.createDocumentFragment();
    for (var i = 0; i < selection.rangeCount; i++) {
      if (i > 0) merged.appendChild(document.createTextNode('\n'));
      merged.appendChild(selection.getRangeAt(i).cloneContents());
    }
    return extractFromFragment(merged, options);
  }

  /** 把纯文本下载为 .txt（popup / 页面浮层共用） */
  function downloadText(text, filename) {
    var blob = new Blob(['\uFEFF' + text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || 'just-text.txt';
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  return {
    DEFAULTS: DEFAULTS,
    mergeOptions: mergeOptions,
    normalizeText: normalizeText,
    extractFromFragment: extractFromFragment,
    extractFromRange: extractFromRange,
    extractFromSelection: extractFromSelection,
    downloadText: downloadText
  };
});
