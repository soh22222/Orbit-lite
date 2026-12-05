// Tests for the Slack-facing pieces, with a fake Anthropic client and no network.

const test = require('node:test');
const assert = require('node:assert');
const { rewrite, analyze, polishHandoff } = require('../src/tone/ai');
const toneViews = require('../src/tone/views');
const overlap = require('../src/overlap/register');
const handoff = require('../src/handoff/register');

function fakeClient(input) {
  const calls = [];
  return {
    calls,
    messages: {
      create: async (req) => {
        calls.push(req);
        return { content: [{ type: 'tool_use', name: req.tools[0].name, input }] };
      },
    },
  };
}

// Slack limits we care about for every view and message.
function checkBlocks(blocks) {
  assert.ok(blocks.length <= 50, 'too many blocks');
  for (const b of blocks) {
    if (b.type === 'section') assert.ok(b.text.text.length <= 3000);
    if (b.type === 'context') assert.ok(b.elements.length <= 10);
    if (b.type === 'input') assert.ok(b.label.text.length <= 2000);
  }
}
function checkView(view) {
  assert.ok(view.title.text.length <= 24, `title too long: ${view.title.text}`);
  if (view.private_metadata) assert.ok(view.private_metadata.length <= 3000);
  checkBlocks(view.blocks);
}

test('rewrite sends tone, language and reply context, returns trimmed fields', async () => {
  const client = fakeClient({ rewritten: '  Could you take a look today?  ', changes: ' Softened the ask. ' });
  const out = await rewrite(client, {
    draft: 'look at this today',
    tone: 'polite',
    language: 'en',
    reader: 'a PM in Berlin',
    ctx: { replyTo: 'Any update?' },
    notesLanguage: 'Korean',
  });
  assert.deepEqual(out, { rewritten: 'Could you take a look today?', changes: 'Softened the ask.' });
  const prompt = client.calls[0].messages[0].content;
  assert.match(prompt, /Tone: Polite/);
  assert.match(prompt, /Write the message in: English/);
  assert.match(prompt, /Notes language: Korean/);
  assert.match(prompt, /a PM in Berlin/);
  assert.match(prompt, /Any update\?/);
});

test('rewrite rejects empty drafts', async () => {
  await assert.rejects(rewrite(fakeClient({}), { draft: '  ' }), /empty/);
});

test('analyze falls back to a known tone', async () => {
  const client = fakeClient({ summary: 's', tone_tags: ['a', 'b', 'c', 'd'], possible_misread: '', reply_tip: 't', suggested_reply_tone: 'weird' });
  const out = await analyze(client, { text: 'ok.' });
  assert.equal(out.suggestedReplyTone, 'friendly');
  assert.equal(out.toneTags.length, 3);
});

test('polishHandoff keeps an empty blocked field empty', async () => {
  const client = fakeClient({ done: 'Done', blocked: 'invented', next: 'Next' });
  const out = await polishHandoff(client, { done: 'd', blocked: '', next: 'n' });
  assert.equal(out.blocked, '');
});

test('tone views stay within Slack limits, even with huge input', () => {
  const huge = '가'.repeat(5000);
  const params = { draft: huge, tone: 'softer', language: 'ko', reader: huge, ctx: { channel: 'C1', threadTs: '1.2', replyTo: huge } };
  checkView(toneViews.inputView(params));
  checkView(toneViews.resultView({ rewritten: huge, changes: 'x', params }));
  checkView(
    toneViews.analysisView({
      analysis: { summary: 's', toneTags: ['a'], possibleMisread: 'm', replyTip: 't', suggestedReplyTone: 'direct' },
      ctx: params.ctx,
    })
  );
  const v = toneViews.inputView({ tone: 'direct' });
  assert.equal(v.blocks.find((b) => b.block_id === 'tone').element.initial_option.value, 'direct');
  assert.equal(v.blocks.find((b) => b.block_id === 'draft').element.initial_value, undefined);
});

