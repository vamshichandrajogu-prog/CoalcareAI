const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const WORKER = 'Worker / Citizen';
const ADMIN = 'Administrator';
const STAFF = [ADMIN, 'Mine Official', 'Department Officer'];
const statuses = ['Submitted', 'Under Review', 'Assigned', 'In Progress', 'Resolved'];
const priorities = ['Critical', 'High', 'Medium', 'Low'];
const publicDir = path.join(__dirname, 'public');
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml' };

function send(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

class InputError extends Error {}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 7 * 1024 * 1024) throw new InputError('Request too large');
    chunks.push(chunk);
  }
  try {
    const value = size ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw new InputError('Expected a JSON object');
}

function field(value, name, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new InputError('Enter a valid ' + name + ' (up to ' + max + ' characters)');
  return value.trim();
}

function evidence(value) {
  if (value == null || value === '') return null;
  const match = typeof value === 'string' &&
    /^data:(?:image\/(?:jpeg|png|webp|gif)|video\/(?:mp4|webm));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[1].length % 4) throw new InputError('Choose a JPEG, PNG, WebP, GIF, MP4 or WebM file');
  if (Buffer.byteLength(match[1], 'base64') > 5 * 1024 * 1024) throw new InputError('Evidence exceeds 5 MB');
  return value;
}

function notify(data, userId, message) {
  data.notifications.unshift({ id: randomUUID(), userId, message, read: false, createdAt: new Date().toISOString() });
}

function serve(pathname, res) {
  const file = path.join(publicDir, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(publicDir + path.sep)) return send(res, 403, { error: 'Forbidden' });
  fs.readFile(file, (err, content) => {
    if (err) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'text/plain' });
    res.end(content);
  });
}

