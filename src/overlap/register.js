// /overlap: find the golden window when everyone's working hours overlap.
//
//   /overlap                 everyone in this channel
//   /overlap @mina @jonas    you plus the people you mention
//   /overlap hours 10-19     set your own working hours (local time)
//   /overlap hours           show your working hours

const store = require('../store');
const { getUser, displayName, isHuman } = require('../users');
const W = require('./window');

const MAX_PEOPLE = 30;
const MAX_WINDOWS = 3;

const hoursKey = (teamId, userId) => `hours:${teamId}:${userId}`;
const getHours = (teamId, userId) => store.get(hoursKey(teamId, userId), W.DEFAULT_HOURS);

const who = (p) => p.label || `<@${p.id}>`;

function mentionedIds(text) {
  return [...String(text || '').matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)].map((m) => m[1]);
}

async function channelMemberIds(client, channel) {
  const ids = [];
  let cursor;
  do {
    const res = await client.conversations.members({ channel, limit: 200, cursor });
    ids.push(...res.members);
    cursor = res.response_metadata?.next_cursor;
  } while (cursor && ids.length < 500);
  return ids;
}

async function loadPeople(client, teamId, ids) {
  const users = await Promise.all([...new Set(ids)].map((id) => getUser(client, id)));
  return users
    .filter(isHuman)
    .slice(0, MAX_PEOPLE)
    .map((u) => {
      const hours = getHours(teamId, u.id);
      return {
        id: u.id,
        name: displayName(u),
        tz: u.tz,
        place: W.placeName(u.tz),
        offsetMin: Math.round((u.tz_offset || 0) / 60),
        start: hours.start,
        end: hours.end,
        customHours: store.get(hoursKey(teamId, u.id), null) !== null,
      };
    });
}

// "*Seoul* 17:00–18:00 · *Berlin* 09:00–10:00", one entry per distinct offset.
function windowLine(window, people) {
  const byOffset = new Map();
  for (const p of people) {
    if (!byOffset.has(p.offsetMin)) byOffset.set(p.offsetMin, new Set());
    byOffset.get(p.offsetMin).add(p.place);
  }
  return [...byOffset.entries()]
    .sort(([a], [b]) => b - a)
    .map(([offset, places]) => `*${[...places].join(' / ')}* ${W.localRange(window, offset)}`)
    .join('  ·  ');
}

function timingText(window, now) {
  const t = W.timing(window, now);
  const length = W.duration(window.endUtc - window.startUtc);
  return t.openNow
    ? `:large_green_circle: Open now, ${W.duration(t.minutesLeft)} left (${length} total)`
    : `:clock3: Opens in ${W.duration(t.startsIn)} (${length})`;
}

function buildBlocks(people, now = new Date(), { shareable = true, requesterId, demo = false } = {}) {
  const result = W.findWindows(people);
  const blocks = [];

  if (demo) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: ':test_tube: *Demo mode.* Everyone except you is a sample teammate, not a real person.' }],
    });
  }

  if (!result.windows.length) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: "*No working hours overlap at all.* Try adjusting someone's hours with `/overlap hours`." } });
  } else {
    const heading = result.everyone
      ? `:sparkles: *Golden window for ${people.length} ${people.length === 1 ? 'person' : 'people'}*`
      : `*No time when all ${people.length} people are working.* Best overlap: ${result.best} of ${people.length}.`;
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: heading } });

    const windows = result.windows
      .map((w) => ({ w, t: W.timing(w, now) }))
      .sort((a, b) => a.t.startsIn - b.t.startsIn)
      .slice(0, MAX_WINDOWS);

    for (const { w } of windows) {
      let text = `${windowLine(w, people)}\n${timingText(w, now)}`;
      if (w.missing.length) {
        const byId = new Map(people.map((p) => [p.id, p]));
        text += `\nOutside hours: ${w.missing.map((id) => who(byId.get(id) || { id })).join(', ')}`;
      }
      blocks.push({ type: 'section', text: { type: 'mrkdwn', text } });
    }
  }

  const lines = people
    .slice()
    .sort((a, b) => b.offsetMin - a.offsetMin)
    .map((p) => {
      const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes() + p.offsetMin;
      const working = W.isWorking(((nowMin % 1440) + 1440) % 1440, p.start, p.end);
      const hours = p.customHours ? ` (works ${W.hhmm(p.start)}–${W.hhmm(p.end)})` : '';
      return `${working ? ':large_green_circle:' : ':white_circle:'} ${who(p)}  ${W.localNow(p.offsetMin, now)} in ${p.place}${hours}`;
    });
  blocks.push({ type: 'divider' }, { type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } });

  blocks.push({
    type: 'context',
    elements: [
      {
        type: 'mrkdwn',
        text: 'Uses each Slack time zone and working hours (default 09:00–18:00, weekends not considered). Set yours with `/overlap hours 10-19`.',
      },
    ],
  });

  if (shareable) {
    blocks.push({
      type: 'actions',
      elements: [
        {
          type: 'button',
          action_id: 'overlap_share',
          text: { type: 'plain_text', text: 'Share in channel' },
          value: JSON.stringify(people.map((p) => p.id)).slice(0, 2000),
        },
      ],
    });
  } else if (requesterId) {
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `Shared by <@${requesterId}> with \`/overlap\`` }] });
  }

  return blocks;
}

