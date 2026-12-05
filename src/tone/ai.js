// The two model calls: rewrite a draft, and read how a message comes across.
// Each one forces a single tool call so the answer always comes back as structured JSON.

const { TONES, LANGUAGES, DEFAULT_TONE } = require('./options');

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

const SHARED_RULES = `You work inside Slack for teams spread across countries, languages and time zones. Many people on these teams write in a second language and worry about how their messages land.`;

const REWRITE_SYSTEM = `${SHARED_RULES}

Rewrite the writer's draft so it lands in the tone they chose.

Rules:
- Keep the meaning and every fact, number, date, name, link and request. Never add promises, deadlines, apologies or information the writer did not give.
- Keep Slack formatting exactly as written: mentions like <@U123> and <#C123|name>, links like <https://example.com|text>, :emoji: codes, \`code\`, *bold*, _italics_ and lists.
- It is a Slack message: natural and conversational. No subject line. Add a greeting or sign-off only if the draft had one or the tone clearly needs it.
- If the writer is replying to a message, the rewrite must fit as a reply to it.
- If the draft already fits the tone, change little and say so.
- Explain what you changed in one or two short sentences, written in the notes language you are given.`;

const ANALYZE_SYSTEM = `${SHARED_RULES}

A person received the message below and wants to know how it is likely to come across, so they neither over-read nor under-read it. Messages from people writing in a second language often sound blunter or colder than intended, so consider that before assuming intent.

Be calm and fair. Describe likely intent, not worst cases. Write everything in the notes language you are given.`;

const REWRITE_TOOL = {
  name: 'submit_rewrite',
  description: 'Return the rewritten Slack message and a short note on what changed.',
  input_schema: {
    type: 'object',
    properties: {
      rewritten: { type: 'string', description: 'The full rewritten message, ready to send.' },
      changes: { type: 'string', description: 'One or two short sentences on what changed and why.' },
    },
    required: ['rewritten', 'changes'],
  },
};

const ANALYZE_TOOL = {
  name: 'submit_reading',
  description: 'Return how the message is likely to come across.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'One or two sentences on how the message most likely comes across and what the sender probably means.' },
      tone_tags: {
        type: 'array',
        items: { type: 'string' },
        maxItems: 3,
        description: 'Up to three one- or two-word tone labels, e.g. "neutral", "a bit urgent".',
      },
      possible_misread: { type: 'string', description: 'How it could be misread, and why that reading is probably wrong. Empty string if there is no real risk.' },
      reply_tip: { type: 'string', description: 'One sentence on how to reply well.' },
      suggested_reply_tone: { type: 'string', enum: Object.keys(TONES) },
    },
    required: ['summary', 'tone_tags', 'possible_misread', 'reply_tip', 'suggested_reply_tone'],
  },
};

// Ask for the answer through one tool. Newer models do not accept a forced tool_choice,
// so we use "auto", tell the model to call the tool, and fall back to JSON in the text.
async function callTool(client, { system, tool, content, max_tokens }) {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens,
    system: `${system}\n\nAlways answer by calling the ${tool.name} tool exactly once. Do not reply with plain text.`,
    tools: [tool],
    tool_choice: { type: 'auto' },
    messages: [{ role: 'user', content }],
  });
  return readToolResult(response, tool.name);
}

function readToolResult(response, toolName) {
  const content = response.content || [];
  const block = content.find((b) => b.type === 'tool_use' && b.name === toolName);
  if (block) return block.input;
  const text = content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const match = text.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      return JSON.parse(match[0]);
    } catch {
      /* fall through */
    }
  }
  throw new Error('The model did not return a result. Try again in a moment.');
}

async function rewrite(client, { draft, tone, language, reader, ctx = {}, notesLanguage = 'English' }) {
  if (!draft || !draft.trim()) throw new Error('The draft is empty.');
  const toneInfo = TONES[tone] || TONES[DEFAULT_TONE];
  const outputLanguage = language && language !== 'same' ? LANGUAGES[language] : "the same language as the draft";

  const parts = [
    `Tone: ${toneInfo.label}. ${toneInfo.guide}`,
    `Write the message in: ${outputLanguage}.`,
    `Notes language: ${notesLanguage}.`,
  ];
  if (reader) parts.push(`Who will read it: ${reader}`);
  if (ctx.replyTo) parts.push(`The writer is replying to this message:\n<message>\n${ctx.replyTo}\n</message>`);
  parts.push(`Draft:\n<draft>\n${draft}\n</draft>`);

  const result = await callTool(client, {
    system: REWRITE_SYSTEM,
    tool: REWRITE_TOOL,
    content: parts.join('\n\n'),
    max_tokens: 1500,
  });
  return { rewritten: String(result.rewritten).trim(), changes: String(result.changes).trim() };
}

async function analyze(client, { text, notesLanguage = 'English' }) {
  if (!text || !text.trim()) throw new Error('This message has no text to read.');
  const r = await callTool(client, {
    system: ANALYZE_SYSTEM,
    tool: ANALYZE_TOOL,
    content: `Notes language: ${notesLanguage}.\n\nMessage:\n<message>\n${text}\n</message>`,
    max_tokens: 800,
  });
  return {
    summary: String(r.summary || '').trim(),
    toneTags: Array.isArray(r.tone_tags) ? r.tone_tags.slice(0, 3).map(String) : [],
    possibleMisread: String(r.possible_misread || '').trim(),
    replyTip: String(r.reply_tip || '').trim(),
    suggestedReplyTone: TONES[r.suggested_reply_tone] ? r.suggested_reply_tone : DEFAULT_TONE,
  };
}

const HANDOFF_TOOL = {
  name: 'submit_handoff',
  description: 'Return the polished handoff fields.',
  input_schema: {
    type: 'object',
    properties: {
      done: { type: 'string' },
      blocked: { type: 'string', description: 'Empty string if the writer left it empty.' },
      next: { type: 'string' },
    },
    required: ['done', 'blocked', 'next'],
  },
};

const HANDOFF_SYSTEM = `${SHARED_RULES}

Someone is ending their day and handing work to teammates who will read it hours later, without being able to ask follow-up questions. Polish each field so it is clear and self-contained.

Rules:
- Keep every fact, name, link, number and Slack formatting. Never invent status, owners or deadlines.
- Prefer short bullet lines ("• ") when a field lists several things.
- Make asks explicit: who needs to do what.
- Keep each field in the language it was written in. Leave an empty field empty.`;

async function polishHandoff(client, { done, blocked, next }) {
  const r = await callTool(client, {
    system: HANDOFF_SYSTEM,
    tool: HANDOFF_TOOL,
    content: `<done>\n${done || ''}\n</done>\n<blocked>\n${blocked || ''}\n</blocked>\n<next>\n${next || ''}\n</next>`,
    max_tokens: 1500,
  });
  return {
    done: String(r.done || '').trim() || done,
    blocked: blocked ? String(r.blocked || '').trim() || blocked : '',
    next: String(r.next || '').trim() || next,
  };
}

module.exports = { rewrite, analyze, polishHandoff, MODEL };
