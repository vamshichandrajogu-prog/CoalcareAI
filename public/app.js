let user = null, data = null, selected = null;
let currentMap = null; // Store map instance to avoid re-initialization errors
let charts = []; // Store chart instances

const statuses = ['Submitted', 'Under Review', 'Assigned', 'In Progress', 'Resolved'];
async function api(url, method = 'GET', body) {
    const token = sessionStorage.token;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(url, { method, headers, body: JSON.stringify(body) });
    const result = await response.json();
    if (response.status === 401 && token && token === sessionStorage.token) clearSession();
    if (!response.ok) throw new Error(result.error);
    return result;
}
const esc = s => String(s || '').replace(/[&<>]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[x]));
const statusBadge = s => `<span class="badge status-${s.replaceAll(' ', '-')}">${s}</span>`; const priorityBadge = s => `<span class="badge priority-${s}">${s}</span>`;

function showToast(message) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => { toast.classList.add('show'); }, 10);
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function loginScreen() {
    document.querySelector('#root').innerHTML = `
    <main class="login">
      <section class="login-box">
        <div class="intro">
          <div class="tag">SIH 2026 • COAL MINE GOVERNANCE</div>
          <h1>CoalCare <span>AI</span></h1>
          <p>A transparent complaint-monitoring system that helps workers report risks, helps mine teams act faster, and helps departments monitor outcomes.</p>
          <p class="small" style="color:#d7e5da">AI supports decisions. Officials retain control over classification and priority.</p>
        </div>
        <div class="auth">
          <h2>Welcome back</h2>
          <p class="small">Copy a credential below, paste it into the login form, and sign in.</p>
          <form id="login">
            <div class="form-row"><label>Email</label><input name="email" type="email" required></div>
            <div class="form-row"><label>Password</label><input name="password" type="password" required></div>
            <button class="primary" type="submit">Sign in</button>
          </form>
          <div class="credential-list">
            <h3>Demo login credentials</h3>
            ${credential('Worker / Citizen', 'worker@coalcare.demo')}
            ${credential('Mine Official', 'official@coalcare.demo')}
            ${credential('Department Officer', 'officer@coalcare.demo')}
          </div>
          <p class="small" id="loginError"></p>
        </div>
      </section>
    </main>`;
    document.querySelector('#login').onsubmit = async e => {
        e.preventDefault();
        let f = new FormData(e.target);
        try {
            const res = await api('/api/login', 'POST', Object.fromEntries(f));
            user = res.user;
            sessionStorage.user = JSON.stringify(user);
            sessionStorage.token = res.token;
            showToast('Logged in successfully');
            await load();
        } catch (x) {
            document.querySelector('#loginError').textContent = x.message
        }
    }
}
function credential(role, email) { return `<div class="credential"><b>${role}</b><span>Email: <code>${email}</code> <button type="button" onclick="copyText('${email}')">Copy</button></span><span>Password: <code>demo123</code> <button type="button" onclick="copyText('demo123')">Copy</button></span></div>` }
async function copyText(value) { await navigator.clipboard.writeText(value); showToast('Copied to clipboard'); }
async function load() { data = await api('/api/data'); appShell(); dashboard() }
function appShell() {
    let nav = user.role === 'Worker / Citizen' ? ['Dashboard', 'Report issue', 'Track complaints', 'Notifications'] : user.role === 'Administrator' ? ['Dashboard', 'Complaints', 'Administration', 'Notifications'] : ['Dashboard', 'Complaints', 'Analytics', 'Map monitor', 'Notifications'];
    document.querySelector('#root').innerHTML = `
    <div class="app">
      <aside class="sidebar" id="sidebar">
        <div class="sidebar-header">
          <div class="brand">CoalCare <span>AI</span></div>
          <button class="mobile-menu-close" onclick="document.getElementById('sidebar').classList.remove('open')" aria-label="Close menu">✕</button>
        </div>
        <div class="small" style="padding:0 10px 10px;color:#a9c6b1">${esc(user.name)}<br>${esc(user.role)}</div>
        <nav class="nav">${nav.map((x, i) => `<button class="${i ? '' : 'active'}" onclick="navigate('${x}')">${x}</button>`).join('')}</nav>
        <button class="logout" onclick="logout()">↪ Sign out</button>
      </aside>
      <main class="main">
        <div class="top">
          <div class="top-title">
            <button class="mobile-menu-btn" onclick="document.getElementById('sidebar').classList.add('open')" aria-label="Open menu">☰</button>
            <div><h1 id="pageTitle">Dashboard</h1><p id="subtitle">Live complaint overview</p></div>
          </div>
          <button class="bell" onclick="navigate('Notifications')">🔔 ${data.notifications.filter(n => n.userId === user.id && !n.read).length}</button>
        </div>
        <div id="view"></div>
      </main>
    </div>`
}
function mine() { return user.role === 'Worker / Citizen' ? data.complaints.filter(c => c.reporterId === user.id) : data.complaints }

