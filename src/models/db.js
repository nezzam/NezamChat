const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.resolve(process.env.DB_PATH || './data/nezamchat.db');
const DB_DIR  = path.dirname(DB_PATH);

let _db = null;

// ── Persist to disk ───────────────────────────────────────
let _saveTimer = null;
function scheduleSave() {
  if (_saveTimer) return;
  _saveTimer = setTimeout(() => {
    if (_db) {
      if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
      fs.writeFileSync(DB_PATH, Buffer.from(_db.export()));
    }
    _saveTimer = null;
  }, 8000);
}

function saveNow() {
  if (!_db) return;
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
  fs.writeFileSync(DB_PATH, Buffer.from(_db.export()));
}

// ── Statement wrapper (mirrors better-sqlite3 API) ────────
class Statement {
  constructor(sql) { this._sql = sql; }

  _bind(args) {
    // flatten single array arg
    return args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  }

  run(...args) {
    _db.run(this._sql, this._bind(args));
    scheduleSave();
    return this;
  }

  get(...args) {
    const stmt = _db.prepare(this._sql);
    const bound = this._bind(args);
    if (bound.length) stmt.bind(bound);
    if (stmt.step()) { const r = stmt.getAsObject(); stmt.free(); return r; }
    stmt.free();
    return undefined;
  }

  all(...args) {
    const stmt = _db.prepare(this._sql);
    const bound = this._bind(args);
    if (bound.length) stmt.bind(bound);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  }
}

// ── Public DB object ──────────────────────────────────────
const db = {
  prepare(sql)      { return new Statement(sql); },
  exec(sql)         { _db.run(sql); scheduleSave(); },
  pragma()          {},
};

// ── Schema ────────────────────────────────────────────────
const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, platform TEXT NOT NULL, page_id TEXT NOT NULL UNIQUE,
  page_name TEXT, username TEXT, access_token TEXT NOT NULL,
  token_expires_at INTEGER, picture_url TEXT, followers INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1, created_at INTEGER DEFAULT (strftime('%s','now'))
);
CREATE TABLE IF NOT EXISTS rules (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL,
  keywords TEXT NOT NULL, match_type TEXT DEFAULT 'any',
  reply_text TEXT NOT NULL, reply_variants TEXT,
  send_dm INTEGER DEFAULT 0, dm_text TEXT,
  is_active INTEGER DEFAULT 1, delay_sec INTEGER DEFAULT 5,
  daily_limit INTEGER DEFAULT 0, triggered INTEGER DEFAULT 0,
  created_at INTEGER DEFAULT (strftime('%s','now')),
  updated_at INTEGER DEFAULT (strftime('%s','now'))
);
CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, text TEXT NOT NULL,
  emoji TEXT DEFAULT '💬', used_count INTEGER DEFAULT 0,
  created_at INTEGER DEFAULT (strftime('%s','now'))
);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY, platform TEXT NOT NULL, account_id TEXT NOT NULL,
  comment_id TEXT UNIQUE NOT NULL, post_id TEXT,
  sender_id TEXT, sender_name TEXT, sender_username TEXT, sender_picture TEXT,
  text TEXT, timestamp INTEGER, replied INTEGER DEFAULT 0,
  reply_text TEXT, replied_at INTEGER, rule_id TEXT,
  is_auto INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0, liked INTEGER DEFAULT 0,
  raw TEXT, created_at INTEGER DEFAULT (strftime('%s','now'))
);
CREATE TABLE IF NOT EXISTS daily_stats (
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, account_id TEXT NOT NULL,
  total_comments INTEGER DEFAULT 0, auto_replies INTEGER DEFAULT 0,
  manual_replies INTEGER DEFAULT 0, hidden_comments INTEGER DEFAULT 0,
  UNIQUE(date, account_id)
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

const SEEDS = `
INSERT OR IGNORE INTO settings VALUES ('reply_delay','5'),('avoid_duplicate','1'),
  ('filter_offensive','0'),('daily_limit','500'),
  ('notify_new_comments','1'),('daily_report','1');
INSERT OR IGNORE INTO templates VALUES
  ('tpl_1','شكر عام','شكراً جزيلاً على تعليقك الجميل! يسعدنا تواجدك دائماً ❤️','❤️',0,strftime('%s','now')),
  ('tpl_2','رد السعر','يسعدنا خدمتك! لمعرفة السعر تفضل بالتواصل معنا على الدايركت 📩','💰',0,strftime('%s','now')),
  ('tpl_3','توجيه للتواصل','شكراً لسؤالك! تفضل راسلنا على الدايركت وسيتم الرد قريباً ✅','📩',0,strftime('%s','now')),
  ('tpl_4','رد الشكاوى','نأسف لعدم رضاك، يرجى التواصل معنا مباشرة لحل مشكلتك 🙏','😔',0,strftime('%s','now')),
  ('tpl_5','تأكيد التوفر','نعم متوفر! يمكنك الطلب عبر الرابط في البايو أو تواصل معنا 🛒','✅',0,strftime('%s','now'));
`;

// ── Init ──────────────────────────────────────────────────
async function initDB() {
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_PATH)) {
    _db = new SQL.Database(fs.readFileSync(DB_PATH));
    console.log('[DB] Loaded:', DB_PATH);
  } else {
    _db = new SQL.Database();
    console.log('[DB] Created new DB');
  }
  _db.run(SCHEMA);
  _db.run(SEEDS);
  saveNow();
  return db;
}

// Save on process exit
process.on('exit', saveNow);
process.on('SIGINT', () => { saveNow(); process.exit(0); });
process.on('SIGTERM', () => { saveNow(); process.exit(0); });

module.exports = { db, initDB, saveNow };
