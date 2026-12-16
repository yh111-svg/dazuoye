// 阶段 3 可复现实验：用真实核心函数评估七房示例，不模拟或硬编码候选结果。
// 运行：node tools/stage3-experiment.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCandidates, DEFAULT_GENERATOR_SEED } from '../src/core/generate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/demo-clean.json'), 'utf8'));

const cases = [
  { label: '均衡 / 未设预算', priority: 'balanced', budgetYuan: null },
  { label: '舒适优先 / 未设预算', priority: 'comfort', budgetYuan: null },
  { label: '安全优先 / 未设预算', priority: 'safety', budgetYuan: null },
  { label: '预算优先 / 未设预算', priority: 'budget', budgetYuan: null },
  { label: '安全优先 / 预算 50000', priority: 'safety', budgetYuan: 50000 },
  { label: '安全优先 / 预算 80000', priority: 'safety', budgetYuan: 80000 },
  { label: '安全优先 / 预算 100000', priority: 'safety', budgetYuan: 100000 }
];

console.log('# 阶段 3 候选实验结果（真实函数输出）');
console.log('fixture=' + fixture.name + '; priority/预算只覆盖在读入副本上; seed=' + DEFAULT_GENERATOR_SEED);
for (const entry of cases) {
  const input = structuredClone(fixture);
  input.brief.priority = entry.priority;
  input.brief.budgetYuan = entry.budgetYuan;
  const result = generateCandidates(input);
  console.log('\n## ' + entry.label);
  console.log('status=' + result.status + '; baseScore=' + result.base.evaluation.score
    + '; baseTotalYuan=' + result.base.totalYuan + '; candidates=' + result.candidates.length
    + '; excluded=' + result.excluded.length);
  console.log('| 排名 | 画像 | 总分 | 总价(元) | 相对原案(元) | 改动数 | 预算标签 |');
  console.log('|---:|---|---:|---:|---:|---:|---|');
  for (const candidate of result.candidates) {
    const budget = candidate.withinBudget === null ? '未设预算' : (candidate.withinBudget ? '预算内' : '超预算');
    const delta = candidate.deltaYuan > 0 ? '+' + candidate.deltaYuan : String(candidate.deltaYuan);
    console.log('| ' + candidate.rank + ' | ' + candidate.profileLabel + ' `' + candidate.profile + '` | '
      + candidate.evaluation.score.toFixed(2) + ' | ' + candidate.totalYuan + ' | ' + delta + ' | '
      + candidate.changes.length + ' | ' + budget + ' |');
  }
  for (const skipped of result.excluded) console.log('- 跳过 `' + skipped.profile + '`：' + skipped.reason);
}
