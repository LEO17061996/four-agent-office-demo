# Four agents, one working day

A demo of four AI agents that share a task board and report to one person on Telegram, with a small 3D office that shows what each one is doing.

Live page: https://four-agent-office.pages.dev

The page uses sample data and the agents are simulated. It isn't connected to a real Telegram bot or an AI model. The reminder engine is a real program with tests.

## What is in here

`web/` is the page. It plays one sample day with a chat, a task board and an office drawn with Three.js. The board and the office read the same data, so they always agree. When an agent asks for approval, you can press Approve or Reject and the day goes on from there. There is no build step.

`reminder-engine/` is a Node.js program that sends reminders, deadlines, overdue tasks, problems, approval requests and a daily summary to Telegram. It keeps its state on disk, tries again when a send fails, and catches up after a restart. It has 23 tests, and they run against a stand-in for Telegram. I haven't run it with a live bot yet. Its own [README](reminder-engine/README.md) covers the API and what happens when something goes wrong.

## Run it

Open `web/index.html` in a browser. There is nothing to install.

For the reminder engine you need Node 20 or newer:

```
cd reminder-engine
npm test
npm run drill
```

`npm run drill` plays a sample day with a failed send, a rate limit and two crashes. It takes about a minute.

The 3D office uses [Three.js](https://threejs.org), which is under the MIT license.
