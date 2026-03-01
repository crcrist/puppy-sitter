// ── State ──────────────────────────────────────────────────────────────────────

const collapsed   = new Set()
const hidden      = new Set(JSON.parse(localStorage.getItem('dw-hidden') || '[]'))
const agentState  = new Map()   // dir -> { running, output: string[], exitCode? }

function saveHidden() {
  localStorage.setItem('dw-hidden', JSON.stringify([...hidden]))
}

// ── Elements ───────────────────────────────────────────────────────────────────

const grid          = document.getElementById('grid')
const statAgents    = document.getElementById('stat-agents')
const statPending   = document.getElementById('stat-pending')
const statQuestions = document.getElementById('stat-questions')
const liveDot       = document.getElementById('live-dot')
const liveLabel     = document.getElementById('live-label')

const TASK_CAP = 9

// ── Utilities ──────────────────────────────────────────────────────────────────

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function timeAgo(ms) {
  const s = Math.floor((Date.now() - ms) / 1000)
  if (s < 5)     return 'just now'
  if (s < 60)    return `${s}s ago`
  if (s < 3600)  return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

// Returns the display status string for the badge
function badgeLabel(p) {
  if (p.active)  return 'WORKING'
  if (!p.total)  return null
  const pending = p.total - p.done
  if (pending === 0) return 'DONE'
  return 'READY'
}

// Returns the data-status value that drives color theming
function effectiveStatus(p) {
  if (p.active) return 'working'
  if (!p.total || p.done === p.total) return 'ready'
  return 'ready'
}

const checkSVG = `<svg class="check-icon" viewBox="0 0 8 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="1,4 3.5,7 7,1.5"/></svg>`

const chevronSVG = `<svg class="chevron" viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="1,1 5,5 9,1"/></svg>`

const upArrowSVG = `<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="12" x2="7" y2="2"/><polyline points="3,6 7,2 11,6"/></svg>`
const hideSVG    = `<svg viewBox="0 0 14 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><line x1="2" y1="1" x2="12" y2="1"/></svg>`

const runSVG  = `<svg viewBox="0 0 12 12" fill="currentColor"><polygon points="2,1 11,6 2,11"/></svg>`
const stopSVG = `<svg viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>`

// ── Render ─────────────────────────────────────────────────────────────────────

function renderCard(p) {
  const card = document.createElement('article')
  card.className = 'card'
  card.dataset.dir    = p.dir
  card.dataset.path   = p.path
  card.dataset.mtime  = p.mtime
  card.dataset.status = effectiveStatus(p)

  const isCollapsed = collapsed.has(p.dir)
  const pct     = p.total > 0 ? Math.round((p.done / p.total) * 100) : 0
  const pending  = p.total - p.done
  const label    = badgeLabel(p)
  const badge    = label ? `<span class="status-badge">${label}</span>` : ''

  card.innerHTML = `
    <div class="card-header">
      <div class="card-title">
        <span class="status-dot"></span>
        <span class="card-name">${esc(p.dir)}</span>
      </div>
      <div class="card-right">
        ${badge}
        <span class="card-age">${timeAgo(p.mtime)}</span>
        <button class="collapse-btn" title="${isCollapsed ? 'Expand' : 'Collapse'}">
          ${chevronSVG}
        </button>
        <button class="hide-btn" title="Hide project">
          ${hideSVG}
        </button>
      </div>
    </div>

    <div class="card-body${isCollapsed ? ' hidden' : ''}">
      <div class="progress-section">
        <div class="progress-bar">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>
        <div class="progress-label">${p.done}/${p.total} tasks &middot; ${pending} remaining</div>
      </div>

      <div class="divider"></div>

      <ul class="task-list">
        ${renderTasks(p)}
        <li class="task-add-row">
          <span class="task-add-plus">+</span>
          <input class="task-add-input" placeholder="Add a task…" type="text" autocomplete="off">
        </li>
      </ul>

      ${p.context ? `
        <div class="context-section">
          <div class="section-label">Context</div>
          <div class="context-text">${esc(p.context)}</div>
        </div>
      ` : ''}

      ${p.question ? renderChat(p) : ''}
      ${renderAgentSection(p)}
    </div>
  `

  attachCardListeners(card, p)
  return card
}

function renderTasks(p) {
  const shown    = p.tasks.slice(0, TASK_CAP)
  const overflow = p.tasks.length - shown.length

  const items = shown.map(t => `
    <li class="task-item${t.done ? ' done' : ''}" data-line-num="${t.lineNum}">
      <span class="task-check">${t.done ? checkSVG : ''}</span>
      <span class="task-text">${esc(t.text)}</span>
      <button class="task-remove" title="Remove">×</button>
    </li>
  `).join('')

  const more = overflow > 0 ? `<li class="task-overflow">+${overflow} more</li>` : ''
  return items + more
}

function renderChat(p) {
  return `
    <div class="chat-section">
      <div class="chat-row agent">
        <div class="chat-avatar">A</div>
        <div class="chat-bubble">
          <span class="chat-from">Agent</span>
          <span class="chat-text">${esc(p.question)}</span>
        </div>
      </div>
      <div class="chat-input-row">
        <input class="chat-input" placeholder="Reply to agent…" type="text" autocomplete="off">
        <button class="chat-send">${upArrowSVG}</button>
      </div>
    </div>
  `
}

function renderAgentSection(p) {
  const state   = agentState.get(p.dir)
  const running = state?.running === true
  const done    = state && !running
  const output  = state?.output?.join('') || ''
  const displayOutput = output.length > 12000 ? '…\n' + output.slice(-12000) : output

  return `
    <div class="agent-section">
      ${running || done ? `
        <div class="agent-status-bar ${running ? 'running' : 'done'}">
          ${running
            ? `<span class="agent-spinner"></span><span>Agent running…</span>`
            : `<span class="agent-done-tick">✓</span><span>Done${state.exitCode ? ` (exit ${state.exitCode})` : ''}</span>`}
          <span class="agent-bar-flex"></span>
          ${running ? `<button class="agent-stop-btn">${stopSVG} Stop</button>` : ''}
          ${output ? `<button class="agent-toggle-btn">Output</button>` : ''}
        </div>
        ${output ? `<pre class="agent-output">${esc(displayOutput)}</pre>` : ''}
      ` : ''}
      <div class="agent-invoke-row">
        <input class="agent-input" placeholder="Tell agent what to do…"
               type="text" autocomplete="off" ${running ? 'disabled' : ''}>
        <button class="agent-run-btn" ${running ? 'disabled' : ''}>${runSVG} Run</button>
      </div>
    </div>
  `
}

// ── Event wiring ───────────────────────────────────────────────────────────────

function attachCardListeners(card, p) {
  // Hide button
  card.querySelector('.hide-btn').addEventListener('click', (e) => {
    e.stopPropagation()
    hideProject(p.dir)
  })

  // Collapse toggle — chevron button or header click
  const collapseBtn = card.querySelector('.collapse-btn')
  const header      = card.querySelector('.card-header')

  collapseBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    toggleCollapse(p.dir, card)
  })
  header.addEventListener('click', (e) => {
    if (!e.target.closest('button')) toggleCollapse(p.dir, card)
  })

  // Task checkboxes
  card.querySelectorAll('.task-item').forEach(el => {
    el.querySelector('.task-check').addEventListener('click', (e) => {
      e.stopPropagation()
      toggleTask(p.path, Number(el.dataset.lineNum))
    })
    el.querySelector('.task-text').addEventListener('click', (e) => {
      e.stopPropagation()
      toggleTask(p.path, Number(el.dataset.lineNum))
    })
  })

  // Task remove buttons
  card.querySelectorAll('.task-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const li = btn.closest('.task-item')
      removeTask(p.path, Number(li.dataset.lineNum))
    })
  })

  // Add task input
  const addInput = card.querySelector('.task-add-input')
  addInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const text = addInput.value.trim()
      if (text) { addTask(p.path, text); addInput.value = '' }
    }
  })
  addInput.addEventListener('click', (e) => e.stopPropagation())

  // Chat reply
  const chatSend  = card.querySelector('.chat-send')
  const chatInput = card.querySelector('.chat-input')
  if (chatSend && chatInput) {
    chatSend.addEventListener('click', () => sendAnswer(p.path, chatInput, card))
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); chatSend.click() }
    })
    chatInput.addEventListener('click', (e) => e.stopPropagation())
  }

  // Agent section
  const agentSection = card.querySelector('.agent-section')
  if (agentSection) attachAgentListeners(agentSection, p.path, p.dir)
}

