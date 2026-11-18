#!/usr/bin/env node
/**
 * 静态校验两个 manifest：必需字段、文件引用、MV2/MV3 差异。
 * 运行：node tools/check-extension.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const errors = [];

function exists(rel) {
  return !!rel && fs.existsSync(path.join(ROOT, rel));
}
function check(cond, message) {
  if (!cond) errors.push(message);
}

['manifest.json', 'manifest-v2.json'].forEach(function (file) {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const tag = file + ' (MV' + m.manifest_version + ')';

  check(m.manifest_version === 2 || m.manifest_version === 3,
    tag + '：manifest_version 必须是 2 或 3');
  check(m.name && m.version && m.description, tag + '：缺少 name / version / description');
  check(/^\d+\.\d+\.\d+$/.test(m.version || ''), tag + '：version 格式应为 x.y.z');
  check(m.icons && m.icons['16'] && m.icons['128'], tag + '：缺少图标声明');
  Object.keys(m.icons || {}).forEach(function (k) {
    check(exists(m.icons[k]), tag + '：图标文件不存在 ' + m.icons[k]);
  });

  const action = m.action || m.browser_action;
  check(!!action, tag + '：缺少 action / browser_action');
  if (action) {
    check(exists(action.default_popup), tag + '：popup 文件不存在');
    Object.keys(action.default_icon || {}).forEach(function (k) {
      check(exists(action.default_icon[k]), tag + '：按钮图标不存在 ' + action.default_icon[k]);
    });
  }

  const bg = m.background || {};
  const bgFiles = m.manifest_version === 3 ? [bg.service_worker] : (bg.scripts || []);
  check(bgFiles.length > 0, tag + '：缺少后台脚本');
  bgFiles.forEach(function (f) {
    check(exists(f), tag + '：后台脚本不存在 ' + f);
  });

  check((m.content_scripts || []).length > 0, tag + '：缺少 content_scripts');
  (m.content_scripts || []).forEach(function (cs) {
    check((cs.matches || []).length > 0, tag + '：content_scripts 缺少 matches');
    (cs.js || []).forEach(function (f) {
      check(exists(f), tag + '：内容脚本不存在 ' + f);
    });
  });

  check(m.commands && Object.keys(m.commands).length === 2, tag + '：应声明 2 个快捷键命令');
  check((m.permissions || []).includes('contextMenus'), tag + '：缺少 contextMenus 权限');
  check((m.permissions || []).includes('storage'), tag + '：缺少 storage 权限');

  var netHosts = (m.permissions || []).concat(m.host_permissions || []);
  check(netHosts.some(function (h) {
    return h === '<all_urls>' || /api\.github\.com/.test(h);
  }), tag + '：缺少 GitHub API 访问权限（更新检查）');
  check(!!m.homepage_url && /github\.com/.test(m.homepage_url), tag + '：缺少 homepage_url');

  if (m.manifest_version === 3) {
    check(!!m.action && !m.browser_action, tag + '：MV3 必须用 action');
    check(!!bg.service_worker, tag + '：MV3 必须用 service_worker');
    check((m.permissions || []).includes('scripting'), tag + '：按需注入需要 scripting 权限');
    check(!(m.permissions || []).includes('<all_urls>'), tag + '：MV3 不应把 <all_urls> 放进 permissions');
  } else {
    check(!!m.browser_action && !m.action, tag + '：MV2 必须用 browser_action');
    check(Array.isArray(bg.scripts), tag + '：MV2 必须用 background.scripts');
    check(!(m.permissions || []).includes('scripting'), tag + '：MV2 不认识 scripting 权限');
  }

  console.log('OK  ' + tag + ' · ' + (m.content_scripts[0].js || []).join(' + '));
});

if (errors.length) {
  errors.forEach(function (e) { console.error('FAIL ' + e); });
  process.exit(1);
}
console.log('两份清单校验通过。');
