const fs = require('node:fs');
const path = require('node:path');
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const express = require('express');
const http = require('node:http');
const { Server } = require('socket.io');
const cors = require('cors');
const crypto = require('node:crypto');
const { db, initialize, history, readReceipts } = require('./db');
const { authenticated, findSession, initializeAdmin, registerAccountRoutes } = require('./accounts');
const { getVieFlixConfig, matchVieFlixEpisode, registerVieFlixRoutes } = require('./vieflix');

const app = express();
app.use(cors(), express.json({ limit: '16kb' }));
registerAccountRoutes(app);
registerVieFlixRoutes(app);
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, maxHttpBufferSize: 16_384 });
const liveRooms = new Map();
const queues = new Map();
const typingTimers = new Map();
const disconnectLogTimers = new Map();
const disconnectGraceMs = 5000;
const roomCode = /^\d{6}$/;
const roomAlphabet = '0123456789';

function inRoom(id, operation) {
  const previous = queues.get(id) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  queues.set(id, current);
  const cleanup = () => { if (queues.get(id) === current) queues.delete(id); };
  current.then(cleanup, cleanup);
  return current;
}

app.get('/', (_req, res) => res.json({ name: 'watch-party-api', ok: true, health: '/health' }));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: liveRooms.size }));
app.get('/invite/:id', (req, res) => {
  const { id } = req.params;
  if (!roomCode.test(id)) return res.status(404).send('Mã phòng không hợp lệ.');
  const link = `watchparty:///?room=${id}`;
  res.type('html').send(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Lời mời Watch Party</title><body><main><h1>Watch Party</h1><p>Mã phòng: ${id}</p><p><a href="${link}">Mở app và vào phòng</a></p><p>Bạn cần cài Watch Party để vào phòng.</p></main><script>location.href = "${link}";</script></body></html>`);
});
app.get('/rooms', authenticated(async (_req, res, account) => {
  const { rows } = await db.query(
    `SELECT r.id, r.name, r.owner_id = $1 AS "isOwner", r.created_at AS "createdAt",
      COALESCE(r.expires_at <= now(), false) AS closed, COALESCE(watch_stats."watchCount", 0)::int AS "watchCount",
      (r.active_seconds + CASE WHEN r.active_started_at IS NULL THEN 0
        ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - r.active_started_at)))::bigint) END)::int AS "activeSeconds"
     FROM room_members m JOIN rooms r ON r.id = m.room_id
     LEFT JOIN LATERAL (
       SELECT COUNT(DISTINCT e.episode_url)::int AS "watchCount"
       FROM room_events e
       WHERE e.room_id = r.id AND e.kind = 'activity'
         AND e.content IN ('đã chuyển phim', 'đã chuyển tập') AND e.episode_url IS NOT NULL
     ) watch_stats ON true
     WHERE m.account_id = $1 ORDER BY m.last_joined_at DESC`,
    [account.id],
  );
  res.json(rows);
}));
app.post('/rooms', authenticated(async (req, res, account) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (name.length > 60) return res.status(400).json({ error: 'Tên phòng tối đa 60 ký tự.' });
  for (let attempt = 0; attempt < 10; attempt++) {
    const id = Array.from({ length: 6 }, () => roomAlphabet[crypto.randomInt(roomAlphabet.length)]).join('');
    const { rowCount } = await db.query("WITH created AS (INSERT INTO rooms (id,owner_id,name,expires_at) VALUES ($1,$2,$3,now() + interval '10 minutes') ON CONFLICT (id) DO NOTHING RETURNING id) " +
      'INSERT INTO room_members (room_id,account_id) SELECT id,$2 FROM created', [id, account.id, name || null]);
    if (rowCount) return res.status(201).json({ id });
  }
  res.status(503).json({ error: 'Chưa tạo được mã phòng. Vui lòng thử lại.' });
}));
app.post('/rooms/:id/reopen', authenticated(async (req, res, account) => {
  const { id } = req.params;
  if (!roomCode.test(id)) return res.status(404).json({ error: 'Mã phòng không hợp lệ.' });

  const canReopen = await inRoom(id, async () => {
    const { rowCount } = await db.query(
      `UPDATE rooms SET expires_at = CASE WHEN expires_at <= now() THEN now() + interval '10 minutes' ELSE expires_at END
       WHERE id = $1 AND owner_id = $2`,
      [id, account.id],
    );
    return rowCount > 0;
  });
  if (!canReopen) return res.status(404).json({ error: 'Không tìm thấy phòng bạn đã tạo.' });
  res.json({ id });
}));
app.delete('/rooms/:id', authenticated(async (req, res, account) => {
  const { id } = req.params;
  if (!roomCode.test(id)) return res.status(404).json({ error: 'Mã phòng không hợp lệ.' });

  const { rowCount } = await db.query(
    'DELETE FROM room_members WHERE room_id = $1 AND account_id = $2',
    [id, account.id],
  );
  if (!rowCount) return res.status(404).json({ error: 'Phòng không có trong danh sách của bạn.' });
  res.status(204).end();
}));
app.get('/rooms/:id/history', authenticated(async (req, res, account) => {
  const { rowCount } = await db.query('SELECT 1 FROM room_members WHERE room_id = $1 AND account_id = $2', [req.params.id, account.id]);
  if (!rowCount) return res.status(404).json({ error: 'Không tìm thấy lịch sử phòng.' });
  res.json(await history(req.params.id));
}));

const handleGifRequest = authenticated(async (req, res) => {
  const trending = req.path === '/gifs/trending';
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const requestedOffset = Number.parseInt(String(req.query.offset ?? '0'), 10);
  const offset = Number.isFinite(requestedOffset) ? Math.max(0, Math.min(trending ? 499 : 4999, requestedOffset)) : 0;
  const platform = req.query.platform === 'ios' ? 'IOS' : 'ANDROID';
  const apiKey = process.env[`GIPHY_API_KEY_${platform}`] || process.env.GIPHY_API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'Chưa cấu hình GIPHY API key trên server.' });
  if (!trending && !query) return res.status(400).json({ error: 'Nhập từ khóa để tìm GIF.' });
  const params = new URLSearchParams({ api_key: apiKey, limit: '24', offset: String(offset), rating: 'g' });
  if (!trending) {
    params.set('q', query);
    params.set('lang', 'vi');
  }
  const endpoint = trending ? 'trending' : 'search';
  const response = await fetch(`https://api.giphy.com/v1/gifs/${endpoint}?${params}`);
  if (!response.ok) return res.status(response.status === 429 ? 429 : 502).json({ error: 'GIPHY chưa trả được kết quả. Thử lại sau.' });
  const result = await response.json();
  const gifs = (Array.isArray(result.data) ? result.data : []).flatMap((item) => {
    const original = item.images?.original;
    const preview = item.images?.fixed_width ?? item.images?.downsized;
    if (typeof item.id !== 'string' || !original?.url || !preview?.url) return [];
    const width = Number(original.width);
    const height = Number(original.height);
    const previewWidth = Number(preview.width);
    const previewHeight = Number(preview.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || !Number.isFinite(previewWidth) || !Number.isFinite(previewHeight) || previewWidth <= 0 || previewHeight <= 0) return [];
    return [{ id: item.id, title: String(item.title ?? '').slice(0, 120), url: original.url, previewUrl: preview.url, width, height, previewWidth, previewHeight, giphyUrl: item.url }];
  });
  const pagination = result.pagination ?? {};
  const nextOffset = Number(pagination.offset ?? offset) + Number(pagination.count ?? result.data?.length ?? gifs.length);
  const totalCount = Number(pagination.total_count ?? 0);
  const maxOffset = trending ? 499 : 4999;
  res.json({ gifs, nextOffset, hasMore: Number.isFinite(nextOffset) && nextOffset <= maxOffset && nextOffset < totalCount });
});
app.get('/gifs/search', handleGifRequest);
app.get('/gifs/trending', handleGifRequest);

