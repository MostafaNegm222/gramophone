import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'gramophone.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS tracks (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    artist      TEXT,
    mime        TEXT NOT NULL,
    size        INTEGER NOT NULL,
    duration    REAL,
    file_name   TEXT NOT NULL,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tracks_created ON tracks (created_at DESC);
`);

export { db, UPLOAD_DIR, DATA_DIR };

export function listTracks() {
  return db.prepare(
    `SELECT id, title, artist, mime, size, duration, created_at AS createdAt
     FROM tracks ORDER BY created_at ASC`
  ).all();
}

export function getTrack(id) {
  return db.prepare(
    `SELECT id, title, artist, mime, size, duration, file_name AS fileName, created_at AS createdAt
     FROM tracks WHERE id = ?`
  ).get(id);
}

export function insertTrack(t) {
  db.prepare(
    `INSERT INTO tracks (id, title, artist, mime, size, duration, file_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(t.id, t.title, t.artist, t.mime, t.size, t.duration, t.fileName, t.createdAt);
  return getTrack(t.id);
}

export function deleteTrack(id) {
  const t = getTrack(id);
  if (!t) return null;
  db.prepare('DELETE FROM tracks WHERE id = ?').run(id);
  return t;
}
