// SignBridge Counter — ASL-to-text kiosk for public service desks.
// Zero dependencies. API key stays server-side (env SIGN_SPEAK_API_KEY).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const PORT = process.env.PORT || 4173;
const API_KEY = process.env.SIGN_SPEAK_API_KEY || '';
const MODEL = process.env.SIGN_SPEAK_MODEL || 'iris.5.view';
const requestLog = new Map();
let dailyCount = 0;
let dailyReset = Date.now() + 86400000;
function rateLimited(req) {
  const now = Date.now();
  if (now > dailyReset) { dailyCount = 0; dailyReset = now + 86400000; }
  if (dailyCount >= 30) return true;
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const recent = (requestLog.get(ip) || []).filter(t => now - t < 3600000);
  if (recent.length >= 5) return true;
  recent.push(now); requestLog.set(ip, recent); dailyCount++;
  return false;
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4', '.webm': 'video/webm' };

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

export function normalizePrediction(data) {
  const regions = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const text = node.prediction ?? node.text ?? node.transcript ?? node.caption;
    if (typeof text === 'string' && text.trim()) {
      const conf = typeof node.confidence === 'number'
        ? (node.confidence <= 0 ? Math.exp(node.confidence) : node.confidence) : null;
      regions.push({
        text: text.trim(),
        start: node.timestamp_start_sec ?? node.start ?? null,
        end: node.timestamp_end_sec ?? node.end ?? null,
        confidence: conf,
      });
      return;
    }
    Object.values(node).forEach(walk);
  };
  walk(data?.prediction ?? data);
  return regions;
}

async function recognize(req, res) {
  if (rateLimited(req)) return json(res, 429, { error: 'Demo limit reached. Please try again later.' });
  if (!API_KEY) return json(res, 503, { error: 'SIGN_SPEAK_API_KEY is not configured on the server.' });
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 34_000_000) return json(res, 413, { error: 'Video too large (max about 25 MB).' }); }
  let payload;
  try { payload = JSON.parse(body); } catch { return json(res, 400, { error: 'Invalid JSON.' }); }
  if (!payload.videoBase64) return json(res, 400, { error: 'videoBase64 is empty.' });
  const started = Date.now();
  const headers = { 'X-API-Key': API_KEY, 'Content-Type': 'application/json' };
  const upstream = await fetch('https://api.sign-speak.com/v1/sign/translations', {
    method: 'POST',
    headers: { ... headers, 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({
      model: MODEL,
      input: { data: payload.videoBase64, mime_type: payload.mimeType || 'video/mp4' },
      language: 'en',
      sign_language: 'ase',
      response_format: 'json',
    }),
  });
  const text = await upstream.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 500) }; }
  if (!upstream.ok) return json(res, upstream.status, { error: 'Sign-Speak API rejected the request.', detail: data });
  for (let i = 0; i < 60 && ['queued', 'in_progress', 'processing', 'running'].includes(data.status); i++) {
    await new Promise(resolve => setTimeout(resolve, 5000));
    const poll = await fetch(`https://api.sign-speak.com/v1/sign/translations/${data.id}`, { headers });
    data = await poll.json();
    if (!poll.ok) return json(res, poll.status, { error: 'Failed to fetch the Sign-Speak result.', detail: data });
  }
  if (data.status !== 'completed') return json(res, 502, { error: `Translation not completed (status ${data.status || 'unknown'}).`, detail: data });
  const regions = (data.segments || []).map(segment => ({
    text: segment.text,
    start: segment.start,
    end: segment.end,
    confidence: data.confidence ?? null,
  }));
  json(res, 200, { model: MODEL, elapsedMs: Date.now() - started, regions, transcript: data.text || regions.map(r => r.text).join(' '), usage: data.usage || null });
}

createServer(async (req, res) => {
  try {
    if (req.url === '/api/health') return json(res, 200, { ok: true, keyConfigured: Boolean(API_KEY), model: MODEL });
    if (req.url === '/api/recognize' && req.method === 'POST') return await recognize(req, res);
    const path = req.url === '/' ? 'index.html' : req.url.slice(1).split('?')[0];
    const file = join(root, path);
    if (!file.startsWith(root)){ res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(PORT, () => console.log(`SignBridge Counter: http://localhost:${PORT} (key ${API_KEY ? 'configured' : 'NOT configured'})`));