// ── Card actions ───────────────────────────────────────────────────────────────

function hideProject(dir) {
  hidden.add(dir)
  saveHidden()
  loadProjects()
}

function unhideProject(dir) {
  hidden.delete(dir)
  saveHidden()
  loadProjects()
}

function renderHiddenTray(hiddenProjects) {
  const tray = document.getElementById('hidden-tray')
  if (!hiddenProjects.length) {
    tray.innerHTML = ''
    tray.classList.remove('visible')
    return
  }

  tray.classList.add('visible')
  tray.innerHTML = `
    <span class="tray-label">Hidden</span>
    <div class="tray-chips">
      ${hiddenProjects.map(p => `
        <button class="tray-chip" data-dir="${esc(p.dir)}">
          <span class="tray-dot" data-status="${effectiveStatus(p)}"></span>
          ${esc(p.dir)}
          <span class="tray-x">×</span>
        </button>
      `).join('')}
    </div>
    <button class="tray-show-all">Show all</button>
  `

  tray.querySelectorAll('.tray-chip').forEach(chip => {
    chip.addEventListener('click', () => unhideProject(chip.dataset.dir))
  })

  tray.querySelector('.tray-show-all').addEventListener('click', () => {
    hidden.clear()
    saveHidden()
    loadProjects()
  })
}

