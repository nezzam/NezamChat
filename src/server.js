require('dotenv').config();
const express = require('express');
const path = require('path');
const morgan = require('morgan');
const helmet = require('helmet');
const session = require('express-session');
const cron = require('node-cron');
const { initDB } = require('./models/db');

const PORT = process.env.PORT || 3000;

async function startServer() {
  // ── Init DB first ──────────────────────────────────────
  await initDB();

  const app = express();

  // ── Middleware ─────────────────────────────────────────
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(morgan('dev'));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(session({
    secret: process.env.SESSION_SECRET || 'nezamchat-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 60 * 60 * 1000 }
  }));

  // ── Static ─────────────────────────────────────────────
  app.use(express.static(path.join(__dirname, '../public')));

  // ── Routes ─────────────────────────────────────────────
  app.use('/webhook', require('./routes/webhook'));
  app.use('/auth',    require('./routes/auth'));
  app.use('/api',     require('./routes/api'));

  // ── SPA fallback ───────────────────────────────────────
  app.get('*', (req, res) =>
    res.sendFile(path.join(__dirname, '../public/index.html'))
  );

  // ── Cron: remind about token expiry every 45 days ──────
  cron.schedule('0 9 1 */2 *', () => {
    const { db } = require('./models/db');
    const accounts = db.prepare('SELECT * FROM accounts WHERE is_active = 1').all();
    console.log(`[Cron] Token check: ${accounts.length} active accounts. Meta tokens expire in ~60 days — refresh if needed.`);
  });

  // ── Listen ─────────────────────────────────────────────
  app.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════╗
║        NezamChat is Running ✓        ║
╠══════════════════════════════════════╣
║  Dashboard: http://localhost:${PORT}   ║
║  Webhook:   /webhook                 ║
║  Connect:   /auth/facebook           ║
╚══════════════════════════════════════╝
    `);
  });

  return app;
}

startServer().catch(err => {
  console.error('[Server] Failed to start:', err);
  process.exit(1);
});
