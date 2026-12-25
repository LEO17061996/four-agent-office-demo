import http from 'node:http';

/**
 * Stands in for api.telegram.org on this machine. `script` holds what to do with
 * the next sendMessage calls, in order:
 *   'fail'  answer 502 the way Telegram does, nothing delivered
 *   'busy'  answer 429 with retry_after 1
 *   'bad'   answer 400, the message can't be delivered as written
 *   'drop'  deliver, then cut the connection without answering
 *   'hang'  deliver, then never answer
 * With an empty script it delivers and answers normally.
 */
export async function startFakeTelegram({ port = 0, onEvent = () => {} } = {}) {
  const fake = { script: [], calls: 0, delivered: [], edits: [], answers: [], updates: [] };
  let nextUpdate = 1;

  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    const method = req.url.split('/').pop();
    const reply = (code, data) => {
      if (res.destroyed) return;
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const ok = (result) => reply(200, { ok: true, result });

    if (method === 'sendMessage') {
      fake.calls += 1;
      const act = fake.script.shift() ?? 'ok';
      const errors = {
        fail: [502, { ok: false, description: 'Bad Gateway' }],
        busy: [429, { ok: false, description: 'Too Many Requests', parameters: { retry_after: 1 } }],
        bad: [400, { ok: false, description: 'Bad Request: message text is empty' }],
      };
      if (errors[act]) { onEvent(act, body.text); return reply(...errors[act]); }
      const message = { message_id: fake.delivered.length + 1, chat: { id: body.chat_id }, text: body.text, buttons: body.reply_markup?.inline_keyboard[0], at: Date.now() };
      fake.delivered.push(message);
      onEvent(act, body.text);
      if (act === 'hang') return undefined;
      if (act === 'drop') return res.destroy();
      return ok(message);
    }
    if (method === 'getUpdates') {
      const find = () => fake.updates.filter((u) => u.update_id >= body.offset);
      for (let i = 0; i < 20 && !find().length && !res.destroyed; i++) await new Promise((r) => setTimeout(r, 50));
      return ok(find());
    }
    if (method === 'answerCallbackQuery') { fake.answers.push(body.text); return ok(true); }
    if (method === 'editMessageText') { fake.edits.push(body); return ok(true); }
    return reply(404, { ok: false, description: 'Not Found' });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));

  fake.port = server.address().port;
  fake.url = `http://127.0.0.1:${fake.port}`;
  fake.texts = () => fake.delivered.map((m) => m.text);
  fake.press = (message, label, chatId = message.chat.id) => fake.updates.push({
    update_id: nextUpdate++,
    callback_query: { id: `cb${nextUpdate}`, data: message.buttons.find((b) => b.text === label).callback_data, message: { message_id: message.message_id, chat: { id: chatId } } },
  });
  fake.stop = () => new Promise((r) => { server.close(r); server.closeAllConnections(); });
  return fake;
}
