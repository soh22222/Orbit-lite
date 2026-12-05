# Orbit Lite

**Async collaboration for teams spread across time zones and languages, inside Slack.**

Orbit Lite is the open-source, Slack-native slice of [Orbit](https://sohee.me/projects/orbit), a design project about making distance feel smaller for global teams. It does three things:

| | Command | What it does |
|---|---|---|
| 🌗 | `/overlap` | Finds the **golden window**: when everyone's working hours overlap. If there is none, shows the best partial overlap and who is outside their hours. |
| 💬 | `/tone` | Rewrites a draft so it **lands the way you mean** (friendly, polite, concise, softer, clear & direct), optionally in another language, then sends it under your name. |
| 🔎 | **Check tone** (message shortcut) | Explains how a message you received **likely comes across**, and helps you draft a reply. Great when you're reading in your second language. |
| 🌙 | `/handoff` | Ends your day with **done / stuck on / up next**, tagged for the people who pick it up, with an **I'm on it** button so you know someone took it while you slept. |

`/overlap` and `/handoff` work without AI. `/tone`, Check tone and handoff polishing use the Anthropic API.

## Why

Interviews with people on distributed teams kept surfacing the same friction:

- A question sent at the end of your day sits unanswered overnight.
- The few overlapping hours get spent catching up instead of deciding.
- Writing in a second language, you worry about how your tone lands, and you over-read the tone of others.

Orbit Lite tackles each one with the smallest possible tool, in the place teams already talk.

## Usage

```
/overlap                    everyone in this channel
/overlap @mina @jonas       you plus the people you mention
/overlap hours 10-19        set your working hours (your local time)
/overlap demo               try it with sample teammates (add "global" for a harder case)
/overlap help

/tone                       open the tone editor
/tone can u check asap     paste a draft straight in

/handoff                    open the end-of-day handoff form
```

Right-click (or `⋯`) any message → **Check tone**.

Time zones come from each person's Slack profile. Working hours default to 09:00–18:00 until someone sets their own.

## Set up (about 10 minutes)

You need Node.js 18+, a Slack workspace where you can install apps, and (for the AI features) an [Anthropic API key](https://console.anthropic.com/).

1. **Create the Slack app.** Go to [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From an app manifest** → pick your workspace → paste [`manifest.json`](manifest.json) → **Create**.
2. **App-level token.** In **Basic Information** → **App-Level Tokens** → **Generate Token and Scopes**, add the `connections:write` scope. Copy the `xapp-...` token.
3. **Install.** In **Install App** → **Install to Workspace**. Copy the **Bot User OAuth Token** (`xoxb-...`).
4. **Configure and run.**

   ```bash
   git clone https://github.com/soh22222/orbit-lite.git
   cd orbit-lite
   npm install
   cp .env.example .env   # then paste your tokens and API key
   npm start
   ```

   You should see `Orbit Lite is running.`

   On a Mac you can instead double-click `start.command` in Finder. The first time, it asks you to paste your tokens and saves them to `.env`.

Orbit Lite uses **Socket Mode**, so it needs no public URL. Any machine that stays on can run it: a small cloud instance, a container, or a spare computer.

### Notes

- **Private channels:** invite the bot first with `/invite @Orbit Lite`.
- **DMs:** Orbit Lite can't post into DMs between people. `/tone` and `/handoff` send you the final text to copy instead.
- **Messages sent "as you"** use your name and avatar and carry Slack's `APP` label, so it's always clear a tool helped.
- **Data:** working hours are stored in `data/store.json`. Message text is sent to the Anthropic API only when you run `/tone`, Check tone or handoff polishing. Nothing reads channel history.

## Development

```bash
npm test
```

```
src/
  app.js                 wires the three features together
  users.js, store.js     shared helpers
  overlap/window.js      golden-window math (pure, fully tested)
  overlap/register.js    /overlap command and blocks
  tone/                  /tone, Check tone, prompts and modals
  handoff/register.js    /handoff modal, message and pickup button
test/
```

## How it compares

- **Time-zone bots** such as [timebot](https://github.com/cdzombak/timebot) and [timezone-butler](https://github.com/mathieudutour/timezone-butler) convert times mentioned in messages. Orbit Lite instead finds when people can actually work together, using each person's own hours.
- **Standup bots** such as Geekbot and DailyBot run scheduled check-ins for a whole team. `/handoff` is a lightweight, on-demand note from one person to the people picking up next, with a pickup signal back.
- **Writing assistants** such as Grammarly polish what you write. Check tone also helps on the *reading* side, which matters just as much when you work in a second language.

## Roadmap

- [ ] Scheduled handoff reminder at the end of each person's day
- [ ] "Send at their morning" option in `/tone`, using the golden window
- [ ] Weekend and holiday awareness in `/overlap`
- [ ] Constellation Recap: a weekly visual of how the team connected

Ideas and pull requests are welcome. Please open an issue first for bigger changes.

## License

[MIT](LICENSE)
