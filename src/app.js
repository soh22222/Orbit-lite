// Orbit Lite: three async-collaboration tools for teams across time zones.
//   /overlap   golden window: when everyone's working hours overlap
//   /tone      rewrite a draft so it lands the way you mean (+ "Check tone" shortcut)
//   /handoff   end-of-day handoff with an "I'm on it" pickup button

require('dotenv').config({ quiet: true });

const { App, LogLevel } = require('@slack/bolt');
const Anthropic = require('@anthropic-ai/sdk');

for (const key of ['SLACK_BOT_TOKEN', 'SLACK_APP_TOKEN']) {
  if (!process.env[key]) {
    console.error(`Missing ${key}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}

const app = new App({
  token: process.env.SLACK_BOT_TOKEN,
  appToken: process.env.SLACK_APP_TOKEN,
  socketMode: true,
  logLevel: process.env.DEBUG ? LogLevel.DEBUG : LogLevel.INFO,
});

// /overlap works without AI. /tone and handoff polishing need an Anthropic API key.
const anthropic = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;

require('./overlap/register').register(app);
require('./handoff/register').register(app, { anthropic });

if (anthropic) {
  require('./tone/register').register(app, { anthropic });
} else {
  app.command('/tone', async ({ ack, respond }) => {
    await ack();
    await respond({ response_type: 'ephemeral', text: '/tone needs an AI key. Ask whoever installed Orbit Lite to set ANTHROPIC_API_KEY.' });
  });
  app.shortcut('check_tone', async ({ ack, shortcut, client }) => {
    await ack();
    await client.chat.postMessage({ channel: shortcut.user.id, text: 'Check tone needs an AI key. Ask whoever installed Orbit Lite to set ANTHROPIC_API_KEY.' });
  });
}

(async () => {
  await app.start();
  app.logger.info(`Orbit Lite is running${anthropic ? '' : ' (AI features off: no ANTHROPIC_API_KEY)'}.`);
})();
