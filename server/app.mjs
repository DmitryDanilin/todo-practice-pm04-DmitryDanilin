import express from 'express';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './database.mjs';

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function readId(value) {
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) {
    throw fail('Некорректный номер задачи.');
  }
  return Number(value);
}

function validateBody(body, store, previous) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('Ожидается объект JSON.');
  const keys = Object.keys(body);
  if (!keys.length || keys.some((key) => !['title', 'completed', 'categoryId'].includes(key))) {
    throw fail('Допустимые поля: title, completed, categoryId.');
  }
  const task = { title: '', completed: false, categoryId: null, ...previous, ...body };
  if (typeof task.title !== 'string' || !task.title.trim() || task.title.trim().length > 200) {
    throw fail('Название должно содержать от 1 до 200 символов.');
  }
  if (typeof task.completed !== 'boolean') throw fail('completed должно быть true или false.');
  if (task.categoryId !== null && (!Number.isSafeInteger(task.categoryId) || !store.categoryExists(task.categoryId))) {
    throw fail('Выберите существующую категорию или значение null.');
  }
  return { title: task.title.trim(), completed: task.completed, categoryId: task.categoryId };
}

export async function createApplication(databasePath) {
  const store = await openDatabase(databasePath);
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(req.get('host') || '')) {
      return next(fail('Разрешён только локальный Host.', 403));
    }
    next();
  });
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const origin = req.get('origin');
    if ((origin && origin !== `${req.protocol}://${req.get('host')}`) || req.get('sec-fetch-site') === 'cross-site') {
      return next(fail('Запросы с другого сайта запрещены.', 403));
    }
    if (['POST', 'PATCH', 'DELETE'].includes(req.method)) {
      if (req.method !== 'DELETE' && !req.is('application/json')) {
        return next(fail('Используйте Content-Type: application/json.', 415));
      }
    }
    next();
  });
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (req, res) => {
    store.listCategories();
    res.json({ status: 'ok', database: 'ready' });
  });
  app.get('/api/categories', (req, res) => res.json(store.listCategories()));
  app.get('/api/tasks', (req, res) => res.json(store.listTasks()));
  app.post('/api/tasks', (req, res) => {
    const task = validateBody(req.body, store);
    if (task.completed) throw fail('Новая задача создаётся невыполненной.');
    res.status(201).json(store.createTask(task.title, task.categoryId));
  });
  app.patch('/api/tasks/:id', (req, res) => {
    const id = readId(req.params.id);
    const previous = store.getTask(id);
    if (!previous) throw fail('Задача не найдена.', 404);
    const task = validateBody(req.body, store, previous);
    res.json(store.updateTask(id, task));
  });
  app.delete('/api/tasks/:id', (req, res) => {
    const id = readId(req.params.id);
    if (!store.getTask(id)) throw fail('Задача не найдена.', 404);
    store.deleteTask(id);
    res.sendStatus(204);
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Такого API-маршрута нет.' }));
  for (const name of ['elmish.js', 'todo-app.js']) {
    app.get('/lib/' + name, (req, res) => res.sendFile(fileURLToPath(new URL('../lib/' + name, import.meta.url))));
  }
  // Только public: БД, резервные копии и исходники недоступны через сайт.
  app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));
  app.use((req, res) => res.status(404).json({ error: 'Страница не найдена.' }));
  app.use((error, req, res, next) => {
    let status = error.status || 500;
    let message = error.message;
    if (error.type === 'entity.parse.failed') message = 'Некорректный JSON.';
    if (error.type === 'entity.too.large') message = 'Запрос слишком большой.';
    if (status >= 500) {
      console.error(error);
      message = 'Не удалось сохранить данные. Проверьте сервер и повторите действие.';
    }
    res.status(status).json({ error: message });
  });
  return { app, store };
}
