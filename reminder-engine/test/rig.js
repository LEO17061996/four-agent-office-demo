import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeTelegram } from './fake-telegram.js';

const main = fileURLToPath(new URL('../src/index.js', import.meta.url));

/** Runs the real program against the fake Telegram, with short waits. */
export async function rig(t, { onEvent, onLine = () => {}, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-'));
  const r = { dir, fake: await startFakeTelegram({ onEvent }), sleep: (ms) => new Promise((done) => setTimeout(done, ms)) };
  let child = null, port = 0;
  const fakes = [r.fake];

  r.start = async () => {
    child = spawn(process.execPath, [main], {
      env: { PATH: process.env.PATH, TELEGRAM_BOT_TOKEN: 'TEST', TELEGRAM_CHAT_ID: '42', TELEGRAM_API_BASE: r.fake.url, DATA_DIR: dir, PORT: '0', TICK_MS: '100', FIRST_RETRY_MS: '200', POLL_SECONDS: '1', SUMMARY_TIME: '23:59', ...env },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let buffer = '';
    const ready = new Promise((done, fail) => {
      child.once('exit', (code) => fail(new Error(`engine stopped early (${code})`)));
      child.stdout.on('data', (d) => {
        buffer += d;
        const lines = buffer.split('\n'); buffer = lines.pop();
        for (const line of lines) {
          onLine(line);
          if (line.includes(' ready ')) { port = JSON.parse(line.split(' ready ')[1]).port; done(); }
        }
      });
    });
    await ready;
    return child.pid;
  };
  r.kill = async () => { const gone = once(child, 'exit'); child.kill('SIGKILL'); await gone; child = null; };
  r.stop = async () => { const gone = once(child, 'exit'); child.kill('SIGTERM'); await gone; child = null; };
  const call = async (url, init) => { const res = await fetch(`http://127.0.0.1:${port}${url}`, init); const b = await res.json(); if (!res.ok) throw new Error(b.error); return b; };
  r.get = (url) => call(url);
  r.post = (url, body) => call(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  r.fakeAgain = async () => { const f = await startFakeTelegram({ port: r.fake.port, onEvent }); fakes.push(f); return f; };
  r.until = async (check, ms = 8000) => {
    const end = Date.now() + ms;
    while (!(await check())) { if (Date.now() > end) throw new Error(`waited ${ms} ms for ${check}`); await r.sleep(30); }
  };
  r.clean = async () => { if (child) await r.kill(); for (const f of fakes) await f.stop().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true }); };
  t?.after(r.clean);
  return r;
}
