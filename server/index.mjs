import { createApplication } from './app.mjs';

import { readConfiguration } from './config.mjs';

try {
  const { port, host, databasePath } = readConfiguration();
  const { app, store } = await createApplication(databasePath);
  const server = app.listen(port, host, () => {
    console.log(`\nToDo запущен: http://${host.includes(':') ? '[' + host + ']' : host}:${port}`);
    console.log('Откройте этот адрес в браузере. Для остановки нажмите Ctrl+C.\n');
  });
  server.on('error', (error) => {
    store.close();
    console.error(error.code === 'EADDRINUSE' ? 'Порт занят. Закройте другое окно ToDo.' : error.message);
    process.exitCode = 1;
  });
  function shutdown() {
    server.close(() => {
      store.close();
      process.exit(0);
    });
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('exit', () => store.close());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
