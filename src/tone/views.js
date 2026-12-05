// Block Kit modals. Every view is a plain object so it can be unit tested without Slack.

const { TONES, LANGUAGES, DEFAULT_TONE, DEFAULT_LANGUAGE } = require('./options');

const TITLE = { type: 'plain_text', text: 'Tone' };
const LIMITS = { draft: 1500, reader: 200, replyTo: 500 };
const METADATA_MAX = 3000; // Slack's private_metadata limit

function truncate(text, max) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Keep everything we carry between modal steps under Slack's metadata limit.
function packMetadata(data) {
  const safe = {
    ...data,
    draft: truncate(data.draft, LIMITS.draft),
    reader: truncate(data.reader, LIMITS.reader),
    ctx: { ...(data.ctx || {}), replyTo: truncate(data.ctx?.replyTo, LIMITS.replyTo) },
  };
  let json = JSON.stringify(safe);
  if (json.length > METADATA_MAX) {
    safe.ctx.replyTo = truncate(safe.ctx.replyTo, 150);
    json = JSON.stringify(safe);
  }
  if (json.length > METADATA_MAX) {
    safe.draft = '';
    json = JSON.stringify(safe);
  }
  return json;
}

function option(value, text, description) {
  const o = { text: { type: 'plain_text', text }, value };
  if (description) o.description = { type: 'plain_text', text: description };
  return o;
}

const toneOptions = () => Object.entries(TONES).map(([k, t]) => option(k, t.label, t.hint));
const languageOptions = () => Object.entries(LANGUAGES).map(([k, label]) => option(k, label));

function describeDestination(ctx = {}) {
  if (!ctx.channel || ctx.channel.startsWith('D')) {
    return "Orbit Lite can't post in DMs, so it will send the final text to you to copy.";
  }
  return ctx.threadTs
    ? `Sends as a thread reply in <#${ctx.channel}>, under your name.`
    : `Sends to <#${ctx.channel}> under your name.`;
}

function inputView({ draft = '', tone = DEFAULT_TONE, language = DEFAULT_LANGUAGE, reader = '', ctx = {} } = {}) {
  const blocks = [];

  if (ctx.replyTo) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `*Replying to:* ${truncate(ctx.replyTo, 200)}` }],
    });
  }

  const draftInput = {
    type: 'plain_text_input',
    action_id: 'value',
    multiline: true,
    max_length: LIMITS.draft,
    placeholder: { type: 'plain_text', text: 'Write it the way it comes out. Orbit Lite will help it land.' },
  };
  if (draft) draftInput.initial_value = truncate(draft, LIMITS.draft);

  const readerInput = {
    type: 'plain_text_input',
    action_id: 'value',
    max_length: LIMITS.reader,
    placeholder: { type: 'plain_text', text: "e.g. an engineer in Berlin I haven't worked with yet" },
  };
  if (reader) readerInput.initial_value = reader;

  const tones = toneOptions();
  const languages = languageOptions();

  blocks.push(
    {
      type: 'input',
      block_id: 'draft',
      label: { type: 'plain_text', text: 'Your draft' },
      element: draftInput,
    },
    {
      type: 'input',
      block_id: 'tone',
      label: { type: 'plain_text', text: 'How should it sound?' },
      element: {
        type: 'static_select',
        action_id: 'value',
        options: tones,
        initial_option: tones.find((o) => o.value === tone) || tones[0],
      },
    },
    {
      type: 'input',
      block_id: 'language',
      label: { type: 'plain_text', text: 'Send it in' },
      element: {
        type: 'static_select',
        action_id: 'value',
        options: languages,
        initial_option: languages.find((o) => o.value === language) || languages[0],
      },
    },
    {
      type: 'input',
      block_id: 'reader',
      optional: true,
      label: { type: 'plain_text', text: "Who's reading it?" },
      hint: { type: 'plain_text', text: 'Optional. A little context helps the tone fit.' },
      element: readerInput,
    }
  );

  return {
    type: 'modal',
    callback_id: 'tone_input',
    title: TITLE,
    submit: { type: 'plain_text', text: 'Rewrite' },
    close: { type: 'plain_text', text: 'Cancel' },
    private_metadata: packMetadata({ draft, tone, language, reader, ctx }),
    blocks,
  };
}

function loadingView(text) {
  return {
    type: 'modal',
    title: TITLE,
    close: { type: 'plain_text', text: 'Cancel' },
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: `:hourglass_flowing_sand: ${text}` } }],
  };
}

function resultView({ rewritten, changes, params }) {
  return {
    type: 'modal',
    callback_id: 'tone_result',
    title: TITLE,
    submit: { type: 'plain_text', text: 'Send' },
    close: { type: 'plain_text', text: 'Cancel' },
    private_metadata: packMetadata(params),
    blocks: [
      {
        type: 'section',
        text: { type: 'mrkdwn', text: `*${TONES[params.tone]?.label || 'Rewritten'}* · ${changes}` },
      },
      {
        type: 'input',
        block_id: 'final',
        label: { type: 'plain_text', text: 'Edit anything before you send' },
        element: {
          type: 'plain_text_input',
          action_id: 'value',
          multiline: true,
          max_length: 3000,
          initial_value: truncate(rewritten, 3000),
        },
      },
      {
        type: 'actions',
        elements: [
          { type: 'button', action_id: 'back_to_input', text: { type: 'plain_text', text: 'Try another tone' } },
        ],
      },
      { type: 'context', elements: [{ type: 'mrkdwn', text: describeDestination(params.ctx) }] },
    ],
  };
}

function analysisView({ analysis, ctx }) {
  const blocks = [
    { type: 'section', text: { type: 'mrkdwn', text: `*How it likely comes across*\n${analysis.summary}` } },
  ];
  if (analysis.toneTags.length) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: analysis.toneTags.map((t) => `\`${t}\``).join('  ') }],
    });
  }
  if (analysis.possibleMisread) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Easy to misread as*\n${analysis.possibleMisread}` } });
  }
  blocks.push(
    { type: 'section', text: { type: 'mrkdwn', text: `*Replying*\n${analysis.replyTip}` } },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          action_id: 'reply_with_tone',
          style: 'primary',
          value: analysis.suggestedReplyTone,
          text: { type: 'plain_text', text: `Draft a reply (${TONES[analysis.suggestedReplyTone].label})` },
        },
      ],
    }
  );

  return {
    type: 'modal',
    callback_id: 'tone_analysis',
    title: TITLE,
    close: { type: 'plain_text', text: 'Done' },
    private_metadata: packMetadata({ ctx }),
    blocks,
  };
}

function errorView(message) {
  return {
    type: 'modal',
    title: TITLE,
    close: { type: 'plain_text', text: 'Close' },
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: `:warning: ${message}` } }],
  };
}

module.exports = { inputView, loadingView, resultView, analysisView, errorView, packMetadata, truncate, LIMITS };
