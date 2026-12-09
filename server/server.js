const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const crypto = require('crypto');

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// In-memory room state for lowest latency (< 50ms)
const rooms = new Map();
const roomCleanupTimers = new Map();
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000; // 10 minutes (safe across episode page reloads)

function getOrCreateRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      roomId,
      leaderId: null,
      episodeUrl: null,
      episodeTitle: '',
      currentTime: 0,
      isPlaying: false,
      updatedAt: Date.now(),
      members: new Map() // socketId -> { socketId, nickname }
    });
  }
  return rooms.get(roomId);
}

function serializeRoom(room, socketId) {
  return {
    roomId: room.roomId,
    leaderId: room.leaderId,
    isLeader: room.leaderId === socketId,
    episodeUrl: room.episodeUrl,
    episodeTitle: room.episodeTitle,
    currentTime: room.currentTime,
    isPlaying: room.isPlaying,
    updatedAt: room.updatedAt,
    members: Array.from(room.members.values())
  };
}

function broadcastMembers(room) {
  io.to(room.roomId).emit('ROOM_MEMBERS', {
    roomId: room.roomId,
    members: Array.from(room.members.values())
  });
}

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    rooms: rooms.size,
    uptime: Math.floor(process.uptime())
  });
});

io.on('connection', (socket) => {
  console.log(`[connect] ${socket.id}`);

  socket.on('JOIN_ROOM', ({ roomId, nickname } = {}) => {
    if (!roomId) return;

    const cleanRoomId = String(roomId).trim();
    const cleanNick = String(nickname || '').trim() || `Guest-${socket.id.slice(0, 4)}`;

    if (roomCleanupTimers.has(cleanRoomId)) {
      clearTimeout(roomCleanupTimers.get(cleanRoomId));
      roomCleanupTimers.delete(cleanRoomId);
    }

    socket.join(cleanRoomId);
    socket.data = { roomId: cleanRoomId, nickname: cleanNick };

    const room = getOrCreateRoom(cleanRoomId);
    if (!room.leaderId) {
      room.leaderId = socket.id;
    }
    room.members.set(socket.id, { socketId: socket.id, nickname: cleanNick });

    console.log(`[join] ${socket.id} (${cleanNick}) -> room="${cleanRoomId}" leader=${room.leaderId === socket.id}`);

    socket.emit('ROOM_STATE', serializeRoom(room, socket.id));
    broadcastMembers(room);
  });

  // Any member in the room can send PLAY, PAUSE, SEEK, CHANGE_EPISODE
  socket.on('PLAYER_EVENT', (payload = {}) => {
    const { roomId } = socket.data || {};
    if (!roomId) return;

    const room = getOrCreateRoom(roomId);
    room.leaderId = socket.id;

    if (typeof payload.currentTime === 'number') {
      room.currentTime = payload.currentTime;
    }
    if (typeof payload.isPlaying === 'boolean') {
      room.isPlaying = payload.isPlaying;
    }
    if (payload.episodeUrl) {
      room.episodeUrl = payload.episodeUrl;
    }
    if (payload.episodeTitle) {
      room.episodeTitle = payload.episodeTitle;
    }
    room.updatedAt = Date.now();

    console.log(
      `[event] room="${roomId}" by=${socket.data.nickname} type=${payload.type} time=${room.currentTime.toFixed(1)}s playing=${room.isPlaying} ep="${room.episodeUrl || ''}"`
    );

    socket.to(roomId).emit('SYNC_COMMAND', {
      type: payload.type,
      ...serializeRoom(room, socket.id),
      isLeader: false
    });
  });

  // Only current leader sends 3s heartbeat so devices don't fight each other
  socket.on('HEARTBEAT', ({ currentTime, isPlaying, episodeUrl, episodeTitle } = {}) => {
    const { roomId } = socket.data || {};
    if (!roomId) return;

    const room = getOrCreateRoom(roomId);
    if (room.leaderId !== socket.id) return;

    if (typeof currentTime === 'number') {
      room.currentTime = currentTime;
    }
    if (typeof isPlaying === 'boolean') {
      room.isPlaying = isPlaying;
    }
    if (episodeUrl) {
      room.episodeUrl = episodeUrl;
    }
    if (episodeTitle) {
      room.episodeTitle = episodeTitle;
    }
    room.updatedAt = Date.now();

    socket.to(roomId).emit('SYNC_HEARTBEAT', {
      ...serializeRoom(room, socket.id),
      isLeader: false
    });
  });

  // Realtime chat message
  socket.on('CHAT_MESSAGE', ({ content } = {}) => {
    const { roomId, nickname } = socket.data || {};
    if (!roomId) return;

    const cleanContent = String(content || '').trim().slice(0, 1000);
    if (!cleanContent) return;

    const message = {
      id: crypto.randomUUID(),
      roomId,
      senderId: socket.id,
      nickname: nickname || 'Ẩn danh',
      content: cleanContent,
      createdAt: new Date().toISOString()
    };

    io.to(roomId).emit('CHAT_MESSAGE', message);
  });

  socket.on('disconnect', (reason) => {
    const { roomId } = socket.data || {};
    console.log(`[disconnect] ${socket.id} room="${roomId || '-'}" reason=${reason}`);

    if (!roomId) return;

    const room = rooms.get(roomId);
    if (!room) return;

    room.members.delete(socket.id);
    const remainingIds = Array.from(room.members.keys());

    if (room.leaderId === socket.id) {
      room.leaderId = remainingIds[0] || null;
      if (room.leaderId) {
        io.to(room.leaderId).emit('LEADER_ASSIGNED', { isLeader: true });
      }
    }

    broadcastMembers(room);

    if (remainingIds.length === 0 && !roomCleanupTimers.has(roomId)) {
      const timer = setTimeout(() => {
        rooms.delete(roomId);
        roomCleanupTimers.delete(roomId);
        console.log(`[cleanup] deleted empty room="${roomId}"`);
      }, EMPTY_ROOM_TTL_MS);
      roomCleanupTimers.set(roomId, timer);
    }
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`WatchParty Sync Server running on http://0.0.0.0:${PORT}`);
});