io.use(async (socket, next) => {
  try {
    const account = await findSession(socket.handshake.auth?.token);
    if (!account) return next(new Error('Vui lòng đăng nhập lại.'));
    socket.data.account = account;
    next();
  } catch (error) {
    console.error(error.message);
    next(new Error('Không kết nối được máy chủ.'));
  }
});

function broadcastPresence(room) {
  io.to(room.id).emit('ROOM_PRESENCE', { name: room.name, memberCount: new Set(room.members.values()).size });
}

function snapshot(room, socketId) {
  return { ...room.playback, roomId: room.id, leaderId: room.leaderId, isLeader: room.leaderId === socketId };
}

async function saveEvent(socket, room, kind, content, metadata = {}) {
  const { account } = socket.data;
  const result = await db.query(
    'INSERT INTO room_events (id, room_id, account_id, nickname, kind, content, episode_url, position, attachment) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ' +
    'RETURNING id, room_id AS "roomId", account_id AS "accountId", nickname, kind, content, episode_url AS "episodeUrl", position, attachment, created_at AS "createdAt"',
    [crypto.randomUUID(), room.id, account.id, account.nickname, kind, content,
      metadata.episodeUrl ?? room.playback.episodeUrl ?? null,
      metadata.position ?? room.playback.currentTime ?? null,
      metadata.attachment ?? null],
  );
  const event = { ...result.rows[0], senderId: socket.id,
    ...(metadata.clientMessageId ? { clientMessageId: metadata.clientMessageId } : {}) };
  io.to(room.id).emit('CHAT_MESSAGE', event);
  return event;
}

