import path from 'node:path';
import { defaultDatabasePath } from './database.mjs';

export function readConfiguration(env = process.env) {
  const rawPort = env.PORT ?? '3000';
  if (!/^\d+$/.test(rawPort) || Number(rawPort) < 1 || Number(rawPort) > 65535) {
    throw new Error('PORT должен быть целым числом от 1 до 65535.');
  }
  const host = env.HOST ?? '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new Error('HOST должен быть loopback-адресом: 127.0.0.1, localhost или ::1.');
  }
  if (env.TODO_DB_PATH !== undefined && !env.TODO_DB_PATH.trim()) {
    throw new Error('TODO_DB_PATH не должен быть пустым.');
  }
  return { port: Number(rawPort), host, databasePath: path.resolve(env.TODO_DB_PATH ?? defaultDatabasePath) };
}
