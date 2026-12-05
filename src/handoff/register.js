// /handoff: end your day by leaving clear context for teammates in other time zones.
// They get a message with what's done, what's blocked and what's next, plus an
// "I'm on it" button so you know someone picked it up while you slept.

const { getUser, displayName } = require('../users');
const { placeName, localNow } = require('../overlap/window');
const { polishHandoff } = require('../tone/ai');

function modal(channelId) {
  const conversation = {
    type: 'conversations_select',
    action_id: 'value',
    filter: { include: ['public', 'private', 'mpim'], exclude_bot_users: true },
  };
  if (channelId && !channelId.startsWith('D')) conversation.initial_conversation = channelId;

  const text = (block_id, label, placeholder, optional = false) => ({
    type: 'input',
    block_id,
    optional,
    label: { type: 'plain_text', text: label },
    element: {
      type: 'plain_text_input',
      action_id: 'value',
      multiline: true,
      max_length: 1500,
      placeholder: { type: 'plain_text', text: placeholder },
    },
  });

  return {
    type: 'modal',
    callback_id: 'handoff_submit',
    title: { type: 'plain_text', text: 'Handoff' },
    submit: { type: 'plain_text', text: 'Hand off' },
    close: { type: 'plain_text', text: 'Cancel' },
    blocks: [
      {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: "Leave enough context that nobody has to wait for you to wake up." }],
      },
      text('done', 'Done today', 'What did you finish or move forward?'),
      text('blocked', 'Stuck on', 'What is blocked, and what would unblock it?', true),
      text('next', 'Up next', 'What should happen next, and by whom?'),
      {
        type: 'input',
        block_id: 'for',
        optional: true,
        label: { type: 'plain_text', text: 'Who picks this up?' },
        element: { type: 'multi_users_select', action_id: 'value', max_selected_items: 10 },
      },
      { type: 'input', block_id: 'channel', label: { type: 'plain_text', text: 'Post to' }, element: conversation },
      {
        type: 'input',
        block_id: 'options',
        optional: true,
        label: { type: 'plain_text', text: 'Options' },
        element: {
          type: 'checkboxes',
          action_id: 'value',
          options: [
            {
              text: { type: 'plain_text', text: 'Polish the wording with AI' },
              description: { type: 'plain_text', text: 'Clearer asks, same facts' },
              value: 'polish',
            },
          ],
        },
      },
    ],
  };
}

function handoffBlocks({ author, fields, recipients, pickups = [] }) {
  const blocks = [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `:crescent_moon: *Handoff from <@${author.id}>*  ·  ${localNow(author.offsetMin)} in ${author.place}`,
      },
    },
    { type: 'section', text: { type: 'mrkdwn', text: `*Done today*\n${fields.done}` } },
  ];
  if (fields.blocked) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Stuck on*\n${fields.blocked}` } });
  blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Up next*\n${fields.next}` } });

  if (recipients.length) {
    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `For ${recipients.map((r) => `<@${r.id}> (${localNow(r.offsetMin)} ${r.place})`).join(', ')}`,
        },
      ],
    });
  }

  if (pickups.length) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `:white_check_mark: Picked up by ${pickups.map((id) => `<@${id}>`).join(', ')}` }],
    });
  }

  blocks.push({
    type: 'actions',
    block_id: 'handoff_actions',
    elements: [
      {
        type: 'button',
        action_id: 'handoff_pickup',
        style: 'primary',
        text: { type: 'plain_text', text: "I'm on it" },
        value: JSON.stringify({ author: author.id }),
      },
    ],
  });
  return blocks;
}

function personInfo(user, id) {
  return { id, place: placeName(user?.tz), offsetMin: Math.round((user?.tz_offset || 0) / 60) };
}

function register(app, { anthropic }) {
  app.command('/handoff', async ({ ack, command, client }) => {
    await ack();
    await client.views.open({ trigger_id: command.trigger_id, view: modal(command.channel_id) });
  });

  app.view('handoff_submit', async ({ ack, body, view, client, logger }) => {
    await ack(); // close the modal; the post can take a few seconds if polishing
    const v = view.state.values;
    let fields = {
      done: (v.done.value.value || '').trim(),
      blocked: (v.blocked.value.value || '').trim(),
      next: (v.next.value.value || '').trim(),
    };
    const recipientIds = v.for.value.selected_users || [];
    const channel = v.channel.value.selected_conversation;
    const polish = (v.options.value.selected_options || []).some((o) => o.value === 'polish');

    if (polish && anthropic) {
      try {
        fields = await polishHandoff(anthropic, fields);
      } catch (err) {
        logger.warn(`Polish failed, posting as written: ${err.message}`);
      }
    }

    const authorUser = await getUser(client, body.user.id);
    const author = personInfo(authorUser, body.user.id);
    const recipients = await Promise.all(recipientIds.map(async (id) => personInfo(await getUser(client, id), id)));
    const blocks = handoffBlocks({ author, fields, recipients });
    const text = `Handoff from ${displayName(authorUser)}`;

    try {
      await client.chat.postMessage({
        channel,
        text,
        blocks,
        username: displayName(authorUser),
        icon_url: authorUser?.profile?.image_72,
      });
    } catch (err) {
      logger.warn(`Could not post handoff in ${channel}: ${err.data?.error || err.message}`);
      await client.chat.postMessage({
        channel: body.user.id,
        text: `I couldn't post your handoff in <#${channel}>. For a private channel, invite me with \`/invite @Orbit Lite\`. Here it is so nothing gets lost:`,
        blocks: [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `I couldn't post your handoff in <#${channel}>. For a private channel, invite me with \`/invite @Orbit Lite\`. Here it is so nothing gets lost:`,
            },
          },
          ...blocks.filter((b) => b.type !== 'actions'),
        ],
      });
    }
  });

  app.action('handoff_pickup', async ({ ack, body, action, client }) => {
    await ack();
    const { author } = JSON.parse(action.value || '{}');
    const message = body.message;
    const clicker = body.user.id;

    // Rebuild the pickup line from the existing message so several people can pick up.
    const existing = message.blocks.find((b) => b.type === 'context' && /Picked up by/.test(b.elements?.[0]?.text || ''));
    const already = existing ? [...existing.elements[0].text.matchAll(/<@([UW][A-Z0-9]+)>/g)].map((m) => m[1]) : [];
    if (already.includes(clicker)) return;
    const pickups = [...already, clicker];

    const pickupBlock = {
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `:white_check_mark: Picked up by ${pickups.map((id) => `<@${id}>`).join(', ')}` }],
    };
    const blocks = message.blocks.filter((b) => (existing ? b.block_id !== existing.block_id : true));
    const actionsIndex = blocks.findIndex((b) => b.type === 'actions');
    blocks.splice(actionsIndex === -1 ? blocks.length : actionsIndex, 0, pickupBlock);

    await client.chat.update({ channel: body.channel.id, ts: message.ts, text: message.text, blocks });

    if (author && author !== clicker) {
      const permalink = await client.chat
        .getPermalink({ channel: body.channel.id, message_ts: message.ts })
        .then((r) => r.permalink)
        .catch(() => null);
      await client.chat.postMessage({
        channel: author,
        text: `:white_check_mark: <@${clicker}> picked up your handoff${permalink ? ` (<${permalink}|view>)` : ''}.`,
      });
    }
  });
}

module.exports = { register, handoffBlocks, modal };
