import fs from 'node:fs';
import path from 'node:path';

const EMPTY = () => ({
  version: 1, nextId: 1, tasks: {}, reminders: {}, approvals: {}, outbox: [],
  summary: { lastDay: null }, updatesOffset: 0,
});
const KEEP_BACKUPS = 7;

/**
 * State in one JSON file. Each save writes a new file, flushes it to disk and
 * renames it over the old one, so a crash leaves the old state or the new one.
 */
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'state.json');
    this.lock = path.join(dir, 'engine.lock');
    fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
    this.#takeLock();
    this.state = this.#load();
    this.#backup();
  }

  // Two engines on one data folder would send everything twice.
  #takeLock() {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fs.writeFileSync(this.lock, String(process.pid), { flag: 'wx' });
        return;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
        const pid = Number(fs.readFileSync(this.lock, 'utf8'));
        // In a container the restarted engine can get the same pid as before.
        if (pid && pid !== process.pid && isRunning(pid)) {
          throw new Error(`Another engine (pid ${pid}) is using ${this.dir}`);
        }
        fs.rmSync(this.lock, { force: true });
      }
    }
    throw new Error(`Could not lock ${this.dir}`);
  }

  #load() {
    if (!fs.existsSync(this.file)) return EMPTY();
    // A damaged file stops the engine on purpose. Starting empty would look
    // fine while every reminder was gone. The README says how to restore.
    try {
      return { ...EMPTY(), ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch (err) {
      throw new Error(`${this.file} can't be read (${err.message}). Restore a copy from backups/.`);
    }
  }

  #backup() {
    if (!fs.existsSync(this.file)) return;
    const dir = path.join(this.dir, 'backups');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(this.file, path.join(dir, `state-${stamp}.json`));
    const old = fs.readdirSync(dir).filter((f) => f.startsWith('state-')).sort();
    for (const f of old.slice(0, -KEEP_BACKUPS)) fs.rmSync(path.join(dir, f));
  }

  save() {
    const tmp = `${this.file}.tmp`;
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeFileSync(fd, JSON.stringify(this.state, null, 1));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.file);
  }

  id(prefix) {
    return `${prefix}${this.state.nextId++}`;
  }

  close() {
    fs.rmSync(this.lock, { force: true });
  }
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}
