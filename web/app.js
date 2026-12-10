const $ = (id) => document.getElementById(id);

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const payload = await res.json();
  if (!payload.ok) throw new Error(payload.error || 'خطای ناشناخته');
  return payload.data;
}

const statusClass = (status) => `status ${String(status).split(' ')[0]}`;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function loadHealth() {
  try {
    const data = await api('/api/health');
    $('health').textContent = `متصل • ${data.platform}`;
    $('health').classList.remove('bad');
  } catch {
    $('health').textContent = 'قطع ارتباط با سرور';
    $('health').classList.add('bad');
  }
}

async function loadProjects() {
  const projects = await api('/api/projects');
  const tbody = $('projects');
  if (!projects.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="muted">هنوز پروژه‌ای ثبت نشده است.</td></tr>';
    return;
  }
  tbody.innerHTML = projects
    .map(
      (p) => `<tr>
        <td><code>${esc(p.id)}</code></td>
        <td>${esc(p.name)}</td>
        <td>${esc(p.productType || '-')}</td>
        <td>${esc(p.status)}</td>
        <td>${p.spentUsd.toFixed(2)}$ / ${p.budgetUsd}$</td>
        <td>
          <button class="secondary" data-status="${esc(p.id)}">وضعیت</button>
          <button class="secondary" data-preview="${esc(p.id)}">پیش‌نمایش</button>
          <button data-run="${esc(p.id)}">اجرا</button>
        </td>
      </tr>`
    )
    .join('');
}

let detailId = null;

async function showStatus(id, { scroll = true } = {}) {
  const status = await api(`/api/projects/${id}/status`);
  detailId = id;
  const card = $('detail-card');
  card.hidden = false;
  const progress = status.progress;
  $('detail').innerHTML = `
    <div><strong>${esc(status.project.name)}</strong> <span class="muted">${esc(status.project.id)} • ${esc(status.project.status)}</span></div>
    <div class="muted">هزینه: ${status.spentUsd.toFixed(2)}$ از ${status.budgetUsd}$ • پوشه: <code dir="ltr">${esc(status.project.workspace)}</code></div>
    <div class="${progress.stale ? 'warn' : 'muted'}">${esc(progress.hint)}${progress.running ? ` — مرحله جاری: ${esc(progress.runningStageName)} (${progress.runningForMinutes} دقیقه، آخرین فعالیت ${progress.minutesSinceActivity} دقیقه پیش)` : ''}</div>
    <div class="stages">
      ${status.stages.stages
        .map((s) => `<div class="stage"><span>${esc(s.name)}</span><span class="${statusClass(s.status)}">${esc(s.status)}</span></div>`)
        .join('')}
    </div>`;
  if (scroll) card.scrollIntoView({ behavior: 'smooth' });
}

async function runProject(id, button) {
  button.disabled = true;
  button.textContent = 'در حال اجرا…';
  try {
    const job = await api(`/api/projects/${id}/run`, { method: 'POST', body: {} });
    let current = job;
    while (current.status === 'running') {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      current = await api(`/api/jobs/${job.id}`);
    }
    await showStatus(id);
    await loadProjects();
    await loadEvents();
    if (current.status === 'failed') alert('اجرا ناموفق: ' + current.error);
  } finally {
    button.disabled = false;
    button.textContent = 'اجرا';
  }
}

async function loadEngines() {
  const engines = await api('/api/engines');
  $('engines').innerHTML = engines
    .map(
      (e) => `<div class="engine"><span>${esc(e.id)}</span><span>${e.available ? `فعال (${esc(e.version || '?')})` : `غیرفعال: ${esc(e.reason || '-')}`}</span></div>`
    )
    .join('');
}

async function loadIntegrations() {
  const data = await api('/api/integrations');
  const rows = [
    ['SubQ API', data.subq.keyConfigured ? `کلید موجود • ${data.subq.lastCheck?.status || 'NOT TESTED'}` : 'BLOCKED • کلید تنظیم نشده'],
    ['SubQ Base URL', data.subq.baseUrl],
    ['SubQ Model', data.subq.defaultModel],
    ['VS Code', data.vscode ? `${data.vscode.server} • ${data.vscode.running ? 'در حال اجرا' : 'متوقف'}` : 'در دسترس نیست'],
    ['VS Code افزونه‌ها', data.vscode?.extensions?.join(', ') || 'هیچ'],
    ['VS Code SubQ', data.vscode?.subqConfigured ? 'پیکربندی شده (کلید در SecretStorage)' : 'پیکربندی نشده'],
    ['OpenCode Server', data.opencode.serverUrl]
  ];
  $('integrations').innerHTML = rows
    .map(([k, v]) => `<div class="engine"><span>${esc(k)}</span><span>${esc(v)}</span></div>`)
    .join('');
}

async function loadJobs() {
  const jobs = await api('/api/jobs');
  const el = $('jobs');
  if (!jobs.length) {
    el.textContent = 'عملیاتی در جریان نیست';
    return;
  }
  el.innerHTML = jobs
    .slice(0, 10)
    .map((j) => `<div class="engine"><span>${esc(j.kind)} • <code dir="ltr">${esc(j.projectId)}</code></span><span class="${j.status === 'running' ? 'status RUNNING' : j.status === 'failed' ? 'status FAIL' : 'status PASS'}">${esc(j.status)}</span></div>`)
    .join('');
}

async function loadEvents() {
  const events = await api('/api/events?limit=20');
  $('events').innerHTML = events
    .map((e) => `<li><time>${esc(e.ts.slice(11, 19))}</time><span>${esc(e.message)}</span></li>`)
    .join('');
}

$('request-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.target.querySelector('button');
  button.disabled = true;
  try {
    const data = await api('/api/projects', {
      method: 'POST',
      body: {
        request: $('request').value,
        name: $('name').value || undefined,
        budgetUsd: $('budget').value ? Number($('budget').value) : undefined
      }
    });
    $('request-result').hidden = false;
    $('request-result').textContent = data.message + '\nشناسه پروژه: ' + data.project.id;
    $('request').value = '';
    $('name').value = '';
    await loadProjects();
    await loadEvents();
  } catch (err) {
    $('request-result').hidden = false;
    $('request-result').textContent = 'خطا: ' + err.message;
  } finally {
    button.disabled = false;
  }
});

$('projects').addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.status) await showStatus(button.dataset.status);
  if (button.dataset.preview) {
    // Open synchronously (user gesture), then navigate after the API answer,
    // otherwise browsers block the popup.
    const win = window.open('', '_blank');
    const info = await api(`/api/projects/${button.dataset.preview}/preview`);
    const target = info.available ? info.url : info.overviewUrl;
    if (win) win.location = target;
    else window.location.href = target;
  }
  if (button.dataset.run) await runProject(button.dataset.run, button);
});

loadHealth();
loadProjects();
loadEngines();
loadIntegrations();
loadJobs();
loadEvents();
setInterval(loadHealth, 20000);
setInterval(loadJobs, 5000);
setInterval(() => {
  if (detailId && !$('detail-card').hidden) showStatus(detailId, { scroll: false });
}, 15000);
