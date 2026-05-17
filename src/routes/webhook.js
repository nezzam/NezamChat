const express = require('express');
const router = express.Router();
const { db } = require('../models/db');
const { processComment } = require('../services/automation');

// ── GET /webhook — Meta verification ────────────────────
router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.META_WEBHOOK_VERIFY_TOKEN) {
    console.log('[Webhook] Verified by Meta ✓');
    return res.status(200).send(challenge);
  }
  console.warn('[Webhook] Verification failed - wrong token');
  res.sendStatus(403);
});

// ── POST /webhook — Incoming events ─────────────────────
router.post('/', express.json(), async (req, res) => {
  // Always respond 200 immediately to Meta
  res.sendStatus(200);

  const body = req.body;
  if (!body || body.object !== 'page' && body.object !== 'instagram') return;

  const entries = body.entry || [];

  for (const entry of entries) {
    const pageId = entry.id;

    // Find account in DB
    const account = db.prepare('SELECT * FROM accounts WHERE page_id = ? AND is_active = 1').get(pageId);
    if (!account) continue;

    // ── Facebook Page comments ────────────────────────
    if (body.object === 'page') {
      const changes = entry.changes || [];
      for (const change of changes) {
        if (change.field !== 'feed') continue;
        const val = change.value;

        // Only process comments (not posts, likes, etc.)
        if (val.item !== 'comment') continue;
        if (val.verb !== 'add') continue; // ignore edits/removes

        const commentData = {
          comment_id: val.comment_id,
          post_id: val.post_id,
          sender_id: val.from?.id,
          sender_name: val.from?.name || 'مستخدم فيسبوك',
          sender_username: null,
          text: val.message || '',
          timestamp: val.created_time,
          platform: 'facebook'
        };

        processComment(commentData, account).catch(e =>
          console.error('[FB Comment Error]', e.message)
        );
      }
    }

    // ── Instagram comments ────────────────────────────
    if (body.object === 'instagram') {
      const changes = entry.changes || [];
      for (const change of changes) {
        if (change.field !== 'comments') continue;
        const val = change.value;

        const commentData = {
          comment_id: val.id,
          post_id: val.media?.id,
          sender_id: val.from?.id,
          sender_name: val.from?.name || val.from?.username || 'مستخدم انستجرام',
          sender_username: val.from?.username,
          text: val.text || '',
          timestamp: Math.floor(new Date(val.timestamp).getTime() / 1000),
          platform: 'instagram'
        };

        processComment(commentData, account).catch(e =>
          console.error('[IG Comment Error]', e.message)
        );
      }
    }
  }
});

module.exports = router;