function toggleCollapse(dir, card) {
  const body    = card.querySelector('.card-body')
  const chevron = card.querySelector('.chevron')
  const btn     = card.querySelector('.collapse-btn')

  if (collapsed.has(dir)) {
    collapsed.delete(dir)
    body.classList.remove('hidden')
    chevron.classList.remove('up')
    btn.title = 'Collapse'
  } else {
    collapsed.add(dir)
    body.classList.add('hidden')
    chevron.classList.add('up')
    btn.title = 'Expand'
  }
}

async function toggleTask(filePath, lineNum) {
  try {
    const res = await fetch('/api/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath, lineNum }),
    })
    if (res.ok) loadProjects()
    else console.error('toggle failed', res.status, await res.text())
  } catch (err) { console.error('toggle error', err) }
}

async function addTask(filePath, text) {
  try {
    const res = await fetch('/api/task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath, text }),
    })
    if (res.ok) loadProjects()
    else console.error('add task failed', res.status, await res.text())
  } catch (err) { console.error('add task error', err) }
}

async function removeTask(filePath, lineNum) {
  try {
    const res = await fetch('/api/remove-task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath, lineNum }),
    })
    if (res.ok) loadProjects()
    else console.error('remove task failed', res.status, await res.text())
  } catch (err) { console.error('remove task error', err) }
}

async function sendAnswer(filePath, input, card) {
  const answer = input.value.trim()
  if (!answer) { input.focus(); return }

  const sendBtn = card.querySelector('.chat-send')
  sendBtn.disabled = true

  try {
    const res = await fetch('/api/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath, answer }),
    })
    if (res.ok) {
      const chat = card.querySelector('.chat-section')
      chat.innerHTML = `
        <div class="chat-row user">
          <div class="chat-bubble">
            <span class="chat-from">You</span>
            <span class="chat-text">${esc(answer)}</span>
          </div>
          <div class="chat-avatar">U</div>
        </div>
        <div class="answer-sent">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="1.5,6 4.5,9 10.5,3"/>
          </svg>
          Answer sent — agent will continue
        </div>
      `
    } else {
      sendBtn.disabled = false
    }
  } catch {
    sendBtn.disabled = false
  }
}

