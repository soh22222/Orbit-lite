// Small helpers around Slack user profiles, shared by all three features.

const cache = new Map();
const CACHE_MS = 10 * 60 * 1000;

async function getUser(client, userId) {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.user;
  try {
    const res = await client.users.info({ user: userId, include_locale: true });
    cache.set(userId, { user: res.user, at: Date.now() });
    return res.user;
  } catch {
    return null;
  }
}

function displayName(user) {
  return user?.profile?.display_name || user?.real_name || user?.name || 'Someone';
}

// "Korean", "English"... from a Slack locale like "ko-KR".
function languageOf(user) {
  const code = (user?.locale || 'en-US').split('-')[0];
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || 'English';
  } catch {
    return 'English';
  }
}

function isHuman(user) {
  return Boolean(user) && !user.is_bot && !user.deleted && user.id !== 'USLACKBOT';
}

module.exports = { getUser, displayName, languageOf, isHuman };
