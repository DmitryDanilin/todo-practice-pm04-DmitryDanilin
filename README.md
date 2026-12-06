# Мои задачи — производственная практика ПМ.04

[![Tests](https://github.com/DmitryDanilin/todo-practice-pm04-DmitryDanilin/actions/workflows/tests.yml/badge.svg)](https://github.com/DmitryDanilin/todo-practice-pm04-DmitryDanilin/actions/workflows/tests.yml)

Учебный проект Данилина Дмитрия Александровича по ПМ.04 «Сопровождение и обслуживание программного обеспечения компьютерных систем». Продолжение ToDoList из ПМ.02/ПМ.11: выполнены настройка и проверка обслуживания, измерения, поиск по названию, повышение надёжности записи и защита локального доступа.

## Происхождение и готовые функции

[Исходный репозиторий ПМ.02/ПМ.11](https://github.com/DmitryDanilin/todo-practice-pm02-pm11-DmitryDanilin), исходный коммит [`07c4ce4`](https://github.com/DmitryDanilin/todo-practice-pm02-pm11-DmitryDanilin/commit/07c4ce4341822796680c1adba144dcfdd9e3497c). История сохранена в самостоятельном репозитории; это не GitHub Fork.

Ранее реализованы CRUD задач, категории, статусы, SQLite, HTTP API, резервные копии и учебный экран model → update → view. Новое в ПМ.04: конфигурационная диагностика и health; повторы атомарной замены при временной блокировке Windows; текстовый поиск, совместимый с фильтрами; проверка Host/Origin/Sec-Fetch-Site и дополнительные заголовки; воспроизводимые измерения и CLI-проверка восстановления.

Выбранный учебник: [dwyl — JavaScript Todo List](https://github.com/dwyl/javascript-todo-list-tutorial), из [Project Based Learning](https://github.com/practical-tutorials/project-based-learning#javascript). Атрибуция стороннего lib/elmish.js сохранена в [NOTICE](NOTICE.md) и [LICENSE](LICENSE).

## Запуск

Нужны Node.js 20+, npm и современный браузер. Проверено: Windows x64, Node.js 24.22.3, npm 10.7.0. Отдельный сервер SQLite и GPU не нужны.

```text
git clone https://github.com/DmitryDanilin/todo-practice-pm04-DmitryDanilin.git
cd todo-practice-pm04-DmitryDanilin
npm ci
npm test
npm run doctor
npm start
```

Открыть http://127.0.0.1:3000. Стоп — Ctrl+C. База `data/todo.sqlite` создаётся при первом запуске. Учебный экран http://127.0.0.1:3000/tutorial.html хранит отдельный список в LocalStorage. Авторизации нет, логин и пароль не требуются. Публичный деплой не выполнялся.

## Работа со списком

Добавить название и категорию → при необходимости изменить → отметить выполнение → найти по части названия и/или выбрать статус и категорию → удалить. Поиск игнорирует регистр и пробелы по краям, работает в уже загруженном списке и не изменяет БД. «Сбросить» очищает только поиск. Счётчики статусов показывают весь список, строка «Показано» — число совпадений.

[Требования и критерии приёмки](docs/change-request.md). Реальные снимки синтетических задач: [до](docs/pm04-before.png), [после](docs/pm04-after.png), [поиск](docs/pm04-search.png), [390 px](docs/pm04-mobile.png), [HTML как текст](docs/pm04-safe-text.png).

## Настройка и обслуживание

| Параметр | По умолчанию | Назначение |
| --- | --- | --- |
| HOST | 127.0.0.1 | Только loopback: 127.0.0.1, localhost, ::1 |
| PORT | 3000 | Целое 1–65535 |
| TODO_DB_PATH | data/todo.sqlite | Файл SQLite; относительный путь от текущего каталога |

`npm run doctor` проверяет параметры и доступность каталога БД; `/api/health` возвращает status=ok, database=ready без раскрытия пути. Проверка doctor не гарантирует, что порт свободен.

Перед копированием и восстановлением остановить сервер, использовать тот же TODO_DB_PATH:

```text
npm run backup
npm run restore -- "backups/имя-копии.sqlite"
npm start
```

Восстановление проверяет целостность/связи и оставляет страховочную копию старой БД. `npm run check:maintenance` воспроизводит пять проверок на отдельной синтетической БД, включая реальный CLI backup/restore. [Инструкция](docs/operations.md), [протокол](docs/maintenance-check.json).

## Производительность

`npm run benchmark` создаёт временные синтетические БД: 100/1000/5000 задач; по 5 прогревочных и 30 измеряемых GET и PATCH, последовательно. Пользовательская БД не используется.

| Задач | GET median / p95, ms | PATCH median / p95, ms | RSS sampled, MiB |
| --- | --- | --- | --- |
| 100 | 5.424 / 60.108 | 10.97 / 47.227 | 82.13 |
| 1000 | 42.029 / 94.296 | 10.142 / 51.222 | 102.52 |
| 5000 | 128.608 / 240.159 | 10.756 / 61.133 | 210.07 |

RSS относится к одному процессу с сервером и клиентом измерений и не является минимальным требованием. Для испытанных объёмов рекомендован запас 512 MiB свободной памяти под процесс; браузер учитывается отдельно. Полный список и JSON требуют O(n), сортировка — до O(n log n), фильтрация с ограниченными длинами строк — O(n), сохранение sql.js экспортирует весь файл O(B). [Методика, среда, расчёты и ограничения](docs/performance.md), [180 исходных наблюдений](docs/performance.json).

## Защита и ограничения

Локальный Host, Origin/Sec-Fetch-Site, JSON до 16 KiB, серверная валидация, параметры SQL, текстовые DOM-узлы, CSP/nosniff/X-Frame-Options/Permissions-Policy. БД, копии, node_modules и журналы исключены из Git; через HTTP доступны только public и разрешённые lib-файлы. Атомарная замена повторяется при временной блокировке до пяти раз (до 385 ms ожидания), без удаления рабочего файла заранее.

Учётных записей, восстановления пароля и шифрования БД нет. Доступ ограничивается учётной записью и правами ОС; другие программы этого пользователя могут обращаться к API. Это локальный учебный продукт. [Меры, подтверждения и ограничения](docs/security.md).

## Итоговые проверки

- `npm test`: 40 проверок Tape/JSDOM и 14 тестов node:test — успешно.
- Chrome: 12 сценариев — успешно, включая поиск с CRUD, клавиатуру, 390 px, безопасный текст, обрыв сети и повторную загрузку. [Протокол](docs/pm04-browser-qa.json).
- CLI обслуживания: 5 проверок — успешно. [Протокол](docs/maintenance-check.json).
- `npm audit --omit=dev`: 0 известных уязвимостей. [JSON](docs/audit-production.json).
- Полный npm audit: 2 moderate в цепочке glob/Tape; принудительное понижение Tape до 2.x не применено. [JSON](docs/audit-full.json). Это остающееся ограничение тестовых зависимостей.
- GitHub Actions выполняет установку, тесты и production-аудит; текущий статус показан бейджем сверху. Оценка Qlty старого репозитория не переносится на этот проект.

## Структура и API

| Путь | Назначение |
| --- | --- |
| lib/ | Унаследованное учебное ядро model/update/view и Elmish |
| public/ | Основной UI, поиск, учебный экран |
| server/config.mjs, scripts/doctor.mjs | Параметры запуска и диагностика |
| server/app.mjs | HTTP API, валидация, защита и статика |
| server/database.mjs, schema.sql, atomic-write.mjs | SQLite, связи, сохранение, блокировка, backup/restore |
| scripts/benchmark.mjs | Измерения на синтетических БД |
| scripts/maintenance-check.mjs | Проверка CLI и восстановления |
| test/, tests/ | Автоматические проверки |
| docs/ | Требования, методики, протоколы и снимки |

API: `GET /api/health`, `GET /api/categories`, `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/:id`, `DELETE /api/tasks/:id`. Название 1–200 символов после trim; completed — boolean; categoryId — существующий ID или null. Ошибки 400/403/404/413/415 возвращаются в JSON без stack.

## История ПМ.04

| Коммит | Изменение |
| --- | --- |
| 5ed4e29 | Исходная история, README, план и контроль версии |
| 68b1b12 | Конфигурация, doctor и health |
| 5bbdef2 | Исправление временного отказа атомарной записи |
| 0616083 | Скрипт, методика и реальные измерения |
| fcb035b | Поиск, требования и браузерные проверки |
| 9365dc2 | Защита, аудит зависимостей и CLI-восстановление |

[Полная история](https://github.com/DmitryDanilin/todo-practice-pm04-DmitryDanilin/commits/master/). Каждый этап содержит обновление README. [Карта соответствия ПМ.04](docs/pm04-plan.md). Старые GIF/схемы и docs/development-log.md относятся к ПМ.02/ПМ.11; актуальные подтверждения ПМ.04 перечислены выше.


