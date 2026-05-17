const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { db } = require('../models/db');
const { processComment, updateStats } = require('../services/automation');
const MetaAPI = require('../services/meta');

// ── ACCOUNTS ─────────────────────────────────────────────

router.get('/accounts', (req, res) => {
  const accounts = db.prepare('SELECT * FROM accounts WHERE is_active = 1 ORDER BY created_at DESC').all();
  res.json(accounts);
});

router.delete('/accounts/:id', (req, res) => {
  db.prepare('UPDATE accounts SET is_active = 0 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── COMMENTS ─────────────────────────────────────────────

router.get('/comments', (req, res) => {
  const { platform, replied, search, limit = 50, offset = 0 } = req.query;
  let sql = 'SELECT * FROM comments WHERE hidden = 0';
  const params = [];

  if (platform && platform !== 'all') { sql += ' AND platform = ?'; params.push(platform); }
  if (replied === '0') { sql += ' AND replied = 0'; }
  if (replied === '1') { sql += ' AND replied = 1'; }
  if (search) { sql += ' AND text LIKE ?'; params.push(`%${search}%`); }

  sql += ' ORDER BY timestamp DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), parseInt(offset));

  const comments = db.prepare(sql).all(...params);
  const total = db.prepare('SELECT COUNT(*) as n FROM comments WHERE hidden = 0').get().n;
  res.json({ comments, total });
});

// Manual reply to a comment
router.post('/comments/:commentId/reply', async (req, res) => {
  const { text } = req.body;
  if (!text?.trim()) return res.status(400).json({ error: 'No reply text' });

  const comment = db.prepare('SELECT * FROM comments WHERE comment_id = ?').get(req.params.commentId);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });

  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(comment.account_id);
  if (!account) return res.status(404).json({ error: 'Account not found' });

  try {
    const api = new MetaAPI(account.access_token);
    if (comment.platform === 'instagram') {
      await api.replyToIGComment(comment.comment_id, text);
    } else {
      await api.replyToComment(comment.comment_id, text);
    }

    const now = Math.floor(Date.now() / 1000);
    db.prepare('UPDATE comments SET replied=1, reply_text=?, replied_at=?, is_auto=0 WHERE comment_id=?')
      .run(text, now, comment.comment_id);

    updateStats(account.id, 'manual');
    res.json({ ok: true });
  } catch (err) {
    console.error('[Reply Error]', err.response?.data || err.message);
    res.status(500).json({ error: err.response?.data?.error?.message || err.message });
  }
});

// Hide/unhide comment
router.post('/comments/:commentId/hide', async (req, res) => {
  const { hide = true } = req.body;
  const comment = db.prepare('SELECT * FROM comments WHERE comment_id = ?').get(req.params.commentId);
  if (!comment) return res.status(404).json({ error: 'Not found' });

  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(comment.account_id);
  try {
    const api = new MetaAPI(account.access_token);
    await api.hideComment(comment.comment_id, hide);
    db.prepare('UPDATE comments SET hidden = ? WHERE comment_id = ?').run(hide ? 1 : 0, comment.comment_id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete comment
router.delete('/comments/:commentId', async (req, res) => {
  const comment = db.prepare('SELECT * FROM comments WHERE comment_id = ?').get(req.params.commentId);
  if (!comment) return res.status(404).json({ error: 'Not found' });

  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(comment.account_id);
  try {
    const api = new MetaAPI(account.access_token);
    await api.deleteComment(comment.comment_id);
    db.prepare('DELETE FROM comments WHERE comment_id = ?').run(comment.comment_id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── RULES ────────────────────────────────────────────────

router.get('/rules', (req, res) => {
  const rules = db.prepare('SELECT * FROM rules ORDER BY created_at DESC').all();
  res.json(rules);
});

router.post('/rules', (req, res) => {
  const { name, platform, keywords, match_type, reply_text, reply_variants, send_dm, dm_text, delay_sec, daily_limit } = req.body;
  if (!name || !reply_text || !keywords?.length) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  const id = `rule_${uuidv4()}`;
  db.prepare(`
    INSERT INTO rules (id, name, platform, keywords, match_type, reply_text, reply_variants, send_dm, dm_text, delay_sec, daily_limit, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    id, name, platform || 'all',
    JSON.stringify(keywords),
    match_type || 'any',
    reply_text,
    reply_variants ? JSON.stringify(reply_variants) : null,
    send_dm ? 1 : 0,
    dm_text || null,
    parseInt(delay_sec) || 5,
    parseInt(daily_limit) || 0
  );
  const rule = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  res.json(rule);
});

router.put('/rules/:id', (req, res) => {
  const { name, platform, keywords, match_type, reply_text, reply_variants, send_dm, dm_text, is_active, delay_sec, daily_limit } = req.body;
  const now = Math.floor(Date.now() / 1000);
  db.prepare(`
    UPDATE rules SET
      name=?, platform=?, keywords=?, match_type=?, reply_text=?,
      reply_variants=?, send_dm=?, dm_text=?, is_active=?, delay_sec=?, daily_limit=?, updated_at=?
    WHERE id=?
  `).run(
    name, platform || 'all',
    JSON.stringify(keywords),
    match_type || 'any',
    reply_text,
    reply_variants ? JSON.stringify(reply_variants) : null,
    send_dm ? 1 : 0,
    dm_text || null,
    is_active ? 1 : 0,
    parseInt(delay_sec) || 5,
    parseInt(daily_limit) || 0,
    now,
    req.params.id
  );
  res.json({ ok: true });
});

router.patch('/rules/:id/toggle', (req, res) => {
  const rule = db.prepare('SELECT is_active FROM rules WHERE id=?').get(req.params.id);
  if (!rule) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE rules SET is_active=? WHERE id=?').run(rule.is_active ? 0 : 1, req.params.id);
  res.json({ is_active: !rule.is_active });
});

router.delete('/rules/:id', (req, res) => {
  db.prepare('DELETE FROM rules WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── TEMPLATES ────────────────────────────────────────────

router.get('/templates', (req, res) => {
  res.json(db.prepare('SELECT * FROM templates ORDER BY used_count DESC').all());
});

router.post('/templates', (req, res) => {
  const { name, text, emoji } = req.body;
  if (!name || !text) return res.status(400).json({ error: 'Missing fields' });
  const id = `tpl_${uuidv4()}`;
  db.prepare('INSERT INTO templates (id, name, text, emoji) VALUES (?, ?, ?, ?)').run(id, name, text, emoji || '💬');
  res.json(db.prepare('SELECT * FROM templates WHERE id=?').get(id));
});

router.put('/templates/:id', (req, res) => {
  const { name, text, emoji } = req.body;
  db.prepare('UPDATE templates SET name=?, text=?, emoji=? WHERE id=?').run(name, text, emoji || '💬', req.params.id);
  res.json({ ok: true });
});

router.delete('/templates/:id', (req, res) => {
  db.prepare('DELETE FROM templates WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.post('/templates/:id/use', (req, res) => {
  db.prepare('UPDATE templates SET used_count = used_count + 1 WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ── ANALYTICS ────────────────────────────────────────────

router.get('/analytics', (req, res) => {
  const days = parseInt(req.query.days) || 7;
  const since = new Date();
  since.setDate(since.getDate() - days);
  const sinceStr = since.toISOString().split('T')[0];

  const daily = db.prepare(`
    SELECT date,
           SUM(total_comments) as total,
           SUM(auto_replies) as auto,
           SUM(manual_replies) as manual
    FROM daily_stats
    WHERE date >= ?
    GROUP BY date ORDER BY date ASC
  `).all(sinceStr);

  const totals = db.prepare(`
    SELECT
      SUM(total_comments) as total_comments,
      SUM(auto_replies) as auto_replies,
      SUM(manual_replies) as manual_replies
    FROM daily_stats WHERE date >= ?
  `).get(sinceStr);

  const byPlatform = db.prepare(`
    SELECT platform, COUNT(*) as cnt
    FROM comments WHERE datetime(timestamp,'unixepoch') >= ?
    GROUP BY platform
  `).all(sinceStr);

  const topKeywords = db.prepare(`
    SELECT name, triggered FROM rules WHERE triggered > 0 ORDER BY triggered DESC LIMIT 10
  `).all();

  const pending = db.prepare('SELECT COUNT(*) as n FROM comments WHERE replied = 0 AND hidden = 0').get().n;

  res.json({ daily, totals, byPlatform, topKeywords, pending });
});

// ── SETTINGS ─────────────────────────────────────────────

router.get('/settings', (req, res) => {
  const rows = db.prepare('SELECT * FROM settings').all();
  const s = {};
  rows.forEach(r => s[r.key] = r.value);
  res.json(s);
});

router.post('/settings', (req, res) => {
  const settings = req.body;
  const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(settings)) {
    stmt.run(key, String(value));
  }
  res.json({ ok: true });
});

// ── SYNC: Pull recent comments manually ─────────────────
router.post('/sync/:accountId', async (req, res) => {
  const account = db.prepare('SELECT * FROM accounts WHERE id = ? AND is_active = 1').get(req.params.accountId);
  if (!account) return res.status(404).json({ error: 'Account not found' });

  try {
    const api = new MetaAPI(account.access_token);
    let synced = 0;

    if (account.platform === 'facebook') {
      const posts = await api.getPosts(account.page_id, 5);
      const since = Math.floor(Date.now()/1000) - (24 * 60 * 60); // last 24h only
      for (const post of (posts.data || [])) {
        const comments = await api.getComments(post.id);
        for (const c of (comments.data || [])) {
          // Skip comments older than 24 hours
          const ts = Math.floor(new Date(c.created_time).getTime() / 1000);
          if (ts < since) continue;
          await processComment({
            comment_id: c.id,
            post_id: post.id,
            sender_id: c.from?.id,
            sender_name: c.from?.name || 'مستخدم فيسبوك',
            text: c.message || '',
            timestamp: ts,
            platform: 'facebook'
          }, account);
          synced++;
        }
      }
    } else if (account.platform === 'instagram') {
      const media = await api.getIGMedia(account.page_id, 5);
      const since = Math.floor(Date.now()/1000) - (24 * 60 * 60);
      for (const m of (media.data || [])) {
        const comments = await api.getComments(m.id);
        for (const c of (comments.data || [])) {
          const ts = Math.floor(new Date(c.timestamp || c.created_time).getTime() / 1000);
          if (ts < since) continue;
          await processComment({
            comment_id: c.id,
            post_id: m.id,
            sender_id: c.from?.id,
            sender_name: c.from?.name || c.from?.username || 'مستخدم انستجرام',
            sender_username: c.from?.username,
            text: c.message || c.text || '',
            timestamp: ts,
            platform: 'instagram'
          }, account);
          synced++;
        }
      }
    }

    res.json({ ok: true, synced });
  } catch (err) {
    console.error('[Sync Error]', err.response?.data || err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
