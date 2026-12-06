import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createApplication } from '../server/app.mjs';
import { openDatabase } from '../server/database.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-pm04-maintenance-'));
const file = path.join(directory, 'todo.sqlite');
const env = { ...process.env, HOST: '127.0.0.1', PORT: '3104', TODO_DB_PATH: file };
const checks = [];
let backup;
let store;
try {
  const doctor = JSON.parse(execFileSync(process.execPath, ['scripts/doctor.mjs'], { cwd: root, env, encoding: 'utf8' }).split('\nКонфигурация')[0]);
  assert.equal(doctor.status, 'ok');
  checks.push('doctor: HOST/PORT/TODO_DB_PATH и права каталога — OK');
  store = await openDatabase(file);
  store.createTask('Контрольная задача ПМ04', 1);
  store.close();
  const backupOutput = execFileSync(process.execPath, ['scripts/database-tools.mjs', 'backup'], { cwd: root, env, encoding: 'utf8' });
  backup = backupOutput.match(/Копия создана: (.+)/u)[1].trim();
  assert.equal(path.dirname(backup), path.join(root, 'backups'));
  assert.equal(fs.readFileSync(backup).subarray(0, 15).toString(), 'SQLite format 3');
  checks.push('CLI backup после остановки: настоящая SQLite-копия — OK');
  store = await openDatabase(file);
  store.createTask('Временная вторая задача', null);
  store.close();
  execFileSync(process.execPath, ['scripts/database-tools.mjs', 'restore', backup], { cwd: root, env, encoding: 'utf8' });
  store = await openDatabase(file);
  assert.equal(store.listTasks().length, 1);
  assert.equal(store.listTasks()[0].title, 'Контрольная задача ПМ04');
  assert.ok(fs.readdirSync(directory).some((name) => name.includes('before-restore')));
  store.close();
  checks.push('CLI restore: одна исходная задача и страховочная копия — OK');
  const { app, store: restarted } = await createApplication(file);
  store = restarted;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    assert.deepEqual(await (await fetch(origin + '/api/health')).json(), { status: 'ok', database: 'ready' });
    assert.equal((await (await fetch(origin + '/api/tasks')).json()).length, 1);
    checks.push('Повторный запуск HTTP: health=ok, восстановленные данные доступны — OK');
    assert.throws(() => execFileSync(process.execPath, ['scripts/database-tools.mjs', 'backup'], { cwd: root, env, stdio: 'pipe' }), /Command failed/);
    checks.push('CLI backup при открытой БД отклоняется блокировкой — OK');
  } finally { await new Promise((resolve) => server.close(resolve)); }
  fs.writeFileSync(new URL('../docs/maintenance-check.json', import.meta.url), JSON.stringify({ checkedAt: new Date().toISOString(), node: process.version, syntheticData: true, checks, result: 'passed' }, null, 2) + '\n');
  console.log(checks.join('\n'));
} finally {
  store?.close();
  if (backup && path.dirname(backup) === path.join(root, 'backups')) fs.unlinkSync(backup);
  const relative = path.relative(os.tmpdir(), directory);
  if (path.isAbsolute(relative) || relative.startsWith('..') || !relative.startsWith('todo-pm04-maintenance-')) throw new Error('Небезопасный путь очистки.');
  fs.rmSync(directory, { recursive: true, force: true });
}
