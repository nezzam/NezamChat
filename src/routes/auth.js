const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { db } = require('../models/db');
const MetaAPI = require('../services/meta');

const SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'pages_manage_engagement',
  'pages_manage_metadata',
  'pages_messaging',
  'pages_read_user_content',
  'instagram_basic',
  'instagram_manage_comments',
  'instagram_manage_messages',
  'public_profile'
].join(',');

// Skip ngrok browser warning for all auth routes
router.use((req, res, next) => {
  res.setHeader('ngrok-skip-browser-warning', 'true');
  next();
});

// ── GET /auth/facebook — Start OAuth ────────────────────
router.get('/facebook', (req, res) => {
  const redirectUri = `${process.env.APP_URL}/auth/callback`;
  const url = `https://www.facebook.com/v25.0/dialog/oauth?` +
    `client_id=${process.env.META_APP_ID}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${encodeURIComponent(SCOPES)}` +
    `&response_type=code` +
    `&state=facebook`;
  res.redirect(url);
});

// ── GET /auth/instagram — Start OAuth (same flow) ───────
router.get('/instagram', (req, res) => {
  const redirectUri = `${process.env.APP_URL}/auth/callback`;
  const url = `https://www.facebook.com/v25.0/dialog/oauth?` +
    `client_id=${process.env.META_APP_ID}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${encodeURIComponent(SCOPES)}` +
    `&response_type=code` +
    `&state=instagram`;
  res.redirect(url);
});

// ── GET /auth/callback — OAuth callback ─────────────────
router.get('/callback', async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    console.error('[Auth] OAuth error:', error);
    return res.redirect('/?error=oauth_denied');
  }

  if (!code) return res.redirect('/?error=no_code');

  try {
    const redirectUri = `${process.env.APP_URL}/auth/callback`;

    // 1. Exchange code for short-lived token
    const tokenData = await MetaAPI.exchangeCodeForToken(
      code,
      process.env.META_APP_ID,
      process.env.META_APP_SECRET,
      redirectUri
    );

    // 2. Get long-lived token
    const longData = await MetaAPI.getLongLivedToken(
      tokenData.access_token,
      process.env.META_APP_ID,
      process.env.META_APP_SECRET
    );

    const userToken = longData.access_token;
    const api = new MetaAPI(userToken);

    // 3. Get user's pages
    const pagesData = await api.getPages();
    const pages = pagesData.data || [];

    if (pages.length === 0) {
      return res.redirect('/?error=no_pages');
    }

    for (const page of pages) {
      const pageApi = new MetaAPI(page.access_token);

      // Save Facebook Page
      if (state === 'facebook' || state === 'instagram') {
        const existingPage = db.prepare('SELECT id FROM accounts WHERE page_id = ?').get(page.id);

        if (!existingPage) {
          db.prepare(`
            INSERT INTO accounts (id, platform, page_id, page_name, access_token, picture_url, followers, is_active)
            VALUES (?, 'facebook', ?, ?, ?, ?, ?, 1)
          `).run(
            uuidv4(), page.id, page.name,
            page.access_token,
            page.picture?.data?.url || null,
            page.fan_count || 0
          );

          // Subscribe to webhook automatically
          try {
            await pageApi.post(`/${page.id}/subscribed_apps`, {
              subscribed_fields: 'feed,messages'
            });
            console.log(`[Auth] Subscribed ${page.name} to webhooks`);
          } catch (e) {
            console.error('[Auth] Webhook subscribe error:', e.response?.data?.error?.message);
          }
        } else {
          // Update token
          db.prepare('UPDATE accounts SET access_token=?, page_name=?, is_active=1 WHERE page_id=?')
            .run(page.access_token, page.name, page.id);
        }

        // Check for connected Instagram Business Account
        if (page.instagram_business_account) {
          const igId = page.instagram_business_account.id;
          try {
            const igData = await pageApi.get(`/${igId}`, {
              fields: 'id,name,username,profile_picture_url,followers_count'
            });

            const existingIG = db.prepare('SELECT id FROM accounts WHERE page_id = ?').get(igId);
            if (!existingIG) {
              db.prepare(`
                INSERT INTO accounts (id, platform, page_id, page_name, username, access_token, picture_url, followers, is_active)
                VALUES (?, 'instagram', ?, ?, ?, ?, ?, ?, 1)
              `).run(
                uuidv4(), igId,
                igData.name || page.name,
                igData.username,
                page.access_token,
                igData.profile_picture_url || null,
                igData.followers_count || 0
              );
              console.log(`[Auth] Added Instagram account @${igData.username}`);
            } else {
              db.prepare('UPDATE accounts SET access_token=?, is_active=1 WHERE page_id=?')
                .run(page.access_token, igId);
            }
          } catch (igErr) {
            console.error('[Auth] IG account fetch error:', igErr.message);
          }
        }
      }
    }

    res.redirect('/?success=connected');
  } catch (err) {
    console.error('[Auth] Callback error:', err.response?.data || err.message);
    res.redirect('/?error=auth_failed');
  }
});

// ── DELETE /auth/disconnect/:id ──────────────────────────
router.delete('/disconnect/:id', (req, res) => {
  db.prepare('UPDATE accounts SET is_active = 0 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