// ── Agent functions ────────────────────────────────────────────────────────────

function attachAgentListeners(section, filePath, dir) {
  const runBtn    = section.querySelector('.agent-run-btn')
  const stopBtn   = section.querySelector('.agent-stop-btn')
  const input     = section.querySelector('.agent-input')
  const toggleBtn = section.querySelector('.agent-toggle-btn')

  const run = () => invokeAgent(filePath, dir, input)
  if (runBtn)  runBtn.addEventListener('click', (e) => { e.stopPropagation(); run() })
  if (input)   {
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') run() })
    input.addEventListener('click',   (e) => e.stopPropagation())
  }
  if (stopBtn)   stopBtn.addEventListener('click',   (e) => { e.stopPropagation(); stopAgent(dir) })
  if (toggleBtn) toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    const out = section.querySelector('.agent-output')
    if (!out) return
    out.classList.toggle('collapsed')
    toggleBtn.textContent = out.classList.contains('collapsed') ? 'Show' : 'Hide'
  })
}

async function invokeAgent(filePath, dir, input) {
  const instruction = input?.value?.trim()
  if (!instruction) { input?.focus(); return }

  try {
    const res = await fetch('/api/invoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath, instruction }),
    })
    if (res.ok) {
      if (input) input.value = ''
    } else {
      const err = await res.json().catch(() => ({}))
      console.error('invoke failed:', err.error || res.status)
      if (err.error === 'Agent already running for this project') {
        alert(`An agent is already running on ${dir}`)
      }
    }
  } catch (err) { console.error('invoke error', err) }
}

async function stopAgent(dir) {
  await fetch('/api/stop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dir }),
  }).catch(() => {})
}

function refreshAgentSection(dir) {
  const card = document.querySelector(`.card[data-dir="${CSS.escape(dir)}"]`)
  if (!card) return
  const old = card.querySelector('.agent-section')
  if (!old) return

  const tmp = document.createElement('div')
  tmp.innerHTML = renderAgentSection({ dir, path: card.dataset.path })
  const newSection = tmp.firstElementChild

  old.replaceWith(newSection)
  attachAgentListeners(newSection, card.dataset.path, dir)

  const out = newSection.querySelector('.agent-output')
  if (out) out.scrollTop = out.scrollHeight
}

function appendAgentOutput(dir, text) {
  const card = document.querySelector(`.card[data-dir="${CSS.escape(dir)}"]`)
  const out  = card?.querySelector('.agent-output')
  if (out) {
    out.textContent += text
    out.scrollTop = out.scrollHeight
  }
}

function setCardStatus(dir, status, label) {
  const card = document.querySelector(`.card[data-dir="${CSS.escape(dir)}"]`)
  if (!card) return
  card.dataset.status = status
  const badge = card.querySelector('.status-badge')
  if (badge) badge.textContent = label
}

// ── Agent SSE handlers ─────────────────────────────────────────────────────────

function handleAgentStart(dir) {
  agentState.set(dir, { running: true, output: [] })
  refreshAgentSection(dir)
  setCardStatus(dir, 'working', 'WORKING')
}

function handleAgentOutput(dir, text) {
  const state = agentState.get(dir)
  if (state) state.output.push(text)

  // Append directly to the pre element without re-rendering
  const card = document.querySelector(`.card[data-dir="${CSS.escape(dir)}"]`)
  let out = card?.querySelector('.agent-output')

  if (!out && card) {
    // Output element doesn't exist yet — do a section refresh to create it
    refreshAgentSection(dir)
    out = card.querySelector('.agent-output')
  }

  if (out) {
    out.textContent += text
    out.scrollTop = out.scrollHeight
  }
}

