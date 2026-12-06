import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { readConfiguration } from '../server/config.mjs';
import { createApplication } from '../server/app.mjs';

async function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-pm04-test-'));
  const { app, store } = await createApplication(path.join(directory, 'todo.sqlite'));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    store.close();
    const relative = path.relative(os.tmpdir(), directory);
    if (path.isAbsolute(relative) || relative.startsWith('..') || !relative.startsWith('todo-pm04-test-')) throw new Error('Небезопасный путь очистки.');
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return { origin, store };
}

test('ПМ04: проверка параметров до открытия БД', () => {
  assert.equal(readConfiguration({}).port, 3000);
  assert.equal(readConfiguration({ PORT: '3104', HOST: 'localhost', TODO_DB_PATH: 'tmp/check.sqlite' }).port, 3104);
  for (const PORT of ['', '0', '-1', '3.2', 'abc', '65536', '1e3']) assert.throws(() => readConfiguration({ PORT }), /PORT/);
  assert.throws(() => readConfiguration({ HOST: '0.0.0.0' }), /HOST/);
  assert.throws(() => readConfiguration({ TODO_DB_PATH: ' ' }), /TODO_DB_PATH/);
});

test('ПМ04: health подтверждает готовность БД без раскрытия пути', async (t) => {
  const { origin } = await fixture(t);
  const response = await fetch(`${origin}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', database: 'ready' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
});


test('ПМ04: временная блокировка rename повторяется, постоянный отказ сохраняет прежний файл', async (t) => {
  const { atomicWrite } = await import('../server/atomic-write.mjs');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-pm04-write-'));
  const file = path.join(directory, 'state');
  try {
    fs.writeFileSync(file, 'old');
    const original = fs.renameSync;
    let attempts = 0;
    const mocked = t.mock.method(fs, 'renameSync', (from, to) => {
      if (++attempts < 3) throw Object.assign(new Error('temporarily locked'), { code: 'EPERM' });
      original(from, to);
    });
    atomicWrite(file, Buffer.from('new'));
    assert.equal(attempts, 3);
    assert.equal(fs.readFileSync(file, 'utf8'), 'new');
    mocked.mock.restore();
    t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('disk error'), { code: 'EIO' }); });
    assert.throws(() => atomicWrite(file, Buffer.from('lost')), /disk error/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'new');
    assert.equal(fs.existsSync(file + '.tmp'), false);
  } finally {
    for (const name of ['state', 'state.tmp']) { const p = path.join(directory, name); if (fs.existsSync(p)) fs.unlinkSync(p); }
    fs.rmdirSync(directory);
  }
});


test('ПМ04: поиск по подстроке игнорирует регистр, крайние пробелы и Unicode-форму', async () => {
  const { filterTasks } = await import('../public/task-filter.mjs');
  const tasks = [{ id: 1, title: 'Отчёт ПМ04', completed: false, categoryId: 1 }, { id: 2, title: 'Coffee café', completed: true, categoryId: null }];
  const before = structuredClone(tasks);
  assert.deepEqual(filterTasks(tasks, { query: '  ОТЧЁТ ' }).map(t => t.id), [1]);
  assert.deepEqual(filterTasks(tasks, { query: 'COFFEE' }).map(t => t.id), [2]);
  assert.deepEqual(filterTasks(tasks, { query: 'cafe\u0301' }).map(t => t.id), [2]);
  assert.deepEqual(filterTasks(tasks, { query: 'нет совпадений' }), []);
  assert.deepEqual(tasks, before);
});

test('ПМ04: поиск совместим со статусом, категорией и пустым запросом', async () => {
  const { filterTasks } = await import('../public/task-filter.mjs');
  const tasks = [{ id: 1, title: 'Отчёт 1', completed: false, categoryId: 1 }, { id: 2, title: 'Отчёт 2', completed: true, categoryId: 1 }, { id: 3, title: '<script>отчёт</script>', completed: false, categoryId: null }];
  assert.deepEqual(filterTasks(tasks, { query: 'отчёт', status: 'active', category: '1' }).map(t => t.id), [1]);
  assert.deepEqual(filterTasks(tasks, { query: '', status: 'completed', category: '1' }).map(t => t.id), [2]);
  assert.deepEqual(filterTasks(tasks, { query: '<script>', category: 'none' }).map(t => t.id), [3]);
  assert.equal(filterTasks(tasks, { query: '  ' }).length, 3);
});


test('ПМ04: посторонний Host и межсайтовые API-запросы отклоняются', async (t) => {
  const { origin } = await fixture(t);
  const http = await import('node:http');
  const status = await new Promise((resolve, reject) => {
    const request = http.get(origin + '/api/tasks', { headers: { Host: 'attacker.invalid' } }, (response) => { response.resume(); response.on('end', () => resolve(response.statusCode)); });
    request.on('error', reject);
  });
  assert.equal(status, 403);
  assert.equal((await fetch(origin + '/api/tasks', { headers: { Origin: 'https://attacker.invalid' } })).status, 403);
  assert.equal((await fetch(origin + '/api/tasks', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await fetch(origin + '/api/tasks')).status, 200);
});

test('ПМ04: JSON, Content-Type, размер и защитные заголовки', async (t) => {
  const { origin, store } = await fixture(t);
  for (const [body, type, status] of [['{', 'application/json', 400], ['title=x', 'text/plain', 415], [JSON.stringify({ title: 'x'.repeat(17000) }), 'application/json', 413]]) {
    const response = await fetch(origin + '/api/tasks', { method: 'POST', headers: { 'Content-Type': type }, body });
    assert.equal(response.status, status);
    const text = JSON.stringify(await response.json());
    assert.ok(!text.includes('stack') && !text.includes('node_modules'));
  }
  assert.deepEqual(store.listTasks(), []);
  const home = await fetch(origin);
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.match(home.headers.get('permissions-policy'), /camera=\(\)/);
  assert.equal(home.headers.get('x-powered-by'), null);
});
