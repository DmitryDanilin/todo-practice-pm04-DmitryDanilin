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
