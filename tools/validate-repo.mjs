#!/usr/bin/env node
// 零依赖仓库自检：任务唯一真相的结构/引用，以及文档中的本地文件链接。
// 用法：node tools/validate-repo.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const rel = (p) => path.relative(root, p).replaceAll('\\', '/');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const existsFile = (p) => {
  try { return fs.statSync(p).isFile(); } catch { return false; }
};

function collectFiles(dir, predicate, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'dist'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, predicate, out);
    else if (predicate(full)) out.push(full);
  }
  return out;
}

// 1) 任务清单必须是可解析 JSON，并满足静态协同约束。
let data;
try {
  data = readJson(path.join(root, 'docs/tasks/tasks.json'));
} catch (error) {
  errors.push(`tasks.json 解析失败：${error.message}`);
}

if (data) {
  assert.equal(data.schemaVersion, 1);
  const statuses = new Set(data.statusValues);
  const members = data.members ?? {};
  const tasks = Array.isArray(data.tasks) ? data.tasks : [];
  const stages = new Map((data.stages ?? []).map((s) => [s.id, s]));
  const ids = new Set();
  if (!Array.isArray(data.tasks) || tasks.length === 0) errors.push('tasks 为空或非数组');
  const stageStatuses = new Set(['pending', 'in_progress', 'review', 'done']);
  for (const stage of stages.values()) {
    if (!stageStatuses.has(stage.status)) errors.push(`${stage.id} 阶段状态无效：${stage.status}`);
    if (['review', 'done'].includes(stage.status)) {
      const stageTasks = tasks.filter((t) => t.stage === stage.id);
      if (!stageTasks.some((t) => ['review', 'done'].includes(t.status))) {
        errors.push(`${stage.id} 已交付/待评审但没有任何对应任务证据`);
      }
    }
  }
  let previousStage = -1;
  for (const task of tasks) {
    if (!task.id || ids.has(task.id)) errors.push(`任务 id 缺失或重复：${task.id}`);
    else ids.add(task.id);
    if (!statuses.has(task.status)) errors.push(`${task.id} 状态无效：${task.status}`);
    if (!stages.has(task.stage)) errors.push(`${task.id} 阶段不存在：${task.stage}`);
    const stageNum = Number(String(task.stage).slice(1));
    if (stageNum < previousStage) errors.push(`任务顺序未按阶段分组：${task.id}`);
    previousStage = Math.max(previousStage, stageNum);
    if (!(task.owner in members) && task.owner !== '全员') errors.push(`${task.id} owner未知：${task.owner}`);
    if (task.owner in members && task.role !== members[task.owner].role) errors.push(`${task.id} role与成员表不一致`);
    for (const field of ['title', 'executor', 'reviewer', 'due', 'acceptance']) {
      if (typeof task[field] !== 'string' || !task[field].trim()) errors.push(`${task.id} 缺少${field}`);
    }
    if (!Array.isArray(task.deliverables) || task.deliverables.length === 0) errors.push(`${task.id} 无交付物`);
    if (!Array.isArray(task.evidence)) errors.push(`${task.id} evidence不是数组`);
    if (!Array.isArray(task.dependsOn)) errors.push(`${task.id} dependsOn不是数组`);
  }
  // 依赖引用与环检测；依赖必须存在，且不能排到更晚的阶段（跨阶段倒置提示）。
  const graph = new Map(tasks.map((t) => [t.id, t.dependsOn ?? []]));
  for (const task of tasks) {
    for (const dep of graph.get(task.id)) {
      if (!ids.has(dep)) errors.push(`${task.id} 依赖不存在：${dep}`);
      if (dep === task.id) errors.push(`${task.id} 依赖自身`);
      const depTask = tasks.find((t) => t.id === dep);
      if (depTask && Number(depTask.stage.slice(1)) > Number(task.stage.slice(1))) {
        errors.push(`${task.id} 依赖了更晚阶段：${dep}`);
      }
    }
  }
  const color = new Map();
  const visit = (id) => {
    if (color.get(id) === 1) { errors.push(`任务依赖存在环：${id}`); return; }
    if (color.get(id) === 2) return;
    color.set(id, 1);
    for (const dep of graph.get(id) ?? []) if (ids.has(dep)) visit(dep);
    color.set(id, 2);
  };
  for (const id of ids) visit(id);
  for (const task of tasks) {
    for (const evidence of task.evidence ?? []) {
      const target = path.resolve(root, evidence);
      if (!target.startsWith(root + path.sep) || !existsFile(target)) errors.push(`${task.id} 证据不存在：${evidence}`);
    }
    // done=已核验；review=已有实现/执行证据但等待责任人复核，二者都必须能指向实际证据。
    if (['review', 'done'].includes(task.status) && (!task.evidence || task.evidence.length === 0)) errors.push(`${task.id} 已交付/待评审但无证据`);
  }
  const counts = Object.fromEntries([...statuses].map((s) => [s, tasks.filter((t) => t.status === s).length]));
  console.log(`tasks: ${tasks.length} 项；状态 ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join('，')}`);
  console.log(`stages: ${[...stages.values()].map((s) => `${s.id}=${s.status}`).join('，')}`);
  console.log(`tasks: ${stages.size} 个阶段；${Object.keys(members).length} 位成员；ID/依赖/阶段/证据引用检查完成`);
}

// 2) Markdown 本地链接检查（忽略代码块、页内锚点、http(s) 外链）。
const markdownFiles = [
  path.join(root, 'README.md'),
  ...collectFiles(path.join(root, 'docs'), (p) => p.endsWith('.md')),
];
let checkedLinks = 0;
for (const file of markdownFiles) {
  const text = fs.readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '');
  const re = /!?\[[^\]]*\]\(([^)]+)\)/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    let target = match[1].trim().replace(/^<|>$/g, '');
    if (!target || target.startsWith('#') || /^(https?:|mailto:)/i.test(target)) continue;
    target = target.split('#')[0];
    if (!target) continue;
    let decoded;
    try { decoded = decodeURIComponent(target); } catch { errors.push(`${rel(file)} 链接URL编码无效：${target}`); continue; }
    const resolved = path.resolve(path.dirname(file), decoded);
    if (!resolved.startsWith(root + path.sep) || !existsFile(resolved)) errors.push(`${rel(file)} 本地链接不存在：${target}`);
    checkedLinks += 1;
  }
}
console.log(`docs: ${markdownFiles.length} 个Markdown文件；检查本地文件链接 ${checkedLinks} 个`);

const htmlPath = path.join(root, 'index.html');
if (!existsFile(htmlPath)) errors.push('缺少 index.html');
else console.log(`entry: index.html ${fs.statSync(htmlPath).size} bytes`);

if (errors.length) {
  console.error(`\n校验失败：${errors.length} 项`);
  for (const e of errors) console.error(` - ${e}`);
  process.exitCode = 1;
} else {
  console.log('OK：任务结构/引用与文档本地链接全部通过（此脚本不运行应用测试）。');
}
