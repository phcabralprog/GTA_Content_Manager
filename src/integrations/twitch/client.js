const { env } = require('../../config/env');
const { sleep } = require('../../utils/time');

class TwitchError extends Error {
  constructor(message, status, details = {}) {
    super(message);
    this.name = 'TwitchError';
    this.status = status;
    this.details = details;
  }
}

class TwitchClient {
  constructor(options = {}) {
    this.clientId = options.clientId ?? env.twitchClientId;
    this.clientSecret = options.clientSecret ?? env.twitchClientSecret;
    this.fetch = options.fetch ?? global.fetch;
    this.sleep = options.sleep ?? sleep;
    this.timeoutMs = options.timeoutMs ?? env.twitchTimeoutMs;
    this.maxRetries = options.maxRetries ?? env.twitchMaxRetries;
    this.token = null;
    this.tokenExpiresAt = 0;
    this.rateLimit = {};
  }

  configured() { return Boolean(this.clientId && this.clientSecret); }

  async getToken(force = false) {
    if (!this.configured()) throw new TwitchError('Credenciais Twitch não configuradas', 503);
    if (!force && this.token && Date.now() < this.tokenExpiresAt - 60000) return this.token;
    const url = new URL('https://id.twitch.tv/oauth2/token');
    url.search = new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, grant_type: 'client_credentials' });
    const response = await this.fetchWithTimeout(url, { method: 'POST' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.access_token) throw new TwitchError('Falha ao obter token da Twitch', response.status, { error: body.message });
    this.token = body.access_token;
    this.tokenExpiresAt = Date.now() + Number(body.expires_in || 0) * 1000;
    return this.token;
  }

  async fetchWithTimeout(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try { return await this.fetch(url, { ...options, signal: controller.signal }); }
    catch (error) {
      if (error.name === 'AbortError') throw new TwitchError('Timeout ao consultar a Twitch', 504);
      throw error;
    } finally { clearTimeout(timer); }
  }

  updateRateLimit(headers) {
    this.rateLimit = {
      limit: Number(headers.get('ratelimit-limit')) || null,
      remaining: Number(headers.get('ratelimit-remaining')) || null,
      reset: Number(headers.get('ratelimit-reset')) || null
    };
  }

  async request(path, params = {}, attempt = 0, refreshed = false) {
    const token = await this.getToken();
    const url = new URL(`https://api.twitch.tv/helix/${path}`);
    for (const [key, value] of Object.entries(params)) {
      const values = Array.isArray(value) ? value : [value];
      for (const item of values) if (item !== undefined && item !== null && item !== '') url.searchParams.append(key, item);
    }
    let response;
    try {
      response = await this.fetchWithTimeout(url, { headers: { 'Client-Id': this.clientId, Authorization: `Bearer ${token}` } });
    } catch (error) {
      if (attempt < this.maxRetries) {
        await this.sleep(Math.min(1000 * (2 ** attempt) + Math.random() * 250, 10000));
        return this.request(path, params, attempt + 1, refreshed);
      }
      throw error;
    }
    this.updateRateLimit(response.headers);
    if (response.status === 401 && !refreshed) {
      await this.getToken(true);
      return this.request(path, params, attempt, true);
    }
    if (response.status === 429 && attempt < this.maxRetries) {
      const reset = this.rateLimit.reset ? this.rateLimit.reset * 1000 : Date.now() + 1000 * (2 ** attempt);
      await this.sleep(Math.max(0, Math.min(reset - Date.now() + 100, 15 * 60000)));
      return this.request(path, params, attempt + 1, refreshed);
    }
    if (response.status >= 500 && attempt < this.maxRetries) {
      await this.sleep(Math.min(1000 * (2 ** attempt) + Math.random() * 250, 10000));
      return this.request(path, params, attempt + 1, refreshed);
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new TwitchError(body.message || 'Erro da Twitch', response.status, { path, error: body.error });
    return body;
  }

  async findGame(name = 'Grand Theft Auto VI') {
    const exact = await this.request('games', { name });
    const match = exact.data?.find((game) => game.name.toLowerCase() === name.toLowerCase());
    if (match) return match;
    const search = await this.request('search/categories', { query: name, first: 20 });
    return search.data?.find((game) => game.name.toLowerCase() === name.toLowerCase()) || null;
  }

  async getClipsPage({ gameId, startedAt, endedAt, after, first = 100 }) {
    if (!gameId) throw new Error('Informe gameId');
    return this.request('clips', {
      game_id: gameId, started_at: startedAt,
      ended_at: endedAt, first: Math.max(1, Math.min(first, 100)), after
    });
  }

  async getClipsByIds(ids) {
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100) throw new Error('O lote deve conter de 1 a 100 IDs');
    return (await this.request('clips', { id: ids })).data || [];
  }
}

module.exports = { TwitchClient, TwitchError };
