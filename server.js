require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const { analyzeComplaint } = require('./ai');
const ROOT = __dirname;
const DATA = path.join(ROOT, 'data.json');
const SEED = path.join(ROOT, 'seed.json');
const PUBLIC = path.join(ROOT, 'public');
if (!fs.existsSync(DATA) || !JSON.parse(fs.readFileSync(DATA, 'utf8')).complaints?.length) fs.copyFileSync(SEED, DATA);
let initialData = JSON.parse(fs.readFileSync(DATA, 'utf8'));
let migrated = false;
initialData.users.forEach(u => { if (!u.password.startsWith('$2b$')) { u.password = bcrypt.hashSync(u.password, 10); migrated = true; } });
if (migrated) fs.writeFileSync(DATA, JSON.stringify(initialData, null, 2));
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml' };
const read = () => JSON.parse(fs.readFileSync(DATA, 'utf8'));
const write = data => fs.writeFileSync(DATA, JSON.stringify(data, null, 2));
const send = (res, code, data) => { res.writeHead(code, {'Content-Type':'application/json'}); res.end(JSON.stringify(data)); };
function body(req) { return new Promise((resolve, reject) => { let b=''; req.on('data', c => b += c); req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { reject(); } }); }); }
function nextId(data) { return `CMP-${Math.max(104, ...data.complaints.map(c => +c.id.split('-')[1])) + 1}`; }
function notify(data, userId, message) { data.notifications.unshift({ id: Date.now(), userId, message, read:false, createdAt:new Date().toISOString() }); }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/login' && req.method === 'POST') { const b=await body(req); const u=read().users.find(x => x.email===b.email && bcrypt.compareSync(b.password, x.password)); return u ? send(res,200,{user:{id:u.id,name:u.name,role:u.role,email:u.email}}) : send(res,401,{error:'Invalid email or password'}); }
    if (url.pathname === '/api/register' && req.method === 'POST') { const b=await body(req); const d=read(); if(d.users.some(u=>u.email===b.email)) return send(res,400,{error:'Email already registered'}); const u={id:`u${Date.now()}`,name:b.name,email:b.email,password:bcrypt.hashSync(b.password, 10),role:'Worker / Citizen'}; d.users.push(u); write(d); return send(res,201,{user:{id:u.id,name:u.name,role:u.role,email:u.email}}); }
    if (url.pathname === '/api/analyze' && req.method === 'POST') return send(res,200,await analyzeComplaint((await body(req)).description));
    if (url.pathname === '/api/reset' && req.method === 'POST') { fs.copyFileSync(SEED,DATA); return send(res,200,{ok:true}); }
    if (url.pathname === '/api/data' && req.method === 'GET') { const d=read(); return send(res,200,d); }
    if (url.pathname === '/api/complaints' && req.method === 'POST') { const b=await body(req); if (b.evidence) { if (!/^data:(image|video)\/\w+;base64,/.test(b.evidence)) return send(res,400,{error:'Invalid evidence format'}); if ((b.evidence.length * 0.75) > 5242880) return send(res,400,{error:'Evidence exceeds 5MB limit'}); } const d=read(), ai=await analyzeComplaint(b.description); const c={ id:nextId(d), title:b.title, description:b.description, category:b.category||ai.category, priority:b.priority||ai.priority, aiExplanation:ai.explanation, location:b.location, evidence:b.evidence||null, status:'Submitted', assignedTo:'Unassigned', reporterId:b.reporterId, reporterName:b.reporterName, createdAt:new Date().toISOString(), remarks:[], history:[{status:'Submitted',remark:'Complaint submitted by worker.',at:new Date().toISOString()}]}; d.complaints.unshift(c); d.users.filter(u=>u.role!=='Worker / Citizen').forEach(u=>notify(d,u.id,`${c.id}: new ${c.priority.toLowerCase()} priority complaint at ${c.location}.`)); write(d); return send(res,201,c); }
    const match=url.pathname.match(/^\/api\/complaints\/(CMP-\d+)$/);
    if (match && req.method === 'PATCH') { const b=await body(req); if (b.requesterRole === 'Worker / Citizen') return send(res,403,{error:'Forbidden'}); const d=read(), c=d.complaints.find(x=>x.id===match[1]); if(!c)return send(res,404,{error:'Not found'}); const old=c.status; ['category','priority','assignedTo','status'].forEach(k=>{if(b[k])c[k]=b[k]}); if(b.remark){c.remarks.unshift({text:b.remark,by:b.by||'Official',at:new Date().toISOString()});} if(b.status&&b.status!==old)c.history.push({status:b.status,remark:b.remark||`Status updated to ${b.status}.`,at:new Date().toISOString()}); notify(d,c.reporterId,`${c.id} is now ${c.status}${b.remark ? `: ${b.remark}`:''}`); write(d); return send(res,200,c); }
    if (url.pathname === '/api/notifications/read' && req.method === 'PATCH') { const b=await body(req), d=read(); b.ids.forEach(id => { const n = d.notifications.find(x => x.id === id); if (n) n.read = true; }); write(d); return send(res,200,{ok:true}); }
    let file = url.pathname === '/' ? '/index.html' : url.pathname; file=path.normalize(path.join(PUBLIC,file)); if(!file.startsWith(PUBLIC)) return send(res,403,{error:'Forbidden'}); fs.readFile(file,(err,content)=>{ if(err){res.writeHead(404);return res.end('Not found');} res.writeHead(200,{'Content-Type':MIME[path.extname(file)]||'text/plain'});res.end(content); });
  } catch(e) { send(res,400,{error:'Request could not be processed'}); }
});
server.listen(3000, () => console.log('CoalCare AI running at http://localhost:3000'));
