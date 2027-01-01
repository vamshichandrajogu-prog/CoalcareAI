const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { once } = require('node:events');
const { createServer } = require('../server');
const { analyzeComplaint } = require('../ai');

delete process.env.GEMINI_API_KEY;
const report = { title: 'Warning', description: 'Gas leak', location: 'Ramagundam' };

async function fixture(t, analyze = analyzeComplaint) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coalcare-'));
  fs.copyFileSync(path.join(__dirname, '../seed.json'), path.join(directory, 'seed.json'));
  const server = createServer({ directory, analyze });
  t.after(() => {
    server.close();
    server.closeAllConnections();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  async function call(route, token, body, status = 200, method = body ? 'POST' : 'GET') {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + route, {
      method, headers: token ? { Authorization: 'Bearer ' + token } : {}, body: JSON.stringify(body)
    });
    const result = await response.json();
    assert.equal(response.status, status, route + ': ' + result.error);
    return result;
  }
  const login = async role => (await call('login', null, { email: role + '@coalcare.demo', password: 'demo123' })).token;
  return { call, login };
}

test('report, review, notify and sign out with separate account views', async t => {
  const { call, login } = await fixture(t);
  const worker = await login('worker');
  const official = await login('official');
  const { token } = await call('register', null, { name: 'New Worker', email: 'new@example.org', password: 'test-password' }, 201);
  assert.deepEqual((await call('data', token)).complaints, []);
  const c = await call('complaints', token, report, 201);
  assert.equal(c.priority, 'Critical');
  assert.equal(c.reporterName, 'New Worker');
  assert.ok(!(await call('data', worker)).complaints.some(x => x.id === c.id));
  const update = { status: 'Under Review', remark: 'Received' };
  const updated = await call('complaints/' + c.id, official, update, 200, 'PATCH');
  assert.equal(updated.history.at(-1).status, update.status);
  assert.equal(updated.remarks[0].text, update.remark);
  const view = await call('data', token);
  assert.equal(view.notifications.length, 1);
  await call('notifications/read', token, { ids: [view.notifications[0].id] }, 200, 'PATCH');
  assert.equal((await call('data', token)).notifications[0].read, true);
  await call('logout', token, {});
  await call('data', token, undefined, 401);
});

test('parallel analysis preserves both submissions and distinct IDs', async t => {
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { started = resolve; });
  const { call, login } = await fixture(t, async text => {
    if (text === 'slow') { started(); await gate; }
    return analyzeComplaint(text);
  });
  const token = await login('worker');
  const first = call('complaints', token, { ...report, description: 'slow' }, 201);
  await waiting;
  const second = await call('complaints', token, report, 201);
  release();
  const ids = [(await first).id, second.id];
  assert.notEqual(...ids);
  const saved = await call('data', token);
  assert.equal(saved.complaints.filter(c => ids.includes(c.id)).length, 2);
});

test('preview is reused only for matching text and invalid reports are rejected', async t => {
  let calls = 0;
  const { call, login } = await fixture(t, text => { calls++; return analyzeComplaint(text); });
  const token = await login('worker');
  await call('complaints', token, { ...report, title: ' ' }, 400);
  await call('complaints', token, { ...report, location: 'Unknown' }, 400);
  await call('analyze', token, report);
  await call('complaints', token, report, 201);
  assert.equal(calls, 1);
  await call('analyze', token, { description: 'Road repairs' });
  const saved = await call('complaints', token, report, 201);
  assert.equal(calls, 3);
  assert.equal(saved.priority, 'Critical');
});

test('admin reset returns to usable demo accounts and ends old sessions', async t => {
  const { call, login } = await fixture(t);
  const token = await login('admin');
  const view = await call('data', token);
  assert.ok(view.users.length && view.users.every(u => !('password' in u)));
  await call('reset', token, {});
  await call('data', token, undefined, 401);
  assert.ok(await login('worker'));
});

test('dashboard sorts the entire queue before limiting rows', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const context = { document: { addEventListener() {}, querySelector: () => ({}) },
    sessionStorage: { removeItem() {} }, window: {} };
  vm.runInNewContext(app, context);
  const rows = Array.from({ length: 7 }, (_, i) => ({ id: 'CMP-' + i, priority: 'Low', status: 'Submitted' }));
  rows.push({ id: 'CMP-8', priority: 'Critical', status: 'Assigned' });
  rows.unshift({ id: 'CMP-9', priority: 'Critical', status: 'Resolved' });
  const html = context.complaintTable(rows, 6);
  assert.match(html, /CMP-8/);
  assert.doesNotMatch(html, /CMP-9/);
  assert.equal((html.match(/row-action/g) || []).length, 6);
});
