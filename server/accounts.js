const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { db } = require('./db');

const scrypt = promisify(crypto.scrypt);
const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');
const adminUsername = 'ndson';

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return `${salt}:${key.toString('hex')}`;
}

async function initializeAdmin() {
  const password = process.env.WATCH_PARTY_ADMIN_PASSWORD;
  if (!password) return;
  if (password.length < 16 || password.length > 128) {
    throw new Error('WATCH_PARTY_ADMIN_PASSWORD must be 16–128 characters');
  }
  await db.query('INSERT INTO accounts VALUES ($1,$2,$2,$3) ON CONFLICT (username) DO NOTHING',
    [crypto.randomUUID(), adminUsername, await hashPassword(password)]);
}

async function findSession(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return undefined;
  const { rows } = await db.query(`SELECT a.id, a.username, a.nickname FROM sessions s
    JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = $1 AND s.expires_at > now()`, [tokenHash(token)]);
  return rows[0];
}

function route(handler) {
  return (req, res) => Promise.resolve(handler(req, res)).catch((error) => {
    console.error(error.message);
    res.status(500).json({ error: 'Server đang gặp lỗi.' });
  });
}

function authenticated(handler) {
  return route(async (req, res) => {
    const token = req.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
    const account = await findSession(token);
    if (!account) return res.status(401).json({ error: 'Vui lòng đăng nhập lại.' });
    return handler(req, res, account, token);
  });
}

function registerAccountRoutes(app) {
  app.post('/auth/logout', authenticated(async (_req, res, _account, token) => {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
    res.sendStatus(204);
  }));
  app.post('/auth/:action', route(async (req, res) => {
    const { action } = req.params;
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = req.body?.password;
    if (!['register', 'login'].includes(action) || !/^[a-z0-9_.-]{3,32}$/.test(username) ||
      typeof password !== 'string' || password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Tên đăng nhập cần 3–32 ký tự hợp lệ, mật khẩu cần 6–128 ký tự.' });
    }
    let account;
    if (action === 'register') {
      if (username === adminUsername) return res.status(409).json({ error: 'Tên đăng nhập đã được dành riêng.' });
      const nickname = typeof req.body.nickname === 'string' ? req.body.nickname.trim().slice(0, 40) || username : username;
      const result = await db.query(`INSERT INTO accounts VALUES ($1,$2,$3,$4) ON CONFLICT (username) DO NOTHING
        RETURNING id, username, nickname`, [crypto.randomUUID(), username, nickname, await hashPassword(password)]);
      account = result.rows[0];
      if (!account) return res.status(409).json({ error: 'Tên đăng nhập đã được dùng.' });
    } else {
      const { rows } = await db.query('SELECT * FROM accounts WHERE username = $1', [username]);
      const record = rows[0];
      const [salt, hash] = record?.password.split(':') ?? ['00000000000000000000000000000000', '0'.repeat(128)];
      const key = await scrypt(password, salt, 64);
      if (!crypto.timingSafeEqual(key, Buffer.from(hash, 'hex')) || !record) {
        return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
      }
      account = { id: record.id, username, nickname: record.nickname };
    }
    const token = crypto.randomBytes(32).toString('hex');
    await db.query("INSERT INTO sessions VALUES ($1,$2,now() + interval '30 days')", [tokenHash(token), account.id]);
    res.json({ account, token });
  }));
  app.get('/auth/me', authenticated((_req, res, account) => res.json(account)));
}

module.exports = { adminUsername, initializeAdmin, route, findSession, authenticated, registerAccountRoutes };
