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

test('混入的 HTML 标签与实体碎片被清除，只留文字', () => {
  assert.equal(PT.normalizeText('正文<div class="x">文字</div>'), '正文文字');
  assert.equal(PT.normalizeText('正文&lt;p&gt;文字'), '正文文字');
  assert.equal(PT.normalizeText('正文<!-- 注释 -->文字'), '正文文字');
});

test('零散标记与元数据行被剔除', () => {
  assert.equal(
    PT.normalizeText('正文\nart\nsrc\nhttps://cdn.example.com/a.png\n结语'),
    '正文\n结语'
  );
});

test('边界输入', () => {
  assert.equal(PT.normalizeText(''), '');
  assert.equal(PT.normalizeText(null), '');
  assert.equal(PT.normalizeText('\n\n\n'), '');
  assert.equal(PT.normalizeText('单行文字'), '单行文字');
});

/* ---------------- 全角 / 半角标准化 ---------------- */

test('smart：全角字母、数字、空格、数学符号转半角', () => {
  assert.equal(PT.normalizeText('２０２４年１０月'), '2024年10月');
  assert.equal(PT.normalizeText('ＡＢＣ与ｘｙｚ'), 'ABC与xyz');
  assert.equal(PT.normalizeText('全角\u3000空格'), '全角 空格');
  assert.equal(PT.normalizeText('增长％５０'), '增长%50');
});

test('smart：中文语境里的半角标点转全角', () => {
  assert.equal(PT.normalizeText('今天,我们开会.散会!'), '今天，我们开会。散会！');
  assert.equal(PT.normalizeText('注意:别迟到;要带伞?'), '注意：别迟到；要带伞？');
  assert.equal(PT.normalizeText('他说...算了'), '他说……算了');
});

test('smart：英文语境里的全角标点转半角', () => {
  assert.equal(PT.normalizeText('Hello，world！This is ok．'), 'Hello, world! This is ok．');
});

test('smart：数字、时间、网址、版本号不被误改', () => {
  assert.equal(PT.normalizeText('价格１，０００元'), '价格1,000元');
  assert.equal(PT.normalizeText('１２：３０ 开始'), '12:30 开始');
  assert.equal(PT.normalizeText('放大１．５倍'), '放大1.5倍');
  assert.equal(PT.normalizeText('访问 https://example.com/a?b=1 查看'), '访问 https://example.com/a?b=1 查看');
  assert.equal(PT.normalizeText('版本 v1.2.3 发布'), '版本 v1.2.3 发布');
});

test('smart：中文括号成对转全角，代码括号保持原样', () => {
  assert.equal(PT.normalizeText('详情见(图1)说明'), '详情见（图1）说明');
  assert.equal(PT.normalizeText('函数 f(x) 的值'), '函数 f(x) 的值');
});

test('widthMode=half：全部转半角', () => {
  assert.equal(PT.normalizeText('ＡＢＣ，１２３', { widthMode: 'half' }), 'ABC,123');
});

test('widthMode=full：半角转全角', () => {
  assert.equal(PT.normalizeText('abc 123', { widthMode: 'full' }), 'ａｂｃ １２３');
});

test('widthMode=off：不做转换', () => {
  assert.equal(PT.normalizeText('２０２４年,好', { widthMode: 'off' }), '２０２４年,好');
});

test('可选排版：中英文间加空格 / 去汉字间空格', () => {
  assert.equal(PT.normalizeText('使用Chrome浏览器', { cjkSpacing: true }), '使用 Chrome 浏览器');
  assert.equal(PT.normalizeText('这 是 一 段 文 字', { dropCjkSpaces: true }), '这是一段文字');
  assert.equal(PT.normalizeText('使用Chrome浏览器'), '使用Chrome浏览器', '默认不改变');
});

test('统计规范化次数', () => {
  const stats = { widthFixed: 0 };
  PT.normalizeText('２０２４年,好', {}, stats);
  assert.equal(stats.widthFixed, 5); // 4 个全角数字 + 1 个半角逗号
});