function handleAgentDone(dir, exitCode) {
  const state = agentState.get(dir)
  if (state) { state.running = false; state.exitCode = exitCode }
  refreshAgentSection(dir)
  setCardStatus(dir, 'ready', 'READY')
}

// ── Activity SSE handler ───────────────────────────────────────────────────────
// Updates just the affected card's status without a full reload

function handleActivity(dir, active) {
  const card = document.querySelector(`.card[data-dir="${CSS.escape(dir)}"]`)
  if (!card) return

  if (active) {
    card.dataset.status = 'working'
    const badge = card.querySelector('.status-badge')
    if (badge) badge.textContent = 'WORKING'
  } else {
    // Restore to ready (file activity ended, no agent touching it)
    card.dataset.status = 'ready'
    const badge = card.querySelector('.status-badge')
    if (badge) badge.textContent = 'READY'
  }
}

// ── Stats ──────────────────────────────────────────────────────────────────────

function updateStats(projects) {
  const totalPending   = projects.reduce((s, p) => s + (p.total - p.done), 0)
  const totalQuestions = projects.filter(p => p.question).length

  statAgents.textContent    = projects.length
  statPending.textContent   = totalPending
  statQuestions.textContent = totalQuestions

  document.title = totalQuestions > 0 ? `(${totalQuestions}) Dog Walker` : 'Dog Walker'
}

// ── Load & render ──────────────────────────────────────────────────────────────

async function loadProjects() {
  let projects
  try {
    const res = await fetch('/api/projects')
    projects = await res.json()
  } catch { return }

  grid.innerHTML = ''

  const visible      = projects.filter(p => !hidden.has(p.dir))
  const hiddenProjects = projects.filter(p =>  hidden.has(p.dir))

  renderHiddenTray(hiddenProjects)

  if (visible.length === 0) {
    const msg = projects.length > 0
      ? `<div class="empty-state"><div class="empty-icon">🐕</div><div class="empty-title">All projects hidden</div><div class="empty-sub">Click a project in the tray below to bring it back.</div></div>`
      : `<div class="empty-state"><div class="empty-icon">🐕</div><div class="empty-title">No projects found</div><div class="empty-sub">Add a <code>notes.md</code> file to any project folder inside your workspace and it will appear here automatically.</div></div>`
    grid.innerHTML = msg
    updateStats([])
    return
  }

  for (const p of visible) grid.appendChild(renderCard(p))
  updateStats(visible)
}

// ── SSE ────────────────────────────────────────────────────────────────────────

function connectSSE() {
  const es = new EventSource('/events')

  es.onopen = () => {
    liveDot.className = 'live-dot connected'
    liveLabel.textContent = 'live'
  }

  es.onmessage = (e) => {
    try {
      const data = JSON.parse(e.data)
      if (data.type === 'refresh')       loadProjects()
      if (data.type === 'activity')      handleActivity(data.dir, data.active)
      if (data.type === 'agent-start')   handleAgentStart(data.dir)
      if (data.type === 'agent-output')  handleAgentOutput(data.dir, data.text)
      if (data.type === 'agent-done')    handleAgentDone(data.dir, data.exitCode)
    } catch {}
  }

  es.onerror = () => {
    liveDot.className = 'live-dot error'
    liveLabel.textContent = 'reconnecting…'
    es.close()
    setTimeout(connectSSE, 3000)
  }
}

// ── Init ───────────────────────────────────────────────────────────────────────

loadProjects()
connectSSE()

// Refresh timestamps every minute
setInterval(() => {
  document.querySelectorAll('.card-age').forEach(el => {
    const card = el.closest('.card')
    if (card?.dataset.mtime) el.textContent = timeAgo(Number(card.dataset.mtime))
  })
}, 60_000)
