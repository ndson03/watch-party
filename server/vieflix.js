const { db } = require('./db');
const { adminUsername, authenticated, route } = require('./accounts');

const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const episodePattern = /^\/phim\/([a-z0-9-]+)\/(?!trailer(?:[/?]|$))[a-z0-9-]+\/?(?:\?[^#\s]*)?$/;

async function getVieFlixConfig() {
  const { rows } = await db.query('SELECT domain, "previousDomains", revision FROM vieflix_config');
  return rows[0];
}

function matchVieFlixEpisode(url, config) {
  const parts = /^https:\/\/(?:www\.)?([^/?#]+)(\/.*)$/.exec(url);
  if (!parts || (parts[1] !== config.domain && !config.previousDomains.includes(parts[1]))) return;
  return episodePattern.exec(parts[2]) ?? undefined;
}

function registerVieFlixRoutes(app) {
  app.get('/config/vieflix', route(async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await getVieFlixConfig());
  }));
  app.post('/config/vieflix', authenticated(async (req, res, account) => {
    if (account.username !== adminUsername) {
      return res.status(403).json({ error: 'Chỉ admin mới được đổi tên miền Vieflix.' });
    }
    const domain = typeof req.body?.domain === 'string' ? req.body.domain.trim().toLowerCase().replace(/^www\./, '') : '';
    if (domain.length > 253 || !domainPattern.test(domain) || domain === 'phimfoe.com') {
      return res.status(400).json({ error: 'Nhập tên miền hợp lệ, ví dụ vieflix.mom.' });
    }
    const { rows } = await db.query(`UPDATE vieflix_config SET
      "previousDomains" = CASE WHEN domain = $1 THEN "previousDomains"
        ELSE array_remove(array_append("previousDomains", domain), $1) END,
      revision = revision + CASE WHEN domain = $1 THEN 0 ELSE 1 END,
      domain = $1
      RETURNING domain, "previousDomains", revision`, [domain]);
    res.json(rows[0]);
  }));
}

module.exports = { getVieFlixConfig, matchVieFlixEpisode, registerVieFlixRoutes };
