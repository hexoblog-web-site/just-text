#!/usr/bin/env node
/**
 * 把已经打好的 CRX 复制到 updates/ 并生成 updates.xml，
 * 供浏览器自带更新器（manifest.update_url）与面板「一键更新」使用。
 *
 * 运行：node tools/publish-update.js
 */
'use strict';

const common = require('./update-common.js');

try {
  const info = common.publish();
  console.log('版本：v' + info.version);
  console.log('扩展 ID：' + info.id);
  console.log('更新清单：' + info.xml);
  console.log('自托管 CRX：' + info.crx);
  console.log('下载地址：' + info.codebase);
  console.log('提交并推送后，浏览器更新器即可读取该清单。');
} catch (e) {
  console.error('FAIL：' + e.message);
  process.exit(1);
}