const locationCoords = {
    'Ramagundam': [18.7639, 79.4750],
    'Kothagudem': [17.5500, 80.6300],
    'Yellandu': [17.6000, 80.3300],
    'Srirampur': [18.8200, 79.4800],
    'Bellampalli': [19.0756, 79.4881],
    'Sathupalli': [17.2083, 80.8361],
    'Bhupalpalli': [18.4293, 79.8635],
    'Mandamarri': [18.9651, 79.4748],
    'Chintalapudi': [17.0690, 80.9830],
    'Somavaram': [17.0600, 80.9600],
    'Raghavapuram': [17.0500, 80.9700]
};

function renderMap(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    if (!window.L) { container.textContent = 'Map unavailable. Check your connection.'; return; }
    if (currentMap) { currentMap.remove(); currentMap = null; }
    currentMap = L.map(containerId).setView([18.2, 80.0], 7);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(currentMap);
    
    data.locations.forEach(loc => {
        const count = data.complaints.filter(c => c.location === loc && c.status !== 'Resolved').length;
        if(locationCoords[loc]) {
            const isAP = ['Chintalapudi', 'Somavaram', 'Raghavapuram'].includes(loc);
            const stateLabel = isAP ? 'Andhra Pradesh' : 'Telangana';
            const marker = L.circleMarker(locationCoords[loc], {
                color: isAP ? '#0078d7' : (count > 3 ? '#b9352d' : (count > 0 ? '#a96900' : '#177245')),
                fillColor: count > 3 ? '#b9352d' : (count > 0 ? '#a96900' : '#177245'),
                fillOpacity: 0.6,
                weight: isAP ? 3 : 2,
                radius: 12 + (count * 2)
            }).addTo(currentMap);
            marker.bindPopup(`<b>${loc} (${stateLabel})</b><br>${count} active complaints`);
        }
    });
}

