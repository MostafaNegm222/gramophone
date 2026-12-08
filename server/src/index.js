import express from 'express';
import multer from 'multer';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { listTracks, getTrack, insertTrack, deleteTrack, UPLOAD_DIR } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const MAX_BYTES = 25 * 1024 * 1024;

const AUDIO_EXT = new Set(['.mp3', '.wav', '.ogg', '.oga', '.m4a', '.aac', '.flac', '.opus', '.webm']);
const MIME_BY_EXT = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.opus': 'audio/ogg',
  '.webm': 'audio/webm',
};
function resolveMime(mimetype, filename) {
  if (mimetype && mimetype.startsWith('audio/')) return mimetype;
  const ext = path.extname(filename || '').toLowerCase();
  return MIME_BY_EXT[ext] || 'audio/mpeg';
}

const app = express();
app.use(cors());
app.use(express.json());

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.mp3';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const okMime = (file.mimetype || '').startsWith('audio/') || file.mimetype === 'application/octet-stream';
    if (okMime && AUDIO_EXT.has(ext)) return cb(null, true);
    cb(new Error('UNSUPPORTED_AUDIO'));
  },
});

function probeDuration(filePath) {
  try {
    const out = execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', filePath],
      { encoding: 'utf8', timeout: 10000 }
    ).trim();
    const d = Number.parseFloat(out);
    return Number.isFinite(d) && d > 0 ? d : null;
  } catch {
    return null;
  }
}

function cleanTitle(name, fallback) {
  const base = (name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').trim();
  const t = base.slice(0, 120) || fallback;
  return t;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, tracks: listTracks().length, storage: 'sqlite+disk' });
});

app.get('/api/tracks', (_req, res) => {
  res.json({ tracks: listTracks() });
});

app.post('/api/tracks', upload.single('audio'), (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'NO_FILE', message: 'Attach an audio file in the "audio" field.' });
    const id = crypto.randomUUID();
    const duration = probeDuration(req.file.path);
    const title = cleanTitle(req.body?.title || req.file.originalname, 'Untitled');
    const artist = (req.body?.artist || '').trim().slice(0, 80) || 'Unknown';
    const track = insertTrack({
      id,
      title,
      artist,
      mime: resolveMime(req.file.mimetype, req.file.originalname),
      size: req.file.size,
      duration,
      fileName: req.file.filename,
      createdAt: new Date().toISOString(),
    });
    res.status(201).json({ track });
  } catch (err) {
    next(err);
  }
});

app.get('/api/tracks/:id/stream', (req, res) => {
  const t = getTrack(req.params.id);
  if (!t) return res.status(404).json({ error: 'NOT_FOUND' });
  const filePath = path.join(UPLOAD_DIR, t.fileName);
  if (!fs.existsSync(filePath)) return res.status(410).json({ error: 'FILE_MISSING' });

  const stat = fs.statSync(filePath);
  const range = req.headers.range;
  const type = t.mime || 'audio/mpeg';

  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      let start = m[1] ? Number.parseInt(m[1], 10) : 0;
      let end = m[2] ? Number.parseInt(m[2], 10) : stat.size - 1;
      if (Number.isNaN(start) || start < 0) start = 0;
      if (Number.isNaN(end) || end >= stat.size) end = stat.size - 1;
      if (start > end) {
        res.status(416).set('Content-Range', `bytes */${stat.size}`).end();
        return;
      }
      res.status(206).set({
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(end - start + 1),
        'Content-Type': type,
        'Cache-Control': 'public, max-age=3600',
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.set({
    'Content-Length': String(stat.size),
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
});

app.delete('/api/tracks/:id', (req, res) => {
  const t = deleteTrack(req.params.id);
  if (!t) return res.status(404).json({ error: 'NOT_FOUND' });
  try { fs.unlinkSync(path.join(UPLOAD_DIR, t.fileName)); } catch {}
  res.json({ ok: true, id: t.id });
});

// Serve the built Angular app when it exists (single-process deploy / local prod run).
const distDir = path.resolve(__dirname, '../../dist/gramophone/browser');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { maxAge: '1h', index: 'index.html' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'TOO_LARGE', message: 'Max file size is 25 MB.' });
  }
  if (err?.message === 'UNSUPPORTED_AUDIO') {
    return res.status(415).json({ error: 'UNSUPPORTED_AUDIO', message: 'That file is not an audio format we accept.' });
  }
  console.error(err);
  res.status(500).json({ error: 'SERVER_ERROR', message: String(err?.message || err) });
});

app.listen(PORT, () => {
  console.log(`gramophone server on http://localhost:${PORT} (dist: ${fs.existsSync(distDir) ? 'serving' : 'not built'})`);
});
