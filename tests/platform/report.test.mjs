import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  REPORT_TITLE, REPORT_VERSION, buildReportHtml, escapeHtml, suggestedReportFileName,
} from '../../src/platform/report.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/demo-clean.json', import.meta.url), 'utf8'));
const fresh = () => structuredClone(fixture);
const FIXED = '2026-12-17T00:00:00.000Z';

test('报告元数据、转义函数和稳定文件名', () => {
  assert.equal(REPORT_VERSION, '1.0.0');
  assert.equal(REPORT_TITLE, '智居设计 · 智能家居设计方案报告');
  assert.equal(escapeHtml(`<img src="x" onerror='alert(1)'> & 文本`),
    '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp; 文本');
  assert.equal(escapeHtml(null), '');
  assert.equal(suggestedReportFileName('任意方案名', new Date(2026, 11, 17, 10, 31)), 'zhiju-report-20261217-1031.html');
  assert.equal(suggestedReportFileName('任意方案名', new Date(2027, 0, 5, 9, 7)), 'zhiju-report-20270105-0907.html');
});

test('完整离线 HTML：单文件内联样式、无脚本无外链，包含摘要/评分/规则/场景/BOM 全章节', () => {
  const raw = fresh();
  const before = JSON.stringify(raw);
  const html = buildReportHtml(raw, { generatedAt: FIXED });
  assert.equal(JSON.stringify(raw), before, '生成报告不修改输入');
  assert.equal(buildReportHtml(raw, { generatedAt: FIXED }), html, '相同文档与时间完全复现');
  assert.match(html, /^<!DOCTYPE html>\s*<html lang="zh-CN">/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /<style>[\s\S]+@media print[\s\S]+<\/style>/);
  assert.match(html, /<title>两室两厅智能住宅示例 · 设计方案报告<\/title>/);
  assert.equal(/<script\b/i.test(html), false);
  assert.equal(/<link\b/i.test(html), false);
  assert.equal(/\bsrc\s*=/i.test(html), false);
  assert.equal(/@import/i.test(html), false);
  assert.equal(/url\s*\(/i.test(html), false);
  assert.equal(/https?:\/\//i.test(html), false);
  for (const heading of ['一、方案目标与摘要', '二、透明评分卡', '三、规则诊断与修改建议', '四、智能场景就绪度（静态匹配）', '五、统一计价清单（BOM）与预算', '六、假设、边界与复算口径']) {
    assert.equal(html.includes(heading), true, heading);
  }
  assert.match(html, /生成时间：2026-12-17 00:00:00 UTC/);
  assert.equal(html.includes('报告版本 1.0.0'), true);
  assert.equal(html.includes('两室两厅智能住宅示例'), true);
  assert.equal(html.includes('¥78,647'), true);
  assert.equal(html.includes('¥64,000'), true);
  assert.equal(html.includes('¥14,647'), true);
  assert.equal(html.includes('79.1'), true);
  assert.equal(html.includes('均衡加权总分'), false, '报告使用独立语义标题而非照搬面板 DOM');
  assert.equal(html.includes('加权评分 79.1 / 100'), true);
  assert.equal(html.includes('未设置目标预算'), true);
  assert.equal(html.includes('只读当前已采纳方案的一个快照'), true);
  assert.equal(html.includes('不包含未采纳候选、旧版本或撤销历史'), true);
  assert.equal(html.includes('与界面总价同源，对账一致'), true);
  assert.equal(html.includes('固定目录展示价'), true);
  assert.equal(html.includes('非实时报价'), true);
  assert.equal(html.includes('不代表真实舒适度'), true);
  assert.equal(html.includes('不连接真实设备、不执行控制'), true);
  assert.equal(html.includes('四、智能场景就绪度（静态匹配）') && html.includes('回家迎宾') && html.includes('卫浴漏水守护'), true);
  assert.equal(html.includes('部分就绪'), true);
  assert.equal(html.includes('未就绪'), true);
  assert.equal(html.includes('缺少必需设备'), true);
  assert.equal(html.includes('餐椅') && html.includes('dining_chair') && html.includes('¥2,400'), true);
  assert.equal(html.includes('分区小计') && html.includes('分类明细'), true);
  assert.equal(html.includes('合计（47 行明细）'), true);
});

test('报告只快照当前文档：换方案后不泄露上一位名称、对象或金额', () => {
  const first = buildReportHtml(fresh(), { generatedAt: FIXED });
  assert.equal(first.includes('两室两厅智能住宅示例') && first.includes('¥78,647'), true);
  const changed = fresh();
  changed.name = '仅当前方案';
  changed.devices = [];
  const second = buildReportHtml(changed, { generatedAt: FIXED });
  assert.equal(second.includes('仅当前方案'), true);
  assert.equal(second.includes('两室两厅智能住宅示例'), false);
  assert.equal(second.includes('¥78,647'), false);
  assert.equal(second.includes('¥64,000'), true);
  assert.equal(second.includes('23 个设备') || second.includes('0 个设备'), true);
  assert.equal(second.includes('全屋安防') && second.includes('未就绪'), true);
  assert.equal(first.includes('两室两厅智能住宅示例') && first.includes('¥78,647'), true, '之前生成的字符串不被后来调用改写');
  const third = fresh();
  third.name = '预算测试方案';
  third.brief.budgetYuan = 60000;
  const budgeted = buildReportHtml(third, { generatedAt: FIXED });
  assert.equal(budgeted.includes('超出目标 ¥18,647'), true);
  assert.equal(budgeted.includes('预算内'), false);
});

test('用户可控文本全部转义：方案名、房名、设备名与提示不注入 HTML/脚本', () => {
  const doc = fresh();
  doc.name = `<img src=x onerror=alert(1)> & "测试"`;
  doc.rooms[0].name = `<script>alert('房名')</script>`;
  doc.devices[0].name = `"><svg onload=alert(2)>`;
  const html = buildReportHtml(doc, { generatedAt: '<time onmouseover=alert(3)>' });
  assert.equal(/<script\b/i.test(html), false);
  assert.equal(html.includes('<img src=x'), false);
  assert.equal(html.includes('<svg onload'), false);
  assert.equal(html.includes('<time onmouseover'), false);
  assert.equal(html.includes('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;测试&quot;'), true);
  assert.equal(html.includes('&lt;script&gt;alert(&#39;房名&#39;)&lt;/script&gt;'), true);
  assert.equal(html.includes('&quot;&gt;&lt;svg onload=alert(2)&gt;'), true);
  assert.equal(html.includes('&lt;time onmouseover=alert(3)&gt;'), true);
  assert.ok((html.match(/<script\b/gi) || []).length === 0);
});

test('硬冲突方案仍可导出诊断快照，但明确警告总分仅供诊断、不可当作可行推荐', () => {
  const doc = fresh();
  doc.devices[0].x = -1;
  doc.devices[0].y = -1;
  const html = buildReportHtml(doc, { generatedAt: FIXED });
  assert.equal(html.includes('<div class="card"><div class="label">方案可行性</div><div class="value">有硬冲突</div>'), true);
  assert.equal(html.includes('存在硬错误，分数仅供诊断，不代表可行方案'), true);
  assert.equal(html.includes('1 个硬错误'), true);
  assert.equal(html.includes('设备点位须位于某个房间内'), true);
  assert.equal(html.includes('未分区'), true);
  assert.equal(html.includes('规则只检查当前列表可计算的几何与配置覆盖'), true);
});

test('无效文档拒绝生成并给出可读错误；允许已合法输入的 JSON 往返结果', () => {
  const bad = fresh();
  bad.rooms = 'not-an-array';
  assert.throws(() => buildReportHtml(bad), /无法生成报告：/);
  assert.throws(() => buildReportHtml(null), /无法生成报告：/);
  const minimal = fresh();
  minimal.name = '轻量合法方案';
  minimal.items = [];
  minimal.devices = [];
  minimal.brief.budgetYuan = null;
  const html = buildReportHtml(minimal, { generatedAt: FIXED });
  assert.equal(html.includes('轻量合法方案') && html.includes('¥0') && html.includes('未设置'), true);
  assert.equal(html.includes('<script'), false);
});