function onActiveRoom(socket, event, operation) {
  socket.on(event, (payload, acknowledgement) => {
    const acknowledge = typeof acknowledgement === 'function' ? acknowledgement : undefined;
    const id = socket.data.roomId;
    if (!id) { acknowledge?.({ ok: false }); return; }
    void inRoom(id, async () => {
      const room = liveRooms.get(id);
      if (!room?.members.has(socket.id) || !socket.connected) { acknowledge?.({ ok: false }); return; }
      const result = await operation(room, payload ?? {});
      acknowledge?.(result?.ok === false ? result : { ok: true, ...(result ?? {}) });
    }).catch((error) => { console.error(error.message); acknowledge?.({ ok: false }); });
  });
}

function formatTime(seconds) {
  const value = Math.floor(seconds);
  return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');
}

function validPlayback(payload) {
  return Number.isFinite(payload.currentTime) && payload.currentTime >= 0 && payload.currentTime <= 86400 &&
    typeof payload.isPlaying === 'boolean' && typeof payload.episodeUrl === 'string' &&
    payload.episodeUrl.startsWith('/') && payload.episodeUrl.length < 1500;
}

function validGiphyUrl(value) {
  if (typeof value !== 'string' || value.length > 1500) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'giphy.com' || url.hostname.endsWith('.giphy.com'));
  } catch {
    return false;
  }
}

async function savePlayback(room, payload) {
  const playback = { ...room.playback, episodeUrl: payload.episodeUrl, currentTime: payload.currentTime,
    isPlaying: payload.isPlaying, updatedAt: Date.now() };
  await db.query('UPDATE rooms SET playback = $2 WHERE id = $1', [room.id, playback]);
  room.playback = playback;
}

