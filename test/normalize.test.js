'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const PT = require('../purify.js');

test('mergeOptions：合并默认值、忽略未知字段', () => {
  const o = PT.mergeOptions({ keepParagraphBreak: false, bogus: 1 });
  assert.equal(o.keepParagraphBreak, false);
  assert.equal(o.trimLines, true);
  assert.equal(o.maxBlankLines, 0);
  assert.equal(o.bogus, undefined);
  assert.equal(PT.DEFAULTS.keepParagraphBreak, true, '不得污染全局默认值');
});

test('零宽字符、&nbsp;、连续空格', () => {
  assert.equal(PT.normalizeText('文\u200B字\u00A0\u00A0好'), '文字 好');
  assert.equal(PT.normalizeText('A\uFEFFB\u00ADC'), 'ABC');
});

test('行首尾空白与多余空行', () => {
  assert.equal(PT.normalizeText('\n\nA\n\n\nB\n\n'), 'A\nB');
  assert.equal(PT.normalizeText('  A  \n\t B \t'), 'A\nB');
});

test('maxBlankLines=1 保留一个段间空行', () => {
  assert.equal(PT.normalizeText('A\n\n\nB', { maxBlankLines: 1 }), 'A\n\nB');
  assert.equal(PT.normalizeText('A\n\n\nB', { maxBlankLines: 0 }), 'A\nB');
});

test('关闭段落换行则合并为一行', () => {
  assert.equal(PT.normalizeText(' A \n B \n C ', { keepParagraphBreak: false }), 'A B C');
});

test('表格制表符转空格', () => {
  assert.equal(PT.normalizeText('甲\t乙\t\n丙\t丁\t'), '甲 乙\n丙 丁');
});

test('joinWrappedLines：中文硬换行接回，句末标点不接', () => {
  assert.equal(
    PT.normalizeText('中文被网页硬换行拆开，\n这里应该接回去', { joinWrappedLines: true }),
    '中文被网页硬换行拆开，这里应该接回去'
  );
  assert.equal(
    PT.normalizeText('第一句。\n第二句！', { joinWrappedLines: true }),
    '第一句。\n第二句！'
  );
  assert.equal(
    PT.normalizeText('1. 列表项一\n2. 列表项二', { joinWrappedLines: true }),
    '1. 列表项一\n2. 列表项二'
  );
});

test('边界输入', () => {
  assert.equal(PT.normalizeText(''), '');
  assert.equal(PT.normalizeText(null), '');
  assert.equal(PT.normalizeText('\n\n\n'), '');
  assert.equal(PT.normalizeText('单行文字'), '单行文字');
});
