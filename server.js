// Dog Walker — local agent dashboard
// Usage: node server.js
// Config: WORKSPACE env var (default: parent directory), PORT (default: 3000)

const express  = require('express')
const chokidar = require('chokidar')
const fs       = require('fs')
const path     = require('path')
const { spawn, execSync } = require('child_process')

const app  = express()
const PORT = process.env.PORT || 3000
const WORKSPACE = process.env.WORKSPACE
  ? path.resolve(process.env.WORKSPACE)
  : path.resolve(__dirname, '..')

app.use(express.static(path.join(__dirname, 'public')))
app.use(express.json())

// ── SSE clients ────────────────────────────────────────────────────────────────

const clients = new Set()

function send(data) {
  const msg = `data: ${JSON.stringify(data)}\n\n`
  for (const res of clients) res.write(msg)
}

function broadcast() { send({ type: 'refresh' }) }

// ── Activity tracking ──────────────────────────────────────────────────────────
// Tracks which project dirs have had recent file changes (= agent is WORKING)

const activity = new Map()  // dir basename -> timeout handle

function setActive(dir) {
  const wasActive = activity.has(dir)
  clearTimeout(activity.get(dir))

  const timer = setTimeout(() => {
    activity.delete(dir)
    send({ type: 'activity', dir, active: false })
  }, 5000)   // idle after 5s of no changes

  activity.set(dir, timer)
  if (!wasActive) send({ type: 'activity', dir, active: true })
}

// ── Notes parser ───────────────────────────────────────────────────────────────

