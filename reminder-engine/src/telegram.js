/**
 * What went wrong with a call, sorted by what the engine should do next.
 *   rejected: Telegram said no, so the message was not delivered. Try again.
 *   refused:  this message can never be delivered as written. Don't try again.
 *   unknown:  no answer came back, so it may or may not have been delivered.
 */
export class TelegramError extends Error {
  constructor(message, outcome, retryAfterMs = 0) {
    super(message);
    this.outcome = outcome;
    this.retryAfterMs = retryAfterMs;
  }
}

// These fail before any request leaves this machine.
const NEVER_CONNECTED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);

export class Telegram {
  #url;

  constructor({ token, chatId, apiBase = 'https://api.telegram.org', timeoutMs = 10_000 }) {
    this.#url = `${apiBase}/bot${token}`;
    this.chatId = String(chatId);
    this.timeoutMs = timeoutMs;
  }

  async #call(method, body, timeoutMs = this.timeoutMs) {
    let status, data;
    try {
      const res = await fetch(`${this.#url}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = res.status;
      data = await res.json();
    } catch (err) {
      const code = err.cause?.code ?? err.name;
      // Never put the URL in an error: it holds the bot token.
      throw new TelegramError(`${method}: no answer (${code})`, NEVER_CONNECTED.has(code) ? 'rejected' : 'unknown');
    }
    if (data?.ok) return data.result;
    const outcome = status === 400 ? 'refused' : 'rejected';
    throw new TelegramError(
      `${method}: ${status} ${data?.description ?? ''}`.trim(), outcome,
      (data?.parameters?.retry_after ?? 0) * 1000,
    );
  }

  async send(text, buttons) {
    const body = { chat_id: this.chatId, text: text.slice(0, 4096) };
    if (buttons) {
      body.reply_markup = { inline_keyboard: [buttons.map((b) => ({ text: b.text, callback_data: b.data }))] };
    }
    return (await this.#call('sendMessage', body)).message_id;
  }

  getUpdates(offset, waitSeconds) {
    return this.#call('getUpdates',
      { offset, timeout: waitSeconds, allowed_updates: ['callback_query'] },
      waitSeconds * 1000 + this.timeoutMs);
  }

  answerPress(id, text) {
    return this.#call('answerCallbackQuery', { callback_query_id: id, text });
  }

  editText(messageId, text) {
    return this.#call('editMessageText', { chat_id: this.chatId, message_id: messageId, text });
  }
}
