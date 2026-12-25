import http from 'node:http';
import { NotFound } from './engine.js';

/** A small local API, so agents can report without knowing about Telegram. */
export function createApi(engine) {
  const routes = [
    ['POST', /^\/tasks$/, (_, b) => engine.addTask(b)],
    ['POST', /^\/tasks\/(\w+)\/done$/, (id, b) => engine.completeTask(id, b.result)],
    ['POST', /^\/tasks\/(\w+)\/reschedule$/, (id, b) => engine.rescheduleTask(id, b.dueAt)],
    ['POST', /^\/reminders$/, (_, b) => engine.addReminder(b)],
    ['POST', /^\/problems$/, (_, b) => engine.reportProblem(b)],
    ['POST', /^\/approvals$/, (_, b) => engine.requestApproval(b)],
    ['GET', /^\/approvals\/(\w+)$/, (id) => {
      if (!Object.hasOwn(engine.state.approvals, id)) throw new NotFound(`No such item: ${id}`);
      return engine.state.approvals[id];
    }],
    ['GET', /^\/state$/, () => engine.state],
  ];

  return http.createServer(async (req, res) => {
    const reply = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const { pathname } = new URL(req.url, 'http://localhost');
    const route = routes.find(([m, re]) => m === req.method && re.test(pathname));
    if (!route) return reply(404, { error: 'Not found' });
    // Stops a web page open on the same machine from posting here.
    if (req.method === 'POST' && !/^application\/json\b/.test(req.headers['content-type'] ?? '')) {
      return reply(415, { error: 'Send JSON' });
    }
    try {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 100_000) return reply(413, { error: 'Too large' });
      }
      const result = route[2](route[1].exec(pathname)[1], raw ? JSON.parse(raw) : {});
      reply(200, result);
      if (req.method === 'POST') engine.deliver().catch(() => {}); // don't wait for the next tick
    } catch (err) {
      reply(err instanceof NotFound ? 404 : 400, { error: err.message });
    }
  });
}
