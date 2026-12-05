// Tiny JSON file store for per-person settings (working hours).
// Good enough for one workspace. Swap for a database if you host Orbit Lite for many teams.

const fs = require('fs');
const path = require('path');

const FILE = process.env.ORBIT_DATA_FILE || path.join(__dirname, '..', 'data', 'store.json');

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

function save(data) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

function get(key, fallback) {
  const data = load();
  return key in data ? data[key] : fallback;
}

function set(key, value) {
  const data = load();
  data[key] = value;
  save(data);
}

module.exports = { get, set };
