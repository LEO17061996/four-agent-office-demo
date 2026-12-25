# Agent reminder engine

A small Node.js program that sends messages from AI agents to one person on Telegram: personal reminders, deadlines, overdue tasks, finished tasks, problems, approval requests and a daily summary.

It has no dependencies and needs Node 20 or newer. State is one JSON file on disk.

This is a sample. It has been tested against a stand-in for Telegram that runs on the same machine. It hasn't been run with a live bot, and it isn't connected to Paperclip or to an AI model yet.

## Run it

1. Copy `.env.example` to `.env` and fill in the bot token and your chat id.
2. Start it:

```
node --env-file=.env src/index.js
```

To try it without a bot, run `npm run drill`. It takes about a minute.

## How agents use it

Agents talk to a local HTTP API on port 8787. It only listens on 127.0.0.1.

```
POST /tasks                {"agent": "Market Research", "title": "Compare prices", "dueAt": "2027-01-11T11:00:00+01:00",
                            "remindBeforeMin": [60], "overdueEveryMin": 120, "overdueMax": 5}
POST /tasks/t1/done        {"result": "11 shops compared"}
POST /tasks/t1/reschedule  {"dueAt": "2027-01-11T15:00:00+01:00"}
POST /problems             {"agent": "Market Research", "text": "One shop blocks the price check"}
POST /approvals            {"agent": "Business Development", "question": "Send the intro email?"}
GET  /approvals/a4         has "status": "waiting", "approved" or "rejected"
POST /reminders            {"text": "Call the accountant", "at": "2027-01-11T09:00:00+01:00", "repeat": "daily"}
GET  /state                everything the engine knows
```

There is no password on this API. Any program on the same machine can call it. If the agents run on another machine, it needs a login first.

## What happens when something goes wrong

A message is written to disk before it is sent, and marked as sent only when Telegram answers with a message id.

If Telegram returns an error, the message waits 5 seconds and goes again, then 10, 20 and so on up to 10 minutes. It never gives up. If Telegram says it is getting too many messages, everything waits as long as it asks. A message Telegram refuses as invalid (error 400) is logged and dropped, so it can't block the rest.

If the program was off when something fell due, it catches up at the next start. Several missed warnings about one task become one message. A missed daily reminder is sent once, however many days were missed. A summary is only sent on its own day.

If the program stops, or the connection drops, after a message left and before Telegram answered, there's no way to ask Telegram whether it arrived. The engine sends it again with a line that says you may have it already. So a repeat is possible in this one case. The other choice was to risk losing the reminder.

Buttons only work from the chat id in the settings. The first answer counts and later presses change nothing.

Two engines can't use the same data folder. The second one stops with an error.

## Backups

Each start copies the state to `data/backups/` and keeps the last 7 copies. If `state.json` is damaged, the engine refuses to start. Stop it, copy the newest good backup over `state.json`, and start again. Anything added since that backup is gone.

## Tests

`npm test` runs 23 tests. Eighteen check the rules on a clock the test controls, including the night the clocks change in Spain. Five start the real program, kill it with `kill -9` at a bad moment and start it again.

`npm run drill` plays a sample day with a failed send, a rate limit, two kills and a lost answer, and prints both sides. Output from the last runs is in `logs/`.

## Limits

One owner and one chat. Reminder times need a time zone. The state file is rewritten on each change, which is fine for hundreds of tasks and would be slow for tens of thousands.