function parseNotes(filePath) {
  let raw
  try { raw = fs.readFileSync(filePath, 'utf8') } catch { return null }

  const lines = raw.split('\n')
  const tasks = []
  let projectName = null
  let question    = null
  let contextLines = []
  let inContext    = false

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (!inContext) {
      if (/^#+\s+[Cc]ontext\s*$/.test(line)) { inContext = true; continue }

      const h = line.match(/^(#+)\s+(.+)/)
      if (h && !projectName) { projectName = h[2].trim(); continue }

      const t = line.match(/^\s*-\s*\[([xX ])\]\s*(.*)/)
      if (t) tasks.push({ done: t[1].toLowerCase() === 'x', text: t[2].trim(), lineNum: i + 1 })

    } else {
      if (/^#+\s/.test(line)) break   // next section ends context

      // Skip status: line (we no longer drive UI from it — file activity does)
      if (/^[Ss]tatus:\s*/.test(line)) continue

      const q = line.match(/^[Qq]uestion:\s*(.*)/)
      if (q) { question = q[1].trim(); continue }

      if (/^[Aa]nswer:\s*/.test(line)) continue

      if (line.trim() || contextLines.length > 0) contextLines.push(line)
    }
  }

  while (contextLines.length && !contextLines[contextLines.length - 1].trim()) {
    contextLines.pop()
  }

  let mtime = 0
  try { mtime = fs.statSync(filePath).mtimeMs } catch {}

  const dir = path.basename(path.dirname(filePath))
  return {
    name:    projectName || dir,
    dir,
    path:    filePath,
    tasks,
    done:    tasks.filter(t => t.done).length,
    total:   tasks.length,
    question,
    context: contextLines.join('\n').trim() || null,
    mtime,
    active:  activity.has(dir),
  }
}

function scan() {
  let entries
  try { entries = fs.readdirSync(WORKSPACE, { withFileTypes: true }) } catch { return [] }

  const projects = []
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const p = path.join(WORKSPACE, e.name, 'notes.md')
    if (!fs.existsSync(p)) continue
    const proj = parseNotes(p)
    if (proj) projects.push(proj)
  }

  return projects.sort((a, b) => b.mtime - a.mtime)
}

// ── Chokidar watching ──────────────────────────────────────────────────────────

const watchers = new Map()

function watchProject(projectDir) {
  if (watchers.has(projectDir)) return

  const dirName = path.basename(projectDir)
  let notesDebounce

  const watcher = chokidar.watch(projectDir, {
    ignoreInitial: true,
    ignored: /(^|[/\\])\../,  // ignore dotfiles
    depth: 3,
  })

  watcher.on('all', (_event, filePath) => {
    if (path.basename(filePath) === 'notes.md') {
      // notes.md changed → re-parse and send full refresh
      clearTimeout(notesDebounce)
      notesDebounce = setTimeout(broadcast, 200)
    } else {
      // other file changed → mark project as actively working
      setActive(dirName)
    }
  })

  watchers.set(projectDir, watcher)
}

// Watch workspace for new project directories / new notes.md files
chokidar.watch(WORKSPACE, { ignoreInitial: false, depth: 0 })
  .on('addDir', (dirPath) => {
    if (dirPath === WORKSPACE) return
    if (fs.existsSync(path.join(dirPath, 'notes.md'))) {
      watchProject(dirPath)
      broadcast()
    }
  })
  .on('add', (filePath) => {
    if (path.basename(filePath) === 'notes.md') {
      watchProject(path.dirname(filePath))
      broadcast()
    }
  })

// Watch all existing project directories on startup
try {
  for (const e of fs.readdirSync(WORKSPACE, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const dir = path.join(WORKSPACE, e.name)
    if (fs.existsSync(path.join(dir, 'notes.md'))) watchProject(dir)
  }
} catch {}

// ── Helpers ────────────────────────────────────────────────────────────────────

function guardPath(filePath, res) {
  if (!filePath) { res.status(400).json({ error: 'Missing filePath' }); return false }
  if (!path.resolve(filePath).startsWith(WORKSPACE)) {
    res.status(403).json({ error: 'Forbidden' }); return false
  }
  return true
}

// Insert a task before the # Context section (or at end of file)
function insertTask(lines, text) {
  let insertAt = lines.length
  for (let i = 0; i < lines.length; i++) {
    if (/^#+\s+[Cc]ontext\s*$/.test(lines[i])) {
      let j = i - 1
      while (j >= 0 && !lines[j].trim()) j--
      insertAt = j + 1
      break
    }
  }
  lines.splice(insertAt, 0, `- [ ] ${text.trim()}`)
}

// ── API ────────────────────────────────────────────────────────────────────────

app.get('/api/projects', (_req, res) => res.json(scan()))

// Add a task
app.post('/api/task', (req, res) => {
  const { filePath, text } = req.body
  if (!guardPath(filePath, res)) return
  if (!text?.trim()) return res.status(400).json({ error: 'Empty text' })

  try {
    const lines = fs.readFileSync(filePath, 'utf8').split('\n')
    insertTask(lines, text)
    fs.writeFileSync(filePath, lines.join('\n'), 'utf8')
    res.json({ ok: true })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// Remove a task
app.post('/api/remove-task', (req, res) => {
  const { filePath, lineNum } = req.body
  if (!guardPath(filePath, res)) return
  if (typeof lineNum !== 'number') return res.status(400).json({ error: 'Missing lineNum' })

  try {
    const lines = fs.readFileSync(filePath, 'utf8').split('\n')
    const idx = lineNum - 1
    if (idx < 0 || idx >= lines.length) return res.status(400).json({ error: 'Bad line number' })
    if (!/^\s*-\s*\[[ xX]\]/.test(lines[idx])) return res.status(400).json({ error: 'Not a task line' })
    lines.splice(idx, 1)
    fs.writeFileSync(filePath, lines.join('\n'), 'utf8')
    res.json({ ok: true })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// Toggle a task checkbox
app.post('/api/toggle', (req, res) => {
  const { filePath, lineNum } = req.body
  if (!guardPath(filePath, res)) return
  if (typeof lineNum !== 'number') return res.status(400).json({ error: 'Missing lineNum' })

  try {
    const lines = fs.readFileSync(filePath, 'utf8').split('\n')
    const idx = lineNum - 1
    if (idx < 0 || idx >= lines.length) return res.status(400).json({ error: 'Bad line number' })
    const line = lines[idx]
    if (!/^\s*-\s*\[[ xX]\]/.test(line)) return res.status(400).json({ error: 'Not a task line' })
    lines[idx] = /\[ \]/.test(line) ? line.replace('[ ]', '[x]') : line.replace(/\[[xX]\]/, '[ ]')
    fs.writeFileSync(filePath, lines.join('\n'), 'utf8')
    res.json({ ok: true })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// Send an answer to agent's question
app.post('/api/answer', (req, res) => {
  const { filePath, answer } = req.body
  if (!guardPath(filePath, res)) return
  if (answer == null) return res.status(400).json({ error: 'Missing answer' })

  try {
    let content = fs.readFileSync(filePath, 'utf8')
    if (/^answer:\s*/im.test(content)) {
      content = content.replace(/^answer:.*$/im, `answer: ${answer}`)
    } else if (/^question:\s*/im.test(content)) {
      content = content.replace(/^(question:.*)$/im, `$1\nanswer: ${answer}`)
    } else {
      content = content.trimEnd() + `\nanswer: ${answer}\n`
    }
    fs.writeFileSync(filePath, content, 'utf8')
    res.json({ ok: true })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ── Agent invocation ───────────────────────────────────────────────────────────

const runningAgents = new Map()   // dir -> ChildProcess

function stripAnsi(str) {
  return str
    .replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/\x1B\][^\x07]*\x07/g, '')
    .replace(/\x1B[^[\]]/g, '')
    .replace(/\r/g, '')
}

function buildAgentPrompt(project, instruction) {
  const parts = [`You are working on the "${project.dir}" project.\n`]

  if (project.context) {
    parts.push(`Project context:\n${project.context}\n`)
  }

  const pending = project.tasks.filter(t => !t.done)
  if (pending.length > 0) {
    parts.push(`Pending tasks:\n${pending.map(t => `- ${t.text}`).join('\n')}\n`)
  }

  parts.push(`Your instruction: ${instruction}`)
  parts.push(`\nWhen finished, update notes.md to reflect completed tasks (check off done items). If you need input or are blocked, add "question: <your question>" to the # Context section of notes.md.`)

  return parts.join('\n')
}

// Find the code-puppy CLI — we use uvx to run it
function findCodePuppy() {
  const isWindows = process.platform === 'win32'
  const candidates = ['uvx']  // uvx is the Python equivalent of npx
  
  // On Windows, check for uvx.exe in uv Scripts
  if (isWindows && process.env.LOCALAPPDATA) {
    candidatePath = path.join(process.env.LOCALAPPDATA, 'uv', 'bin', 'uvx.exe')
    candidates.push(candidatePath)
  }
  
  // Try each candidate
  for (const p of candidates) {
    try {
      if (p === 'uvx') {
        // Just check if uvx command exists via PATH
        const { execSync } = require('child_process')
        execSync('uvx --version', { encoding: 'utf8', stdio: 'pipe' })
        console.log(`  Found uvx on PATH`)
        return 'uvx code-puppy'
      } else {
        fs.accessSync(p, fs.constants.F_OK)
        console.log(`  Found uvx: ${p}`)
        return `${p} code-puppy`
      }
    } catch {}
  }
  
  console.log(`  uvx not found, falling back to direct 'code-puppy'`)
  return 'code-puppy'
}

const CODE_PUPPY_BIN = findCodePuppy()
console.log(`CODE_PUPPY_BIN set to: ${CODE_PUPPY_BIN}`)

// Invoke claude agent on a project
app.post('/api/invoke', (req, res) => {
  const { filePath, instruction } = req.body
  if (!guardPath(filePath, res)) return
  if (!instruction?.trim()) return res.status(400).json({ error: 'Empty instruction' })

  const projectDir = path.dirname(filePath)
  const dir        = path.basename(projectDir)

  if (runningAgents.has(dir)) {
    return res.status(409).json({ error: 'Agent already running for this project' })
  }

  const project    = parseNotes(filePath) || { dir, tasks: [], context: null }
  const fullPrompt = buildAgentPrompt(project, instruction)

  // Build clean env for agent command
  const agentEnv = { ...process.env, NO_COLOR: '1', TERM: 'dumb', FORCE_COLOR: '0' }

  const spawnOptions = {
    cwd: projectDir,
    env: agentEnv,
  }
  // Only use shell if we're relying on PATH lookup
  if (process.platform === 'win32' && CODE_PUPPY_BIN === 'code-puppy') {
    spawnOptions.shell = true
  }

  // Parse command - handle both "uvx code-puppy" and "code-puppy"
  const [command, ...pkgExtra] = CODE_PUPPY_BIN.split(' ')
  console.log('[invoke] Spawning:', command, pkgExtra, 'with prompt')
  
  // Set UTF-8 encoding
  agentEnv.PYTHONIOENCODING = 'utf-8'
  agentEnv.PYTHONUTF8 = '1'
  agentEnv.TERM = 'dumb'
  agentEnv.PROMPT_TOOLKIT_NO_CPR = '1'  // Disable prompt_toolkit CPR (cursor position requests)
  
  // Use -p flag to run in non-interactive mode (execute prompt and exit)
  // Add -m flag for model selection
  const spawnArgs = [...pkgExtra, '-p', fullPrompt]
  
  // Allow model override via config or env var
  const model = process.env.CODE_PUPPY_MODEL || 'synthetic-glm-4.7'
  spawnArgs.splice(2, 0, '-m', model)  // Insert after pkgExtra, before -p
  
  const proc = spawn(command, spawnArgs, spawnOptions)

  runningAgents.set(dir, proc)
  send({ type: 'agent-start', dir })

  let buffer = ''
  proc.stdout.on('data', (data) => {
    const text = data.toString()
    send({ type: 'agent-output', dir, text: stripAnsi(text) })
  })

  proc.stderr.on('data', (data) => {
    send({ type: 'agent-output', dir, text: stripAnsi(data.toString()) })
  })

  proc.on('close', (exitCode) => {
    runningAgents.delete(dir)
    send({ type: 'agent-done', dir, exitCode: exitCode ?? 0 })
  })

  proc.on('error', (err) => {
    runningAgents.delete(dir)
    send({ type: 'agent-output', dir, text: `\nFailed to start agent: ${err.message}\nMake sure code-puppy CLI is installed.\n` })
    send({ type: 'agent-done', dir, exitCode: 1 })
  })

  res.json({ ok: true })
})

// Stop a running agent
app.post('/api/stop', (req, res) => {
  const { dir } = req.body
  if (!dir) return res.status(400).json({ error: 'Missing dir' })
  const proc = runningAgents.get(dir)
  if (!proc) return res.status(404).json({ error: 'No agent running' })
  proc.kill('SIGTERM')
  res.json({ ok: true })
})

// SSE
app.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()
  res.write('data: {"type":"connected"}\n\n')
  clients.add(res)
  req.on('close', () => clients.delete(res))
})

app.listen(PORT, () => {
  console.log(`\n  Dog Walker   http://localhost:${PORT}`)
  console.log(`  Workspace    ${WORKSPACE}\n`)
})
