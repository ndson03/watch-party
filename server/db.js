const { Pool } = require('pg');

const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
db.on('error', (error) => console.error('PostgreSQL connection error', error.message));

async function initialize() {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before starting the server');
  await db.query(`
    CREATE TABLE IF NOT EXISTS accounts (
      id uuid PRIMARY KEY, username text UNIQUE NOT NULL, nickname text NOT NULL, password text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY, account_id uuid NOT NULL REFERENCES accounts(id), expires_at timestamptz NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rooms (
      id text PRIMARY KEY, owner_id uuid NOT NULL REFERENCES accounts(id),
      created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz,
      playback jsonb NOT NULL DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS room_members (
      room_id text REFERENCES rooms(id), account_id uuid REFERENCES accounts(id),
      joined_at timestamptz NOT NULL DEFAULT now(), last_joined_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (room_id, account_id)
    );
    CREATE TABLE IF NOT EXISTS room_events (
      id uuid PRIMARY KEY, room_id text NOT NULL REFERENCES rooms(id),
      account_id uuid NOT NULL REFERENCES accounts(id), nickname text NOT NULL,
      kind text NOT NULL, content text NOT NULL, episode_url text, position double precision,
      attachment jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE room_events ADD COLUMN IF NOT EXISTS attachment jsonb;
    CREATE INDEX IF NOT EXISTS room_events_history ON room_events(room_id, created_at, id);
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS last_active_at timestamptz;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS name text;
    UPDATE rooms SET expires_at = COALESCE(last_active_at, created_at) + interval '10 minutes',
      playback = playback || '{"isPlaying":false}'::jsonb WHERE expires_at IS NULL;
  `);
}

async function history(roomId) {
  const { rows } = await db.query(`SELECT id, room_id AS "roomId", account_id AS "accountId",
    nickname, kind, content, episode_url AS "episodeUrl", position, attachment, created_at AS "createdAt"
    FROM room_events WHERE room_id = $1 ORDER BY created_at, id`, [roomId]);
  return rows;
}

module.exports = { db, initialize, history };