io.on('connection', (socket) => {
  socket.on('JOIN_ROOM', (payload) => {
    const roomId = payload?.roomId;
    if (typeof roomId !== 'string' || !roomCode.test(roomId) || socket.data.roomId) return;
    void inRoom(roomId, async () => {
      if (!socket.connected || socket.data.roomId) return;
      const { rows } = await db.query(
        'UPDATE rooms SET expires_at = NULL, last_active_at = now(), active_started_at = COALESCE(active_started_at, now()) WHERE id = $1 AND (expires_at IS NULL OR expires_at > now()) RETURNING playback, name', [roomId]);
      if (!rows.length) {
        socket.emit('ROOM_ERROR', 'Phòng không tồn tại hoặc đã đóng.');
        return;
      }
      const room = liveRooms.get(roomId) ?? { id: roomId, name: rows[0].name, playback: rows[0].playback, members: new Map(), leaderId: socket.id };
      liveRooms.set(roomId, room);
      const accountId = socket.data.account.id;
      const membershipKey = roomId + ':' + accountId;
      const reconnectTimer = disconnectLogTimers.get(membershipKey);
      const transientReconnect = Boolean(reconnectTimer);
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        disconnectLogTimers.delete(membershipKey);
      }
      const alreadyPresent = [...room.members.values()].includes(accountId);
      socket.data.roomId = roomId;
      room.members.set(socket.id, accountId);
      const joined = await db.query('INSERT INTO room_members (room_id,account_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
        [roomId, accountId]);
      if (!joined.rowCount) {
        await db.query('UPDATE room_members SET last_joined_at = now() WHERE room_id = $1 AND account_id = $2', [roomId, accountId]);
      }
      if (!alreadyPresent && !transientReconnect) await saveEvent(socket, room, 'activity', 'đã tham gia phòng');
      if (!socket.connected) return;
      await socket.join(roomId);
      socket.emit('ROOM_HISTORY', await history(roomId));
      socket.emit('CHAT_READ_RECEIPTS', await readReceipts(roomId));
      socket.emit('ROOM_STATE', snapshot(room, socket.id));
      broadcastPresence(room);
    }).catch((error) => { console.error(error.message); socket.emit('ROOM_ERROR', 'Không vào được phòng.'); });
  });

  onActiveRoom(socket, 'SELECT_EPISODE', async (room, { playUrl }) => {
    if (typeof playUrl !== 'string' || playUrl.length > 1500) return;
    const isPhimFoe = /^https:\/\/(?:www\.)?phimfoe\.com\/(?:api\/play|watch)\/[a-zA-Z0-9_-]+(?:\?[^#\s]*)?$/.test(playUrl);
    const config = isPhimFoe ? undefined : await getVieFlixConfig();
    const isVieFlix = config && matchVieFlixEpisode(playUrl, config);
    if (!isPhimFoe && !isVieFlix) return;
    const previousUrl = room.playback.playUrl;
    const nextUrl = new URL(playUrl);
    const previous = previousUrl ? new URL(previousUrl) : undefined;
    if (isVieFlix) {
      if (nextUrl.hostname !== config.domain && nextUrl.hostname !== 'www.' + config.domain) {
        nextUrl.hostname = config.domain;
        playUrl = nextUrl.href;
      }
    }
    const sameMovie = isVieFlix
      ? matchVieFlixEpisode(previousUrl, config)?.[1] === isVieFlix[1]
      : previous?.pathname === nextUrl.pathname;
    const content = sameMovie ? 'đã chuyển tập' : 'đã chuyển phim';
    const playback = { playUrl, currentTime: 0, isPlaying: false,
      selectionVersion: (Number.isSafeInteger(room.playback.selectionVersion) ? room.playback.selectionVersion : 0) + 1,
      updatedAt: Date.now() };
    await db.query('UPDATE rooms SET playback = $2 WHERE id = $1', [room.id, playback]);
    room.playback = playback;
    room.leaderId = socket.id;
    socket.emit('SYNC_COMMAND', snapshot(room, socket.id));
    socket.to(room.id).emit('SYNC_COMMAND', snapshot(room, null));
    await saveEvent(socket, room, 'activity', content, { episodeUrl: nextUrl.pathname + nextUrl.search, position: 0 });
  });
  onActiveRoom(socket, 'LEAVE_ROOM', async (room) => {
    const accountId = socket.data.account.id;
    const anotherConnection = [...room.members].some(([socketId, memberId]) => socketId !== socket.id && memberId === accountId);
    if (!anotherConnection) await saveEvent(socket, room, 'activity', 'đã rời phòng');
    socket.data.explicitlyLeavingRoom = true;
  });
  onActiveRoom(socket, 'PLAYER_EVENT', async (room, payload) => {
    if (!['PLAY', 'PAUSE', 'SEEK'].includes(payload.type) || !validPlayback(payload) ||
      payload.userAction !== true ||
      (room.playback.episodeUrl && room.playback.episodeUrl !== payload.episodeUrl)) return;
    await savePlayback(room, payload);
    room.leaderId = socket.id;
    socket.to(room.id).emit('SYNC_COMMAND', snapshot(room, null));
    const time = formatTime(payload.currentTime);
    const content = payload.type === 'SEEK' ? 'đã tua đến ' + time
      : payload.type === 'PAUSE' ? 'đã tạm dừng ở ' + time : 'đã phát ở ' + time;
    await saveEvent(socket, room, 'activity', content);
  });
  onActiveRoom(socket, 'HEARTBEAT', async (room, payload) => {
    if (room.leaderId !== socket.id || !validPlayback(payload) ||
      (room.playback.episodeUrl && room.playback.episodeUrl !== payload.episodeUrl)) return;
    room.playback = { ...room.playback, episodeUrl: payload.episodeUrl, currentTime: payload.currentTime,
      isPlaying: payload.isPlaying, updatedAt: Date.now() };
    socket.to(room.id).emit('SYNC_HEARTBEAT', snapshot(room, null));
  });
  onActiveRoom(socket, 'CHAT_MESSAGE', async (room, { content, clientMessageId }) => {
    if (typeof content !== 'string' || !content.trim()) return { ok: false };
    const validClientId = typeof clientMessageId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(clientMessageId) ? clientMessageId : undefined;
    const message = await saveEvent(socket, room, 'chat', content.trim().slice(0, 1000), { clientMessageId: validClientId });
    return { message };
  });
  onActiveRoom(socket, 'CHAT_TYPING', async (room, { isTyping }) => {
    if (typeof isTyping !== 'boolean') return;
    const { account } = socket.data;
    clearTimeout(typingTimers.get(socket.id));
    typingTimers.delete(socket.id);
    socket.to(room.id).emit('CHAT_TYPING', { accountId: account.id, nickname: account.nickname, isTyping });
    if (isTyping) {
      typingTimers.set(socket.id, setTimeout(() => {
        io.to(room.id).emit('CHAT_TYPING', { accountId: account.id, nickname: account.nickname, isTyping: false });
        typingTimers.delete(socket.id);
      }, 2500));
    }
  });
  onActiveRoom(socket, 'CHAT_READ', async (room, { messageId }) => {
    if (typeof messageId !== 'string' || !/^[0-9a-f-]{36}$/i.test(messageId)) return;
    const message = await db.query('SELECT id FROM room_events WHERE id = $1 AND room_id = $2 AND kind = \'chat\'', [messageId, room.id]);
    if (!message.rowCount) return;
    await db.query(`INSERT INTO room_read_receipts (room_id, account_id, last_read_event_id)
      VALUES ($1, $2, $3) ON CONFLICT (room_id, account_id) DO UPDATE
      SET last_read_event_id = EXCLUDED.last_read_event_id, updated_at = now()
      WHERE EXISTS (SELECT 1 FROM room_events AS next_event, room_events AS previous_event
        WHERE next_event.id = EXCLUDED.last_read_event_id AND previous_event.id = room_read_receipts.last_read_event_id
          AND (next_event.created_at, next_event.id) >= (previous_event.created_at, previous_event.id))`,
    [room.id, socket.data.account.id, messageId]);
    io.to(room.id).emit('CHAT_READ_RECEIPTS', await readReceipts(room.id));
  });
  onActiveRoom(socket, 'CHAT_REACTION', async (room, { messageId, emoji }) => {
    const allowedReactions = ['👍', '👌', '🤣', '😮', '😢', '🔥'];
    if (typeof messageId !== 'string' || !/^[0-9a-f-]{36}$/i.test(messageId) || !allowedReactions.includes(emoji)) return { ok: false };
    const message = await db.query('SELECT id FROM room_events WHERE id = $1 AND room_id = $2 AND kind = \'chat\'', [messageId, room.id]);
    if (!message.rowCount) return { ok: false };
    const existing = await db.query('SELECT emoji FROM room_event_reactions WHERE event_id = $1 AND account_id = $2', [messageId, socket.data.account.id]);
    if (existing.rows[0]?.emoji === emoji) {
      await db.query('DELETE FROM room_event_reactions WHERE event_id = $1 AND account_id = $2', [messageId, socket.data.account.id]);
    } else {
      await db.query(`INSERT INTO room_event_reactions (event_id, account_id, emoji) VALUES ($1, $2, $3)
        ON CONFLICT (event_id, account_id) DO UPDATE SET emoji = EXCLUDED.emoji, created_at = now()`,
      [messageId, socket.data.account.id, emoji]);
    }
    const { rows } = await db.query(`SELECT emoji, count(*)::int AS count, array_agg(account_id) AS "accountIds"
      FROM room_event_reactions WHERE event_id = $1 GROUP BY emoji`, [messageId]);
    io.to(room.id).emit('CHAT_REACTIONS', { messageId, reactions: rows });
    return { reactions: rows };
  });
  onActiveRoom(socket, 'CHAT_GIF', async (room, { id, title, url, previewUrl, width, height, clientMessageId }) => {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id) ||
      !validGiphyUrl(url) || !validGiphyUrl(previewUrl) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width > 10000 || height > 10000) return { ok: false };
    const attachment = { type: 'gif', id, title: typeof title === 'string' ? title.slice(0, 120) : '', url, previewUrl, width, height };
    const validClientId = typeof clientMessageId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(clientMessageId) ? clientMessageId : undefined;
    const message = await saveEvent(socket, room, 'chat', '', { attachment, clientMessageId: validClientId });
    return { message };
  });
  socket.on('disconnect', () => {
    const { roomId } = socket.data;
    clearTimeout(typingTimers.get(socket.id));
    typingTimers.delete(socket.id);
    if (!roomId) return;
    socket.to(roomId).emit('CHAT_TYPING', { accountId: socket.data.account.id, nickname: socket.data.account.nickname, isTyping: false });
    void inRoom(roomId, async () => {
      const room = liveRooms.get(roomId);
      if (!room) return;
      const accountId = socket.data.account.id;
      room.members.delete(socket.id);
      const anotherConnection = [...room.members.values()].includes(accountId);
      if (!socket.data.explicitlyLeavingRoom && !anotherConnection) {
        const membershipKey = roomId + ':' + accountId;
        const timer = setTimeout(() => {
          if (disconnectLogTimers.get(membershipKey) !== timer) return;
          disconnectLogTimers.delete(membershipKey);
          void inRoom(roomId, async () => {
            await saveEvent(socket, room, 'activity', 'đã rời phòng');
          }).catch((error) => console.error(error.message));
        }, disconnectGraceMs);
        disconnectLogTimers.set(membershipKey, timer);
      }
      if (!room.members.size) {
        liveRooms.delete(roomId);
        await db.query(`UPDATE rooms SET expires_at = now() + interval '10 minutes', playback = $2,
          active_seconds = active_seconds + CASE WHEN active_started_at IS NULL THEN 0
            ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - active_started_at)))::bigint) END,
          active_started_at = NULL, last_active_at = now() WHERE id = $1`,
          [roomId, { ...room.playback, isPlaying: false }]);
      } else if (room.leaderId === socket.id) {
        room.leaderId = room.members.keys().next().value;
        io.to(room.leaderId).emit('LEADER_ASSIGNED', { isLeader: true });
      }
      if (room.members.size) broadcastPresence(room);
    }).catch((error) => console.error(error.message));
  });
});

initialize().then(initializeAdmin).then(() => {
  setInterval(() => {
    for (const id of liveRooms.keys()) {
      void inRoom(id, async () => {
        const room = liveRooms.get(id);
        if (room) await db.query('UPDATE rooms SET last_active_at = now(), playback = $2 WHERE id = $1', [id, room.playback]);
      }).catch((error) => console.error(error.message));
    }
  }, 30000).unref();
  const port = process.env.PORT || 3001;
  server.listen(port, '0.0.0.0', () => console.log('Watch Party listening on port ' + port));
}).catch((error) => { console.error(error.message); process.exitCode = 1; });
