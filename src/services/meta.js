const axios = require('axios');

const BASE = 'https://graph.facebook.com/v25.0';

class MetaAPI {
  constructor(accessToken) {
    this.token = accessToken;
    this.client = axios.create({ baseURL: BASE, timeout: 15000 });
  }

  // ── Generic request ──────────────────────────────────
  async get(path, params = {}) {
    const res = await this.client.get(path, {
      params: { ...params, access_token: this.token }
    });
    return res.data;
  }

  async post(path, data = {}, params = {}) {
    const res = await this.client.post(path, data, {
      params: { ...params, access_token: this.token }
    });
    return res.data;
  }

  // ── Auth & Token Exchange ────────────────────────────
  static async exchangeCodeForToken(code, appId, appSecret, redirectUri) {
    const res = await axios.get(`${BASE}/oauth/access_token`, {
      params: {
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: redirectUri,
        code
      }
    });
    return res.data; // { access_token, token_type, expires_in }
  }

  static async getLongLivedToken(shortToken, appId, appSecret) {
    const res = await axios.get(`${BASE}/oauth/access_token`, {
      params: {
        grant_type: 'fb_exchange_token',
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: shortToken
      }
    });
    return res.data; // { access_token, token_type, expires_in }
  }

  // ── User & Pages ─────────────────────────────────────
  async getMe() {
    return this.get('/me', { fields: 'id,name,picture' });
  }

  async getPages() {
    return this.get('/me/accounts', {
      fields: 'id,name,access_token,picture,fan_count,instagram_business_account'
    });
  }

  async getInstagramAccount(pageId) {
    return this.get(`/${pageId}`, {
      fields: 'instagram_business_account{id,name,username,profile_picture_url,followers_count}'
    });
  }

  // ── Subscribe to Webhooks ────────────────────────────
  async subscribePageToWebhook(pageId) {
    return this.post(`/${pageId}/subscribed_apps`, {
      subscribed_fields: ['feed', 'comments']
    });
  }

  async subscribeIGToWebhook(igAccountId) {
    return this.post(`/${igAccountId}/subscribed_apps`, {
      subscribed_fields: ['comments', 'mentions']
    });
  }

  // ── Comments ─────────────────────────────────────────
  async getComments(postId, after = null) {
    const params = {
      fields: 'id,from,message,timestamp,like_count',
      limit: 50
    };
    if (after) params.after = after;
    return this.get(`/${postId}/comments`, params);
  }

  async replyToComment(commentId, message) {
    // Facebook pages use /comments not /replies
    const realId = commentId.includes('_') ? commentId.split('_').pop() : commentId;
    return this.post(`/${realId}/comments`, { message });
  }

  async replyToIGComment(commentId, message) {
    const realId = commentId.includes('_') ? commentId.split('_').pop() : commentId;
    return this.post(`/${realId}/replies`, { message });
  }

  async hideComment(commentId, hide = true) {
    return this.post(`/${commentId}`, { is_hidden: hide });
  }

  async likeComment(commentId) {
    return this.post(`/${commentId}/likes`);
  }

  async deleteComment(commentId) {
    const res = await this.client.delete(`/${commentId}`, {
      params: { access_token: this.token }
    });
    return res.data;
  }

  // ── Send DM (Instagram only) ─────────────────────────
  async sendDM(igAccountId, recipientId, message) {
    return this.post(`/${igAccountId}/messages`, {
      recipient: { id: recipientId },
      message: { text: message }
    });
  }

  // ── Posts ────────────────────────────────────────────
  async getPosts(pageId, limit = 20) {
    return this.get(`/${pageId}/posts`, {
      fields: 'id,message,story,permalink_url,created_time,comments_count,likes',
      limit
    });
  }

  async getIGMedia(igAccountId, limit = 20) {
    return this.get(`/${igAccountId}/media`, {
      fields: 'id,caption,media_type,thumbnail_url,permalink,timestamp,comments_count,like_count',
      limit
    });
  }

  // ── App-level webhook subscription ──────────────────
  static async subscribeApp(appId, appSecret) {
    const appToken = `${appId}|${appSecret}`;
    const res = await axios.post(`${BASE}/${appId}/subscriptions`, null, {
      params: {
        object: 'page',
        callback_url: `${process.env.APP_URL}/webhook`,
        fields: 'feed,comments',
        verify_token: process.env.META_WEBHOOK_VERIFY_TOKEN,
        access_token: appToken
      }
    });
    return res.data;
  }
}

module.exports = MetaAPI;
