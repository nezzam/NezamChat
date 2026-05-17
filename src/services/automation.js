const { db } = require('../models/db');
const MetaAPI = require('./meta');

// ── Keyword matching ─────────────────────────────────────
function matchesRule(commentText, rule) {
  const text = commentText.toLowerCase().trim();
  const keywords = JSON.parse(rule.keywords);
  if (!keywords.length) return false;

  if (rule.match_type === 'exact') {
    return keywords.some(k => text === k.toLowerCase().trim());
  }
  if (rule.match_type === 'all') {
    return keywords.every(k => text.includes(k.toLowerCase().trim()));
  }
  // default: 'any'
  return keywords.some(k => text.includes(k.toLowerCase().trim()));
}

// Pick reply text (random from variants or single)
function pickReply(rule) {
  if (rule.reply_variants) {
    try {
      const variants = JSON.parse(rule.reply_variants);
      if (variants.length > 0) {
        return variants[Math.floor(Math.random() * variants.length)];
      }
    } catch (_) {}
  }
  return rule.reply_text;
}

// ── Check daily limit ────────────────────────────────────
function underDailyLimit(ruleId, limit) {
  if (!limit || limit === 0) return true;
  const today = new Date().toISOString().split('T')[0];
  const row = db.prepare(
    `SELECT COUNT(*) as cnt FROM comments
     WHERE rule_id = ? AND date(datetime(replied_at,'unixepoch')) = ?`
  ).get(ruleId, today);
  return (row?.cnt || 0) < limit;
}

// ── Check duplicate (same person, same rule, same day) ───
function isDuplicate(senderId, ruleId) {
  const avoid = db.prepare(`SELECT value FROM settings WHERE key='avoid_duplicate'`).get();
  if (avoid?.value !== '1') return false;
  const today = new Date().toISOString().split('T')[0];
  const row = db.prepare(
    `SELECT id FROM comments
     WHERE sender_id = ? AND rule_id = ? AND is_auto = 1
       AND date(datetime(replied_at,'unixepoch')) = ?`
  ).get(senderId, ruleId, today);
  return !!row;
}

// ── Main: process incoming comment ──────────────────────
async function processComment(commentData, account) {
  const {
    comment_id, post_id, sender_id, sender_name,
    sender_username, text, timestamp, platform
  } = commentData;

  // Save comment to DB first
  const existing = db.prepare('SELECT id FROM comments WHERE comment_id = ?').get(comment_id);
  if (existing) return; // already processed

  const commentRow = {
    id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,
    platform,
    account_id: account.id,
    comment_id,
    post_id: post_id || null,
    sender_id: sender_id || null,
    sender_name: sender_name || 'مجهول',
    sender_username: sender_username || null,
    text: text || '',
    timestamp: timestamp || Math.floor(Date.now() / 1000),
    replied: 0,
    is_auto: 0,
    hidden: 0,
    raw: JSON.stringify(commentData)
  };

  db.prepare(`
    INSERT OR IGNORE INTO comments
    (id,platform,account_id,comment_id,post_id,sender_id,sender_name,sender_username,text,timestamp,replied,is_auto,hidden,raw)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    commentRow.id, commentRow.platform, commentRow.account_id, commentRow.comment_id,
    commentRow.post_id, commentRow.sender_id, commentRow.sender_name, commentRow.sender_username,
    commentRow.text, commentRow.timestamp, commentRow.replied, commentRow.is_auto,
    commentRow.hidden, commentRow.raw
  );

  // Update daily stats
  updateStats(account.id, 'total');

  if (!text || text.trim() === '') return;

  // Get active rules for this platform
  const rules = db.prepare(`
    SELECT * FROM rules
    WHERE is_active = 1
      AND (platform = 'all' OR platform = ?)
    ORDER BY created_at ASC
  `).all(platform);

  for (const rule of rules) {
    if (!matchesRule(text, rule)) continue;
    if (!underDailyLimit(rule.id, rule.daily_limit)) continue;
    if (isDuplicate(sender_id, rule.id)) continue;

    // Delay before sending
    const delay = parseInt(rule.delay_sec || 5) * 1000;
    await new Promise(r => setTimeout(r, delay));

    const replyText = pickReply(rule);
    const api = new MetaAPI(account.access_token);

    try {
      if (platform === 'instagram') {
        await api.replyToIGComment(comment_id, replyText);
      } else {
        await api.replyToComment(comment_id, replyText);
      }

      // Send DM if configured
      if (rule.send_dm && rule.dm_text && sender_id) {
        try {
          if (platform === 'instagram') {
            await api.sendDM(account.page_id, sender_id, rule.dm_text);
          }
        } catch (dmErr) {
          console.error('[DM Error]', dmErr.message);
        }
      }

      // Mark as replied
      const now = Math.floor(Date.now() / 1000);
      db.prepare(`
        UPDATE comments SET replied=1, reply_text=?, replied_at=?, rule_id=?, is_auto=1
        WHERE comment_id=?
      `).run(replyText, now, rule.id, comment_id);

      // Increment rule trigger count
      db.prepare(`UPDATE rules SET triggered = triggered + 1, updated_at=? WHERE id=?`)
        .run(now, rule.id);

      updateStats(account.id, 'auto');
      console.log(`[AutoReply] Replied to ${sender_name} (${platform}) via rule: ${rule.name}`);
      break; // Only one rule per comment
    } catch (err) {
      console.error(`[AutoReply Error] Rule: ${rule.name}`, err.response?.data || err.message);
    }
  }
}

function updateStats(accountId, type) {
  const today = new Date().toISOString().split('T')[0];
  db.prepare(`
    INSERT INTO daily_stats (date, account_id, total_comments, auto_replies, manual_replies)
    VALUES (?, ?, 0, 0, 0)
    ON CONFLICT(date, account_id) DO NOTHING
  `).run(today, accountId);

  if (type === 'total') {
    db.prepare(`UPDATE daily_stats SET total_comments = total_comments + 1 WHERE date=? AND account_id=?`)
      .run(today, accountId);
  } else if (type === 'auto') {
    db.prepare(`UPDATE daily_stats SET auto_replies = auto_replies + 1 WHERE date=? AND account_id=?`)
      .run(today, accountId);
  } else if (type === 'manual') {
    db.prepare(`UPDATE daily_stats SET manual_replies = manual_replies + 1 WHERE date=? AND account_id=?`)
      .run(today, accountId);
  }
}

module.exports = { processComment, updateStats };