test('DM destinations are explained instead of failing', () => {
  const view = toneViews.resultView({ rewritten: 'hi', changes: 'x', params: { tone: 'friendly', ctx: { channel: 'D123' } } });
  assert.match(JSON.stringify(view), /can't post in DMs/);
});

test('overlap blocks for a mixed team', () => {
  const people = [
    { id: 'U1', name: 'a', place: 'Seoul', offsetMin: 540, start: 540, end: 1080 },
    { id: 'U2', name: 'b', place: 'Berlin', offsetMin: 60, start: 540, end: 1080 },
    { id: 'U3', name: 'c', place: 'Los Angeles', offsetMin: -480, start: 540, end: 1080, customHours: true },
  ];
  const blocks = overlap.buildBlocks(people, new Date('2026-12-05T08:30:00Z'));
  checkBlocks(blocks);
  const text = JSON.stringify(blocks);
  assert.match(text, /Best overlap: 2 of 3/);
  assert.match(text, /Outside hours/);
  assert.match(text, /overlap_share/);
  const shared = overlap.buildBlocks(people.slice(0, 2), new Date('2026-12-05T08:30:00Z'), { shareable: false, requesterId: 'U1' });
  assert.match(JSON.stringify(shared), /Golden window for 2 people/);
  assert.match(JSON.stringify(shared), /Open now, 30m left/);
  assert.doesNotMatch(JSON.stringify(shared), /overlap_share/);
});

test('mention parsing', () => {
  assert.deepEqual(overlap.mentionedIds('<@U123|mina> and <@W456>'), ['U123', 'W456']);
});

test('handoff modal and message', () => {
  checkView(handoff.modal('C1'));
  assert.equal(handoff.modal('D1').blocks.find((b) => b.block_id === 'channel').element.initial_conversation, undefined);
  const blocks = handoff.handoffBlocks({
    author: { id: 'U1', place: 'Seoul', offsetMin: 540 },
    fields: { done: 'd', blocked: '', next: 'n' },
    recipients: [{ id: 'U2', place: 'Berlin', offsetMin: 60 }],
  });
  checkBlocks(blocks);
  const text = JSON.stringify(blocks);
  assert.doesNotMatch(text, /Stuck on/);
  assert.match(text, /handoff_pickup/);
  assert.match(text, /<@U2> \(\d\d:\d\d Berlin\)/);
});

test('demo mode: sample teammates with real time zone offsets', () => {
  const winter = new Date('2026-12-05T08:30:00Z');
  assert.equal(overlap.tzOffsetMin('Asia/Seoul', winter), 540);
  assert.equal(overlap.tzOffsetMin('Europe/Berlin', winter), 60);
  assert.equal(overlap.tzOffsetMin('Europe/Berlin', new Date('2026-07-01T00:00:00Z')), 120);
  assert.equal(overlap.tzOffsetMin('Asia/Kolkata', winter), 330);
  assert.equal(overlap.tzOffsetMin('America/Los_Angeles', winter), -480);

  const me = { id: 'U1', name: 'me', place: 'Seoul', offsetMin: 540, start: 540, end: 1080 };
  const small = overlap.demoTeammates(false, winter);
  assert.equal(small.length, 2);
  const blocks = overlap.buildBlocks([me, ...small], winter, { shareable: false, demo: true });
  checkBlocks(blocks);
  const text = JSON.stringify(blocks);
  assert.match(text, /Demo mode/);
  assert.match(text, /Golden window for 3 people/);
  assert.match(text, /Lena/);
  assert.doesNotMatch(text, /<@demo-/);

  const global = overlap.buildBlocks([me, ...overlap.demoTeammates(true, winter)], winter, { shareable: false, demo: true });
  assert.match(JSON.stringify(global), /Best overlap/);
  assert.doesNotMatch(JSON.stringify(global), /<@demo-/);
});

test('works when the model answers with JSON text instead of a tool call', async () => {
  const client = {
    messages: {
      create: async (req) => {
        assert.equal(req.tool_choice.type, 'auto');
        return { content: [{ type: 'text', text: 'Here you go: {"rewritten":"Hi!","changes":"Warmer."}' }] };
      },
    },
  };
  const out = await rewrite(client, { draft: 'hi', tone: 'friendly' });
  assert.deepEqual(out, { rewritten: 'Hi!', changes: 'Warmer.' });
});