function dashboard() {
    let c = mine(), n = s => c.filter(x => x.status === s).length;
    document.querySelector('#view').innerHTML = `
    <div class="cards">
      <div class="card"><div class="metric-label">Total complaints</div><div class="metric">${c.length}</div></div>
      <div class="card"><div class="metric-label">New / submitted</div><div class="metric">${n('Submitted')}</div></div>
      <div class="card"><div class="metric-label">Open high / critical</div><div class="metric">${c.filter(isUrgent).length}</div></div>
      <div class="card"><div class="metric-label">In progress</div><div class="metric">${n('In Progress')}</div></div>
      <div class="card"><div class="metric-label">Resolved</div><div class="metric">${n('Resolved')}</div></div>
    </div>
    <div class="content-grid">
      <section class="panel">
        <h3>Priority queue</h3>
        ${complaintTable(c, 6)}
      </section>
      <section class="panel">
        <h3>Complaints by category</h3>
        ${['Safety', 'Infrastructure', 'Worker Welfare', 'Environment'].map(k => {
        let q = c.filter(x => x.category === k).length;
        return `<div class="bar-row"><div class="bar-head"><span>${k}</span><b>${q}</b></div><div class="bar"><i style="width:${c.length ? q / c.length * 100 : 0}%"></i></div></div>`
    }).join('')}
        <h3 style="margin-top:28px">Mine area monitor</h3>
        <div class="map" id="dashboard-map"></div>
      </section>
    </div>`;
    setTimeout(() => renderMap('dashboard-map'), 50);
}
function isUrgent(c) {
    return c.status !== 'Resolved' && ['High', 'Critical'].includes(c.priority);
}
function complaintTable(list, limit = list.length) {
    const pWeight = { 'Critical': 4, 'High': 3, 'Medium': 2, 'Low': 1 };
    let sortedList = [...list].sort((a, b) => {
        let aResolved = a.status === 'Resolved' ? 1 : 0;
        let bResolved = b.status === 'Resolved' ? 1 : 0;
        if (aResolved !== bResolved) return aResolved - bResolved;
        let pDiff = (pWeight[b.priority] || 0) - (pWeight[a.priority] || 0);
        if (pDiff !== 0) return pDiff;
        return new Date(b.createdAt) - new Date(a.createdAt);
    }).slice(0, limit);
    return `<div class="table-wrap"><table><thead><tr><th>ID</th><th>Issue</th><th>Location</th><th>Priority</th><th>Status</th><th></th></tr></thead><tbody>${sortedList.map(c => `<tr class="row-prio-${c.priority}"><td>${c.id}</td><td>${esc(c.title)}</td><td>${c.location}</td><td>${priorityBadge(c.priority)}</td><td>${statusBadge(c.status)}</td><td><button class="row-action" onclick="details('${c.id}')">Open</button></td></tr>`).join('') || '<tr><td colspan="6">No complaints yet.</td></tr>'}</tbody></table></div>`;
}
function navigate(to) {
    document.getElementById('sidebar')?.classList.remove('open');
    document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.textContent === to));
    document.querySelector('#pageTitle').textContent = to;
    document.querySelector('#subtitle').textContent = to === 'Dashboard' ? 'Live complaint overview' : '';
    if (to === 'Dashboard') return dashboard();
    if (to === 'Report issue') return report();
    if (to === 'Track complaints' || to === 'Complaints') return complaints();
    if (to === 'Analytics') return analytics();
    if (to === 'Map monitor') return mapMonitor();
    if (to === 'Administration') return admin();
    if (to === 'Notifications') return notifications()
}
function report() {
    document.querySelector('#view').innerHTML = `
    <section class="panel" style="max-width:780px">
      <h3>Report a mine-area issue</h3>
      <p class="small">Describe the problem naturally. CoalCare AI suggests a category and priority; you can review them before submitting.</p>
      <form id="reportForm">
        <div class="form-row"><label>Issue title</label><input name="title" required maxlength="160" placeholder="e.g., Damaged safety barrier"></div>
        <div class="form-row"><label>Describe the issue</label><textarea name="description" required maxlength="5000" placeholder="Explain what happened, where, and whether workers are at risk."></textarea></div>
        <div class="form-row"><label>Mine location</label><select name="location">${data.locations.map(x => `<option>${x}</option>`).join('')}</select></div>
        <div class="form-row"><label>Photo / video evidence (up to 5 MB)</label><input name="evidence" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"></div>
        <button class="secondary" type="button" onclick="analyzeForm()">✨ Analyze with AI</button>
        <div id="aiResult" aria-live="polite"></div><p id="reportError" role="alert"></p>
        <button class="primary" type="submit">Submit complaint</button>
      </form>
    </section>`;
    const form = document.querySelector('#reportForm');
    form.onsubmit = submitComplaint;
    form.elements.description.oninput = () => { form.querySelector('#aiResult').textContent = ''; };
}
async function analyzeForm() {
    const form = document.querySelector('#reportForm');
    const description = form.elements.description.value.trim();
    const result = form.querySelector('#aiResult');
    if (!description) { result.textContent = 'Describe the issue first.'; return; }
    const button = form.querySelector('.secondary');
    button.disabled = true;
    result.textContent = 'Analyzing complaint…';
    try {
        const a = await api('/api/analyze', 'POST', { description });
        if (description === form.elements.description.value.trim())
            result.textContent = a.category + ' • ' + a.priority + ' priority — ' + a.explanation;
    } catch (error) {
        result.textContent = error.message;
    } finally {
        button.disabled = false;
    }
}

function readEvidence(file) {
    if (!file?.size) return null;
    if (file.size > 5 * 1024 * 1024) throw new Error('Choose a file up to 5 MB.');
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Cannot read file. Choose another file.'));
        reader.readAsDataURL(file);
    });
}

