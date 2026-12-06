import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import { atomicWrite } from './atomic-write.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const defaultDatabasePath = path.join(root, 'data', 'todo.sqlite');

// Одна копия программы работает с одним файлом БД.
function acquireLock(file) {
  const lock = `${file}.lock`;
  if (fs.existsSync(lock)) {
    const pid = Number(fs.readFileSync(lock, 'utf8'));
    let active = true;
    if (Number.isSafeInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); } catch (error) {
        if (error.code === 'ESRCH') active = false;
      }
    }
    if (active) throw new Error('База уже открыта. Остановите другое окно ToDo перед этой операцией.');
    fs.unlinkSync(lock);
  }
  fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
  return () => fs.unlinkSync(lock);
}

export async function openDatabase(file = defaultDatabasePath) {
  file = path.resolve(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const releaseLock = acquireLock(file);
  let db;
  let closed = false;

  try {
    const SQL = await initSqlJs();
    let savedBytes = fs.existsSync(file) ? fs.readFileSync(file) : undefined;
    db = savedBytes ? new SQL.Database(savedBytes) : new SQL.Database();
    db.run('PRAGMA foreign_keys = ON');
    db.run(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

    function save() {
      const bytes = Buffer.from(db.export());
      // sql.js заново открывает БД при export, поэтому включаем внешние ключи снова.
      db.run('PRAGMA foreign_keys = ON');
      atomicWrite(file, bytes);
      savedBytes = bytes;
    }

    function query(sql, parameters = []) {
      const statement = db.prepare(sql);
      try {
        statement.bind(parameters);
        const rows = [];
        while (statement.step()) rows.push(statement.getAsObject());
        return rows;
      } finally {
        statement.free();
      }
    }

    function write(sql, parameters = []) {
      try {
        db.run('BEGIN');
        db.run(sql, parameters);
        const id = query('SELECT last_insert_rowid() AS id')[0].id;
        db.run('COMMIT');
        save();
        return id;
      } catch (error) {
        // Если запись на диск не удалась, возвращаем и память к сохранённому состоянию.
        db.close();
        db = new SQL.Database(savedBytes);
        db.run('PRAGMA foreign_keys = ON');
        throw error;
      }
    }

    const taskSelect = `SELECT t.id, t.title, t.completed,
      t.category_id AS categoryId, c.name AS categoryName,
      t.created_at AS createdAt, t.updated_at AS updatedAt
      FROM tasks t LEFT JOIN categories c ON c.id = t.category_id`;
    const mapTask = (task) => task ? { ...task, completed: Boolean(task.completed) } : null;
    const getTask = (id) => mapTask(query(`${taskSelect} WHERE t.id = ?`, [id])[0]);

    save();

    return {
      file,
      listCategories: () => query('SELECT id, name FROM categories ORDER BY id'),
      categoryExists: (id) => query('SELECT id FROM categories WHERE id = ?', [id]).length > 0,
      listTasks: () => query(`${taskSelect} ORDER BY t.completed, t.id DESC`).map(mapTask),
      getTask,
      createTask(title, categoryId) {
        const id = write('INSERT INTO tasks(title, category_id) VALUES (?, ?)', [title, categoryId]);
        return getTask(id);
      },
      updateTask(id, { title, completed, categoryId }) {
        write(`UPDATE tasks SET title = ?, completed = ?, category_id = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
        [title, Number(completed), categoryId, id]);
        return getTask(id);
      },
      deleteTask: (id) => write('DELETE FROM tasks WHERE id = ?', [id]),
      backup(destination) {
        destination = path.resolve(destination);
        if (destination === file) throw new Error('Копия должна отличаться от рабочего файла.');
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, savedBytes, { flag: 'wx' });
        return destination;
      },
      restore(source) {
        const bytes = fs.readFileSync(path.resolve(source));
        const candidate = new SQL.Database(bytes);
        try {
          const integrity = candidate.exec('PRAGMA integrity_check');
          if (integrity[0]?.values[0]?.[0] !== 'ok') throw new Error('Файл БД повреждён.');
          candidate.exec('SELECT id, name FROM categories');
          candidate.exec('SELECT id, title, completed, category_id, created_at, updated_at FROM tasks');
          if (candidate.exec('PRAGMA foreign_key_check').length) throw new Error('Нарушены связи в БД.');
        } finally {
          candidate.close();
        }
        // Сохраняем текущую БД до восстановления.
        const before = `${file}.before-restore-${Date.now()}.sqlite`;
        fs.writeFileSync(before, savedBytes, { flag: 'wx' });
        atomicWrite(file, bytes);
        db.close();
        db = new SQL.Database(bytes);
        db.run('PRAGMA foreign_keys = ON');
        savedBytes = bytes;
        return before;
      },
      close() {
        if (closed) return;
        closed = true;
        db.close();
        releaseLock();
      },
    };
  } catch (error) {
    if (db) db.close();
    releaseLock();
    throw error;
  }
}
