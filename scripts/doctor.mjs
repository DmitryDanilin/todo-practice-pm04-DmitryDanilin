import fs from 'node:fs';
import path from 'node:path';
import { readConfiguration } from '../server/config.mjs';

try {
  if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Нужен Node.js 20 или новее.');
  const config = readConfiguration();
  let directory = path.dirname(config.databasePath);
  while (!fs.existsSync(directory)) directory = path.dirname(directory);
  fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK);
  if (fs.existsSync(config.databasePath)) fs.accessSync(config.databasePath, fs.constants.R_OK | fs.constants.W_OK);
  console.log(JSON.stringify({ node: process.version, ...config, directoryAccess: 'read/write', status: 'ok' }, null, 2));
  console.log('Конфигурация проверена. Запуск: npm start. Проверка сервера: GET /api/health.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
