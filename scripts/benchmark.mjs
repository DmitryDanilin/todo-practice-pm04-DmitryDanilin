import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { execFileSync } from 'node:child_process';
import initSqlJs from 'sql.js';
import { createApplication } from '../server/app.mjs';

const root = new URL('../', import.meta.url);
const output = process.argv[2] || new URL('docs/performance.json', root);
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-pm04-bench-'));
const repeats = 30;
const warmup = 5;
const mib = (bytes) => Math.round(bytes / 1048576 * 100) / 100;
const rounded = (n) => Math.round(n * 1000) / 1000;
function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { medianMs: rounded((sorted[14] + sorted[15]) / 2), p95Ms: rounded(sorted[Math.ceil(.95 * sorted.length) - 1]), minMs: rounded(sorted[0]), maxMs: rounded(sorted.at(-1)) };
}
const result = {
  measuredAt: new Date().toISOString(),
  sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  environment: { node: process.version, os: `${os.type()} ${os.release()}`, arch: os.arch(), cpu: os.cpus()[0].model, logicalCpus: os.cpus().length, ramGiB: rounded(os.totalmem() / 1073741824) },
  method: { repeats, warmup, concurrency: 1, transport: 'HTTP loopback; elapsed includes body reading and JSON parsing', memory: 'sampled RSS of one Node process containing server AND benchmark client; not peak or minimum requirement', seed: 'SQLite transaction outside timed sections; synthetic tasks, no user data' },
  workloads: [],
};
try {
  const SQL = await initSqlJs();
  for (const count of [100, 1000, 5000]) {
    const file = path.join(directory, `tasks-${count}.sqlite`);
    const db = new SQL.Database();
    try {
      db.run(fs.readFileSync(new URL('server/schema.sql', root), 'utf8'));
      db.run('BEGIN');
      const statement = db.prepare('INSERT INTO tasks(title, completed, category_id) VALUES (?, ?, ?)');
      try { for (let i = 1; i <= count; i++) statement.run([`Задача ${i}: отчёт ПМ04`, i % 2, i % 3 + 1]); } finally { statement.free(); }
      db.run('COMMIT');
      fs.writeFileSync(file, Buffer.from(db.export()));
    } finally { db.close(); }
    const { app, store } = await createApplication(file);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}`;
    const record = { count, databaseBytes: fs.statSync(file).size, samples: {}, metrics: {}, sampledRssMaxMiB: mib(process.memoryUsage().rss) };
    try {
      for (const operation of ['list', 'update']) {
        const samples = [];
        const cpuStart = process.cpuUsage();
        const wallStart = performance.now();
        for (let i = 0; i < warmup + repeats; i++) {
          const begin = performance.now();
          const response = operation === 'list' ? await fetch(`${url}/api/tasks`) : await fetch(`${url}/api/tasks/1`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ completed: Boolean(i % 2) }) });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const data = await response.json();
          if (operation === 'list' && data.length !== count) throw new Error('Неверное количество задач');
          if (i >= warmup) samples.push(rounded(performance.now() - begin));
          record.sampledRssMaxMiB = Math.max(record.sampledRssMaxMiB, mib(process.memoryUsage().rss));
        }
        const cpu = process.cpuUsage(cpuStart);
        record.samples[operation] = samples;
        record.metrics[operation] = { ...summary(samples), cpuMsIncludingWarmup: rounded((cpu.user + cpu.system) / 1000), wallMsIncludingWarmup: rounded(performance.now() - wallStart) };
      }
      result.workloads.push(record);
      console.log(`${count} tasks: GET median ${record.metrics.list.medianMs} ms; PATCH median ${record.metrics.update.medianMs} ms; RSS sampled ${record.sampledRssMaxMiB} MiB`);
    } finally { await new Promise((resolve) => server.close(resolve)); store.close(); }
  }
  fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
} finally {
  const relative = path.relative(os.tmpdir(), directory);
  if (path.isAbsolute(relative) || relative.startsWith('..') || !relative.startsWith('todo-pm04-bench-')) throw new Error('Небезопасный путь очистки.');
  fs.rmSync(directory, { recursive: true, force: true });
}