async function submitComplaint(e) {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('.primary');
    if (btn.disabled) return;
    const errorBox = form.querySelector('#reportError');
    errorBox.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Submitting…';
    try {
        const { title, description, location, evidence } = Object.fromEntries(new FormData(form));
        const attachment = await readEvidence(evidence);
        if (!form.isConnected) return;
        const c = await api('/api/complaints', 'POST', { title, description, location, evidence: attachment });
        if (user?.id !== c.reporterId) return;
        data.complaints.unshift(c);
        showToast('Complaint submitted: ' + c.id);
        if (!form.isConnected) return;

        document.querySelector('#view').innerHTML = `<section class="panel fade-in"><h3>Complaint submitted successfully</h3><div class="notice">Your complaint ID is <b>${c.id}</b>. The official team has been notified.</div><p><b>AI assessment:</b> ${c.category}, ${c.priority} priority</p><button class="primary" onclick="details('${c.id}')">View complaint</button></section>`
    } catch (error) {
        errorBox.textContent = error.message;
    } finally {
        btn.disabled = false;
        btn.textContent = 'Submit complaint';
    }
}
window.applyFilters = () => {
    let q = document.getElementById('searchFilter').value.trim().toLowerCase();
    let s = document.getElementById('statusFilter').value;
    let p = document.getElementById('priorityFilter').value;
    let cat = document.getElementById('categoryFilter').value;
    let filtered = mine().filter(x => {
        if (q && ![x.id, x.title, x.description, x.location].some(value => value.toLowerCase().includes(q))) return false;
        if (s && x.status !== s) return false;
        if (p && x.priority !== p) return false;
        if (cat && x.category !== cat) return false;
        return true;
    });
    document.getElementById('complaintTableContainer').innerHTML = complaintTable(filtered);
};
function complaints() { 
    document.querySelector('#view').innerHTML = `<section class="panel">
      <div class="filter-bar">
        <h3>${user.role === 'Worker / Citizen' ? 'My complaints' : 'All complaints'}</h3>
        <div class="filters">
            <input type="text" id="searchFilter" placeholder="Search ID, title, description or mine…" oninput="applyFilters()">
            <select id="statusFilter" onchange="applyFilters()"><option value="">All Statuses</option>${['Submitted','Under Review','Assigned','In Progress','Resolved'].map(x=>`<option>${x}</option>`).join('')}</select>
            <select id="priorityFilter" onchange="applyFilters()"><option value="">All Priorities</option>${['Critical','High','Medium','Low'].map(x=>`<option>${x}</option>`).join('')}</select>
            <select id="categoryFilter" onchange="applyFilters()"><option value="">All Categories</option>${data.categories.map(x=>`<option>${x}</option>`).join('')}</select>
        </div>
      </div>
      <div id="complaintTableContainer">${complaintTable(mine())}</div>
    </section>` 
}
function details(id) {
    selected = data.complaints.find(c => c.id === id);
    document.querySelector('#pageTitle').textContent = selected.id;
    document.querySelector('#subtitle').textContent = 'Complaint details and complete action history';
    let official = user.role !== 'Worker / Citizen';
    document.querySelector('#view').innerHTML = `
    <div class="detail-grid fade-in">
      <section class="panel">
        <h3>${esc(selected.title)}</h3>
        <p>${esc(selected.description)}</p>
        <p>${priorityBadge(selected.priority)} ${statusBadge(selected.status)} <span class="badge">${selected.category}</span></p>
        <p class="small"><b>Location:</b> ${selected.location} &nbsp; <b>Assigned:</b> ${selected.assignedTo}<br><b>Reported by:</b> ${esc(selected.reporterName)} • ${new Date(selected.createdAt).toLocaleString()}</p>
        ${!selected.evidence ? '<p class="small">No evidence file uploaded.</p>' :
            selected.evidence.startsWith('data:video/') ? '<video class="evidence" controls preload="metadata"></video>' :
            '<img class="evidence" alt="Uploaded evidence">'}
        <div class="ai-box"><b>AI assessment</b><br>${esc(selected.aiExplanation)}<br><span class="small">Officials may change the suggested category or priority.</span></div>
        ${official ? officialControls() : ''}
      </section>
      <section class="panel">
        <h3>Action history</h3>
        <div class="timeline">${selected.history.slice().reverse().map(h => `<div class="event"><b>${h.status}</b><br><span class="small">${esc(h.remark)}<br>${new Date(h.at).toLocaleString()}</span></div>`).join('')}</div>
        <h3>Remarks</h3>
        ${selected.remarks.map(r => `<div class="notice"><b>${esc(r.by)}</b><br>${esc(r.text)}<br><span class="small">${new Date(r.at).toLocaleString()}</span></div>`).join('') || '<p class="small">No progress remarks yet.</p>'}
      </section>
    </div>`;
    if (selected.evidence) document.querySelector('#view .evidence').src = selected.evidence;
}
function officialControls() {

    return `<hr style="border:0;border-top:1px solid var(--line);margin:20px 0">
    <h3>Official action</h3>
    <form id="updateForm">
      <div class="form-row"><label>Category (review AI)</label><select name="category">${data.categories.map(x => `<option ${x === selected.category ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="form-row"><label>Priority (review AI)</label><select name="priority">${['Critical', 'High', 'Medium', 'Low'].map(x => `<option ${x === selected.priority ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="form-row"><label>Assign to</label><select name="assignedTo">${['Unassigned', ...data.teams].map(x => `<option ${x === selected.assignedTo ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="form-row"><label>Update status</label><select name="status">${statuses.map(x => `<option ${x === selected.status ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="form-row"><label>Progress remark</label><textarea name="remark" placeholder="Explain the action taken..."></textarea></div>
      <button class="primary">Save update and notify worker</button>
    </form>`
}
async function saveUpdate(e) {
    e.preventDefault();
    let updateForm = document.querySelector('#updateForm');
    let btn = updateForm.querySelector('.primary');
    btn.disabled = true;
    btn.textContent = "Saving...";
    let b = Object.fromEntries(new FormData(updateForm));
    const id = selected.id;
    const label = 'Save update and notify worker';
    try {
        const updated = await api('/api/complaints/' + id, 'PATCH', b);
        if (!updateForm.isConnected) return;
        Object.assign(selected, updated);
        showToast('Update saved successfully');
        details(id);
    } catch (error) {
        showToast(error.message);
    } finally {
        btn.disabled = false;
        btn.textContent = label;
    }

}

function renderCharts() {
    charts.forEach(c => c.destroy());
    charts = [];
    
    let c = data.complaints;
    
    // Status Doughnut Chart
    if (!document.getElementById('statusChart')) return;
    if (!window.Chart) {
        document.getElementById('statusChart').parentElement.textContent = 'Charts unavailable. Check your connection.';
        return;
    }
    const statusCounts = statuses.map(s => c.filter(x => x.status === s).length);
    const ctxStatus = document.getElementById('statusChart').getContext('2d');
    charts.push(new Chart(ctxStatus, {
        type: 'doughnut',
        data: {
            labels: statuses,
            datasets: [{
                data: statusCounts,
                backgroundColor: ['#a96900', '#7554a3', '#42838c', '#185e88', '#177245'],
                borderWidth: 0
            }]
        },
        options: { cutout: '70%', responsive: true, maintainAspectRatio: false }
    }));

    // Category Bar Chart
    const catLabels = data.categories;
    const catData = catLabels.map(cat => c.filter(x => x.category === cat).length);
    const ctxCat = document.getElementById('categoryChart').getContext('2d');
    charts.push(new Chart(ctxCat, {
        type: 'bar',
        data: {
            labels: catLabels,
            datasets: [{
                label: 'Complaints',
                data: catData,
                backgroundColor: '#b8dd55',
                borderRadius: 4
            }]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
    }));
}

function formatDuration(ms) {
    if (isNaN(ms) || ms === undefined || ms === null) return "—";
    let h = ms / (1000 * 60 * 60);
    if (h < 24) return h.toFixed(1) + "h";
    return (h / 24).toFixed(1) + "d";
}
function analytics() {
    let c = data.complaints;
    let responseTimes = [], resolutionTimes = [];
    c.forEach(x => {
        let sub = x.history.find(h => h.status === 'Submitted');
        if (sub) {
            let subAt = new Date(sub.at).getTime();
            let next = x.history.find(h => h.status !== 'Submitted' && new Date(h.at).getTime() >= subAt);
            if (next) responseTimes.push(new Date(next.at).getTime() - subAt);
            let res = x.history.find(h => h.status === 'Resolved');
            if (res) resolutionTimes.push(new Date(res.at).getTime() - subAt);
        }
    });
    let avgResp = responseTimes.length ? responseTimes.reduce((a,b)=>a+b,0)/responseTimes.length : NaN;
    let avgRes = resolutionTimes.length ? resolutionTimes.reduce((a,b)=>a+b,0)/resolutionTimes.length : NaN;
    document.querySelector('#view').innerHTML = `
    <div class="cards fade-in">
      <div class="card"><div class="metric-label">Average response time</div><div class="metric">${formatDuration(avgResp)}</div></div>
      <div class="card"><div class="metric-label">Average resolution time</div><div class="metric">${formatDuration(avgRes)}</div></div>
      <div class="card"><div class="metric-label">Resolution rate</div><div class="metric">${c.length ? Math.round(c.filter(x => x.status === 'Resolved').length / c.length * 100) : 0}%</div></div>
    </div>
    <div class="content-grid fade-in">
      <section class="panel">
        <h3>Status Overview</h3>
        <div style="height:250px; position:relative;"><canvas id="statusChart"></canvas></div>
      </section>
      <section class="panel">
        <h3>Complaints by Category</h3>
        <div style="height:250px; position:relative;"><canvas id="categoryChart"></canvas></div>
      </section>
    </div>
    <section class="panel fade-in" style="margin-top:18px">
      <h3>Priority watchlist</h3>
      ${complaintTable(c.filter(isUrgent))}
    </section>
    <section class="panel fade-in" style="margin-top:18px">
      <h3>Department monitoring report</h3>
      <p class="small">Generated for SIH demo: ${c.length} complaints monitored across ${data.locations.length} mine areas. ${c.filter(x => x.status === 'Resolved').length} resolved; ${c.filter(x => ['High', 'Critical'].includes(x.priority) && x.status !== 'Resolved').length} high-priority cases remain open.</p>
      <button class="secondary" onclick="window.print()">Print / save report as PDF</button>
    </section>`;
    setTimeout(renderCharts, 50);
}
function mapMonitor() {
    document.querySelector('#view').innerHTML = `
    <section class="panel fade-in">
      <h3>Mine-area complaint monitor</h3>
      <p class="small">Interactive map showing active issues by mine area.</p>
      <div class="map" id="large-map" style="height:500px; border-radius: 12px; z-index: 1;"></div>
    </section>`;
    setTimeout(() => renderMap('large-map'), 50);
}
function admin() {
    document.querySelector('#view').innerHTML = `
    <div class="admin-grid fade-in">
      <section class="panel"><h3>Users</h3><p class="metric">${data.users.length}</p><p class="small">${data.users.map(u => `${esc(u.name)} — ${u.role}`).join('<br>')}</p></section>
      <section class="panel"><h3>Complaint categories</h3><p>${data.categories.map(x => `<span class="badge">${x}</span>`).join(' ')}</p></section>
      <section class="panel"><h3>Responsible teams</h3><p>${data.teams.map(x => `<span class="badge">${x}</span>`).join(' ')}</p></section>
    </div>
    <section class="panel fade-in" style="margin-top:18px">
      <h3>Managed mine locations</h3>
      ${data.locations.map(x => `<div class="notice">${x}</div>`).join('')}
    </section>`
}
function notifications() {
    let n = data.notifications.filter(x => x.userId === user.id);
    document.querySelector('#view').innerHTML = `
    <section class="panel fade-in">
      <h3>Notifications</h3>
      ${n.map(x => `<div class="notice">${esc(x.message)}<br><span class="small">${new Date(x.createdAt).toLocaleString()}</span></div>`).join('') || '<p class="small">No notifications yet.</p>'}
    </section>`;
    let unreadIds = n.filter(x => !x.read).map(x => x.id);
    if (unreadIds.length > 0) {
        api('/api/notifications/read', 'PATCH', { ids: unreadIds }).then(() => {
            n.forEach(x => x.read = true);
            const bell = document.querySelector('.bell');
            if (bell && data?.notifications.includes(n[0])) bell.textContent = '🔔 0';
        }).catch(error => showToast(error.message));

    }
}
function clearSession() {
    sessionStorage.removeItem('user');
    sessionStorage.removeItem('token');
    user = data = selected = null;
    loginScreen();
}
function logout() {
    api('/api/logout', 'POST').catch(() => showToast('Signed out locally.'));
    clearSession();
}

document.addEventListener('submit', e => { if (e.target.id === 'updateForm') { e.preventDefault(); saveUpdate(e) } });
user = sessionStorage.user ? JSON.parse(sessionStorage.user) : null;
if (user && sessionStorage.token) load().catch(error => { clearSession(); showToast(error.message); });
else clearSession();