// Current UTC offset (minutes) of an IANA time zone, DST included.
function tzOffsetMin(tz, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value])
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return Math.round((asUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000);
}

const DEMO_TEAMMATES = [
  { id: 'demo-lena', label: '*Lena* (designer, demo)', tz: 'Europe/Berlin', start: 9 * 60, end: 18 * 60 },
  { id: 'demo-arjun', label: '*Arjun* (engineer, demo)', tz: 'Asia/Kolkata', start: 10 * 60, end: 19 * 60 },
  { id: 'demo-maya', label: '*Maya* (PM, demo)', tz: 'America/Los_Angeles', start: 8 * 60, end: 17 * 60, global: true },
];

function demoTeammates(includeGlobal, now = new Date()) {
  return DEMO_TEAMMATES.filter((t) => includeGlobal || !t.global).map((t) => ({
    ...t,
    name: t.label,
    place: W.placeName(t.tz),
    offsetMin: tzOffsetMin(t.tz, now),
    customHours: true,
  }));
}

function fallbackText(people) {
  const r = W.findWindows(people);
  return r.windows.length ? `Golden window for ${people.length} people` : 'No overlapping working hours';
}

function register(app) {
  app.command('/overlap', async ({ ack, command, client, respond }) => {
    await ack();
    const text = (command.text || '').trim();
    const teamId = command.team_id;

    if (/^help$/i.test(text)) {
      await respond({
        response_type: 'ephemeral',
        text: [
          '*Golden window*: when everyone is working at the same time.',
          '`/overlap` everyone in this channel',
          '`/overlap @mina @jonas` you plus the people you mention',
          '`/overlap hours 10-19` set your working hours (your local time)',
          '`/overlap demo` try it with sample teammates (`/overlap demo global` adds San Francisco)',
        ].join('\n'),
      });
      return;
    }

    const demoMatch = text.match(/^demo(?:\s+(global))?$/i);
    if (demoMatch) {
      const [me] = await loadPeople(client, teamId, [command.user_id]);
      const people = [me, ...demoTeammates(Boolean(demoMatch[1]))].filter(Boolean);
      await respond({
        response_type: 'ephemeral',
        text: `Demo: ${fallbackText(people)}`,
        blocks: buildBlocks(people, new Date(), { shareable: false, demo: true }),
      });
      return;
    }

    const hoursMatch = text.match(/^hours\s*(.*)$/i);
    if (hoursMatch) {
      if (!hoursMatch[1]) {
        const h = getHours(teamId, command.user_id);
        await respond({ response_type: 'ephemeral', text: `Your working hours: ${W.hhmm(h.start)}–${W.hhmm(h.end)} (your local time).` });
        return;
      }
      const parsed = W.parseHours(hoursMatch[1]);
      if (!parsed) {
        await respond({ response_type: 'ephemeral', text: 'Try a format like `/overlap hours 9-18` or `/overlap hours 9:30-17:30`.' });
        return;
      }
      store.set(hoursKey(teamId, command.user_id), parsed);
      await respond({ response_type: 'ephemeral', text: `:white_check_mark: Saved. You work ${W.hhmm(parsed.start)}–${W.hhmm(parsed.end)} your time.` });
      return;
    }

    let ids = mentionedIds(text);
    if (ids.length) {
      ids.push(command.user_id);
    } else {
      try {
        ids = await channelMemberIds(client, command.channel_id);
      } catch {
        await respond({
          response_type: 'ephemeral',
          text: "I can't see who's in this conversation. Mention people instead, like `/overlap @mina @jonas`, or invite me with `/invite @Orbit Lite`.",
        });
        return;
      }
    }

    const people = await loadPeople(client, teamId, ids);
    if (people.length < 2) {
      await respond({ response_type: 'ephemeral', text: 'Add at least one more person, like `/overlap @mina`.' });
      return;
    }
    await respond({ response_type: 'ephemeral', text: fallbackText(people), blocks: buildBlocks(people) });
  });

  app.action('overlap_share', async ({ ack, body, action, client, respond }) => {
    await ack();
    const ids = JSON.parse(action.value || '[]');
    const people = await loadPeople(client, body.team?.id || body.user.team_id, ids);
    const blocks = buildBlocks(people, new Date(), { shareable: false, requesterId: body.user.id });
    await respond({ response_type: 'in_channel', replace_original: false, text: fallbackText(people), blocks });
    await respond({ response_type: 'ephemeral', delete_original: true });
  });
}

module.exports = { register, buildBlocks, mentionedIds, demoTeammates, tzOffsetMin };
