// 用法: npm run check —— 对 functions/ 和根目录 JS 做语法检查
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    if (f === 'node_modules' || f.startsWith('.')) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|mjs)$/.test(f)) files.push(p);
  }
})('.');

let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { bad++; console.error('✗', f, '\n', r.stderr); }
}
console.log(bad ? `${bad} 个文件有语法错误` : `OK：${files.length} 个 JS 文件语法检查通过`);
process.exit(bad ? 1 : 0);