function createServer({ directory = __dirname, bcrypt = require('bcrypt'),
  analyze = require('./ai').analyzeComplaint } = {}) {
  const file = path.join(directory, 'data.json');
  const sessions = new Map();
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  function write(data) {
    fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
    fs.renameSync(file + '.tmp', file);
  }
  function initialize(reset = false) {
    const seed = reset || !fs.existsSync(file);
    const data = seed ? JSON.parse(fs.readFileSync(path.join(directory, 'seed.json'), 'utf8')) : read();
    let changed = seed;
    for (const user of data.users) {
      if (!user.password.startsWith('$2b$')) {
        user.password = bcrypt.hashSync(user.password, 10);
        changed = true;
      }
    }
    if (changed) write(data);
  }
  initialize();

  function signIn(res, user, code) {
    const now = Date.now();
    for (const [key, session] of sessions) if (session.expires <= now) sessions.delete(key);
    const token = randomUUID();
    sessions.set(token, { id: user.id, expires: now + 8 * 3600000 });
    const { id, name, role, email } = user;
    send(res, code, { token, user: { id, name, role, email } });
  }

  return http.createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (!pathname.startsWith('/api/')) return serve(pathname, res);
      const route = req.method + ' ' + pathname;
      const b = req.method === 'GET' ? {} : await readBody(req);
      if (route === 'POST /api/login' || route === 'POST /api/register') {
        const email = field(b.email, 'email', 254).toLowerCase();
        const data = read();
        const existing = data.users.find(u => u.email.toLowerCase() === email);
        if (route === 'POST /api/login') {
          if (!existing || typeof b.password !== 'string' || !await bcrypt.compare(b.password, existing.password))
            return send(res, 401, { error: 'Invalid email or password' });
          if (!read().users.some(u => u.id === existing.id && u.password === existing.password))
            return send(res, 401, { error: 'Please sign in again' });
          return signIn(res, existing, 200);
        }
        const name = field(b.name, 'name', 100);
        if (!/^\S+@\S+\.\S+$/.test(email)) throw new InputError('Enter a valid email');
        if (typeof b.password !== 'string' || b.password.length < 8 || Buffer.byteLength(b.password) > 72)
          throw new InputError('Password must be at least 8 characters and at most 72 bytes');
        const password = await bcrypt.hash(b.password, 10);
        const latest = read();
        if (latest.users.some(u => u.email.toLowerCase() === email)) throw new InputError('Email already registered');
        const user = { id: randomUUID(), name, email, password, role: WORKER };
        latest.users.push(user);
        write(latest);
        return signIn(res, user, 201);
      }

      const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
      const session = sessions.get(token);
      const active = () => session && sessions.has(token) && session.expires > Date.now();
      const expired = () => send(res, 401, { error: 'Please sign in again' });
      if (!active()) return expired();
      if (route === 'POST /api/logout') {
        sessions.delete(token);
        return send(res, 200, { ok: true });
      }
      const data = read();
      const user = data.users.find(u => u.id === session.id);
      if (!user) return expired();
      const staff = STAFF.includes(user.role);
      const forbidden = () => send(res, 403, { error: 'Forbidden' });
      if (route === 'GET /api/data') {
        const { categories, locations, teams, complaints, notifications, users } = data;
        return send(res, 200, { categories, locations, teams,
          complaints: staff ? complaints : complaints.filter(c => c.reporterId === user.id),
          notifications: notifications.filter(n => n.userId === user.id),
          users: user.role === ADMIN ? users.map(({ id, name, role }) => ({ id, name, role })) : []
        });
      }
      if (route === 'POST /api/reset') {
        if (user.role !== ADMIN) return forbidden();
        initialize(true);
        sessions.clear();
        return send(res, 200, { ok: true });
      }
      if (route === 'POST /api/analyze' || route === 'POST /api/complaints') {
        const description = field(b.description, 'description', 5000);
        if (route === 'POST /api/analyze') {
          const result = await analyze(description);
          if (!active()) return expired();
          session.preview = { description, result };
          return send(res, 200, result);
        }
        const title = field(b.title, 'title', 160);
        if (!data.locations.includes(b.location)) throw new InputError('Choose a mine location');
        const attachment = evidence(b.evidence);
        const ai = session.preview?.description === description ? session.preview.result : await analyze(description);
        if (!active()) return expired();
        // Keep the read-modify-write synchronous after the last network wait.
        const latest = read();
        const number = latest.complaints.reduce((max, c) => Math.max(max, Number(c.id.slice(4))), 104) + 1;
        const createdAt = new Date().toISOString();
        const complaint = {
          id: 'CMP-' + number, title, description, location: b.location, evidence: attachment,
          category: ai.category, priority: ai.priority, aiExplanation: ai.explanation,
          reporterId: user.id, reporterName: user.name, createdAt, status: 'Submitted',
          assignedTo: 'Unassigned', remarks: [],
          history: [{ status: 'Submitted', remark: 'Complaint submitted.', at: createdAt }]
        };
        latest.complaints.unshift(complaint);
        for (const u of latest.users) {
          if (STAFF.includes(u.role)) notify(latest, u.id, complaint.id + ': new ' + ai.priority.toLowerCase() + ' priority complaint at ' + b.location + '.');
        }
        write(latest);
        delete session.preview;
        return send(res, 201, complaint);
      }
      const match = pathname.match(/^\/api\/complaints\/(CMP-\d+)$/);
      if (match && req.method === 'PATCH') {
        if (!staff) return forbidden();
        const c = data.complaints.find(x => x.id === match[1]);
        if (!c) return send(res, 404, { error: 'Complaint not found' });
        const old = c.status;
        const choices = { category: data.categories, priority: priorities, assignedTo: ['Unassigned', ...data.teams], status: statuses };
        for (const [key, options] of Object.entries(choices)) {
          if (b[key] === undefined) continue;
          if (!options.includes(b[key])) throw new InputError('Invalid ' + key);
          c[key] = b[key];
        }
        const at = new Date().toISOString();
        const remark = b.remark ? field(b.remark, 'remark', 2000) : '';
        if (remark) c.remarks.unshift({ text: remark, by: user.name, at });
        if (old !== c.status) c.history.push({ status: c.status, remark: remark || 'Status updated to ' + c.status + '.', at });
        notify(data, c.reporterId, c.id + ' is now ' + c.status + (remark ? ': ' + remark : ''));
        write(data);
        return send(res, 200, c);
      }
      if (route === 'PATCH /api/notifications/read') {
        if (!Array.isArray(b.ids)) throw new InputError('Expected notification IDs');
        const ids = new Set(b.ids);
        for (const n of data.notifications) if (n.userId === user.id && ids.has(n.id)) n.read = true;
        write(data);
        return send(res, 200, { ok: true });
      }
      send(res, 404, { error: 'Not found' });
    } catch (error) {
      if (error instanceof InputError) return send(res, 400, { error: error.message });
      console.error('Request failed', error.code || error.name);
      send(res, 500, { error: 'Request failed. Please try again.' });
    }
  });
}

module.exports = { createServer };
if (require.main === module) {
  require('dotenv').config();
  createServer().listen(3000, '127.0.0.1', () => console.log('CoalCare AI running at http://127.0.0.1:3000'));
}
