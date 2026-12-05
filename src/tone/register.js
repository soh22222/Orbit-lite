// /tone and the "Check tone" message shortcut.
//
//   /tone [draft]     rewrite a draft in the tone you mean, then send it under your name
//   Check tone        (message shortcut) how does this message come across? then reply

const { rewrite, analyze } = require('./ai');
const views = require('./views');
const { getUser, displayName, languageOf } = require('../users');

function friendlyError(err) {
  if (err?.status === 429) return 'Too many requests right now. Try again in a moment.';
  if (err?.status === 401) return 'The AI key is not set up correctly. Ask whoever installed Orbit Lite to check it.';
  return err?.message && err.message.length < 200 ? err.message : 'Something went wrong. Try again in a moment.';
}

function register(app, { anthropic }) {
  app.command('/tone', async ({ ack, command, client }) => {
    await ack();
    await client.views.open({
      trigger_id: command.trigger_id,
      view: views.inputView({ draft: (command.text || '').trim(), ctx: { channel: command.channel_id } }),
    });
  });

  app.view('tone_input', async ({ ack, body, view, client, logger }) => {
    const v = view.state.values;
    const previous = JSON.parse(view.private_metadata || '{}');
    const params = {
      draft: v.draft.value.value || '',
      tone: v.tone.value.selected_option.value,
      language: v.language.value.selected_option.value,
      reader: v.reader.value.value || '',
      ctx: previous.ctx || {},
    };

    if (!params.draft.trim()) {
      await ack({ response_action: 'errors', errors: { draft: 'Write something first.' } });
      return;
    }

    // Slack needs an answer within 3 seconds, so show a loading state and finish after.
    await ack({ response_action: 'update', view: views.loadingView('Rewriting your message…') });

    try {
      const user = await getUser(client, body.user.id);
      const result = await rewrite(anthropic, { ...params, notesLanguage: languageOf(user) });
      await client.views.update({ view_id: view.id, view: views.resultView({ ...result, params }) });
    } catch (err) {
      logger.error(err);
      await client.views.update({ view_id: view.id, view: views.errorView(friendlyError(err)) });
    }
  });

  app.action('back_to_input', async ({ ack, body, client }) => {
    await ack();
    const params = JSON.parse(body.view.private_metadata || '{}');
    await client.views.update({ view_id: body.view.id, hash: body.view.hash, view: views.inputView(params) });
  });

  app.view('tone_result', async ({ ack, body, view, client, logger }) => {
    await ack(); // closes the modal
    const text = (view.state.values.final.value.value || '').trim();
    if (!text) return;
    const { ctx = {} } = JSON.parse(view.private_metadata || '{}');
    const user = await getUser(client, body.user.id);

    try {
      if (!ctx.channel || ctx.channel.startsWith('D')) throw new Error('direct_message');
      await client.chat.postMessage({
        channel: ctx.channel,
        thread_ts: ctx.threadTs,
        text,
        username: displayName(user),
        icon_url: user?.profile?.image_72,
      });
    } catch (err) {
      const isDm = err.message === 'direct_message';
      if (!isDm) logger.warn(`Could not post in ${ctx.channel}: ${err.data?.error || err.message}`);
      const why = isDm
        ? "Orbit Lite can't post in DMs, so here's your message to copy:"
        : `I couldn't post in <#${ctx.channel}> (for a private channel, invite me with \`/invite @Orbit Lite\`). Here's your message to copy:`;
      await client.chat.postMessage({ channel: body.user.id, text: `${why}\n\n${text}` });
    }
  });

  app.shortcut('check_tone', async ({ ack, shortcut, client, logger }) => {
    await ack();
    const opened = await client.views.open({
      trigger_id: shortcut.trigger_id,
      view: views.loadingView('Reading the tone…'),
    });

    const message = shortcut.message || {};
    const ctx = {
      channel: shortcut.channel?.id,
      threadTs: message.thread_ts || message.ts,
      replyTo: views.truncate(message.text, views.LIMITS.replyTo),
    };

    try {
      const user = await getUser(client, shortcut.user.id);
      const analysis = await analyze(anthropic, { text: message.text, notesLanguage: languageOf(user) });
      await client.views.update({ view_id: opened.view.id, view: views.analysisView({ analysis, ctx }) });
    } catch (err) {
      logger.error(err);
      await client.views.update({ view_id: opened.view.id, view: views.errorView(friendlyError(err)) });
    }
  });

  app.action('reply_with_tone', async ({ ack, body, action, client }) => {
    await ack();
    const { ctx = {} } = JSON.parse(body.view.private_metadata || '{}');
    await client.views.update({
      view_id: body.view.id,
      hash: body.view.hash,
      view: views.inputView({ tone: action.value, ctx }),
    });
  });
}

module.exports = { register };
