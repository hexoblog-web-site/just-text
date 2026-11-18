'use strict';

/**
 * 自托管更新用的公共逻辑：
 * - 由打包私钥推导扩展 ID（SHA256 公钥前 16 字节 -> a~p）
 * - 生成 updates.xml（Chromium 自托管更新清单）
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.dirname(ROOT);
const PEM = path.join(OUT, 'just-text.pem');
const CRX = path.join(OUT, 'just-text.crx');
const UPDATE_DIR = path.join(ROOT, 'updates');
const UPDATE_CRX = path.join(UPDATE_DIR, 'just-text.crx');
const UPDATE_XML = path.join(ROOT, 'updates.xml');
// raw.githubusercontent.com 在部分网络不可达，改用 jsDelivr（按扩展名返回正确 MIME）
const CDN_BASE = 'https://cdn.jsdelivr.net/gh/hexoblog-web-site/just-text@main';
const FALLBACK_ID = 'egbikplhkddpajfmpghkcbafkjegmcnp';

function computeExtensionId() {
  try {
    const der = crypto.createPublicKey(fs.readFileSync(PEM, 'utf8'))
      .export({ type: 'spki', format: 'der' });
    const head = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
    return head.split('').map(function (c) {
      return String.fromCharCode(97 + parseInt(c, 16));
    }).join('');
  } catch (e) {
    return FALLBACK_ID;
  }
}

function writeUpdateManifest(version) {
  const id = computeExtensionId();
  const xml = [
    "<?xml version='1.0' encoding='UTF-8'?>",
    "<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>",
    "  <app appid='" + id + "'>",
    "    <updatecheck codebase='" + CDN_BASE + "/updates/just-text.crx' version='" + version + "'/>",
    "  </app>",
    "</gupdate>",
    ''
  ].join('\n');
  fs.writeFileSync(UPDATE_XML, xml, 'utf8');
  return { id: id, xml: xml, file: UPDATE_XML };
}

function publish(version) {
  const ver = version || JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version;
  if (!fs.existsSync(CRX)) {
    throw new Error('未找到 ' + CRX + '，请先运行 npm run pack');
  }
  fs.mkdirSync(UPDATE_DIR, { recursive: true });
  fs.copyFileSync(CRX, UPDATE_CRX);
  const meta = writeUpdateManifest(ver);
  return {
    version: ver,
    id: meta.id,
    xml: meta.file,
    crx: UPDATE_CRX,
    codebase: CDN_BASE + '/updates/just-text.crx'
  };
}

module.exports = {
  ROOT: ROOT,
  UPDATE_DIR: UPDATE_DIR,
  UPDATE_CRX: UPDATE_CRX,
  UPDATE_XML: UPDATE_XML,
  computeExtensionId: computeExtensionId,
  writeUpdateManifest: writeUpdateManifest,
  publish: publish
};
