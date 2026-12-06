import fs from 'node:fs';

// Замена остаётся атомарной: рабочий файл никогда не удаляется заранее.
// Windows может кратковременно блокировать rename. Ожидание ограничено 385 мс.
export function atomicWrite(file, bytes) {
  const temporary = `${file}.tmp`;
  const delays = [10, 25, 50, 100, 200];
  try {
    fs.writeFileSync(temporary, bytes);
    for (let attempt = 0; ; attempt++) {
      try { fs.renameSync(temporary, file); break; } catch (error) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= delays.length) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delays[attempt]);
      }
    }
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}
