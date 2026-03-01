# Dog Walker 🐕

**A lightweight web UI for managing multiple coding projects and AI agents simultaneously.**

![Dog Walker Demo](docs/demo.gif)

## What It Does

Dog Walker lets you work on multiple coding projects at once with a clean, simple web interface:

- 🎯 **Manage multiple projects** - See all your projects in one place, with task lists and status
- 🤖 **AI-powered agents** - Invoke code-puppy agents on any project with a single click
- ✅ **Task tracking** - Add, remove, and toggle tasks directly in the web UI
- ⚡ **Live status** - Watch agents work in real-time with streaming output
- 💬 **Interactive chat** - Respond to agent questions from within the UI
- 🔍 **Context-aware** - Each project's notes.md provides context for agent tasks
- 🎨 **Clean interface** - Modern, responsive design that stays out of your way

## Why "Dog Walker"?

Just as a dog walker manages multiple dogs at once, Dog Walker lets you manage multiple coding projects and AI agents simultaneously. Projects are your "dogs" - you walk them, feed them context, and watch them work! 🐶

## ⚠️ Security & Usage Requirements

### THIS IS DESIGNED FOR LOCALHOST ONLY

**Do not expose this publicly** (e.g., to the internet via GitHub Pages, Vercel, etc.).

### Security Model:

- ✅ **No authentication** - Designed for trusted local environments
- ✅ **Path validation** - All file access is validated to be within your workspace
- ✅ **XSS protection** - All user input is properly escaped
- ✅ **No hardcoded secrets** - API keys via environment variables only
- 🚫 **Not for multi-user** - No user isolation or permissions
- 🚫 **Not for public internet** - Does not have authentication

### What It Does:
- Reads/writes files **only within your configured workspace directory**
- Executes code-puppy commands in project directories
- Streams agent output to your browser

### What It Doesn't Do:
- Does NOT authenticate users
- Does NOT restrict projects by user
- Does NOT have any access control
- Does NOT encrypt data at rest

### Recommended Use:
- Personal use on localhost
- Quick project management and AI assistance across multiple projects
- Development tool for developers with a local workspace

**Before pushing to GitHub:**
1. Ensure no API keys are committed (check `.gitignore` has `.env`)
2. Test that your workspace paths work correctly
3. Review your API key handling

## Installation

### Prerequisites

1. **Node.js** - Version 18 or higher

2. **code-puppy** - Install via uv:
   ```bash
   pip install uv
   uvx code-puppy --help  # Verify it works
   ```

3. **API Key** - For GLM models (or OpenAI/Anthropic):
   - ZAI_API_KEY for GLM models
   - OPENAI_API_KEY for OpenAI
   - ANTHROPIC_API_KEY for Claude

### Install Dependencies

```bash
npm install
```

## Configuration

### 1. Set Your Workspace

By default, Dog Walker looks at the parent directory of where you run it. Configure it via environment variable:

```powershell
# PowerShell
$env:WORKSPACE = "C:\Users\YourName\projects"

# Or in your PowerShell profile for persistence
echo '$env:WORKSPACE = "C:\Users\YourName\projects"' >> $PROFILE
```

### 2. Configure API Key

```powershell
# For GLM models (free tier available)
$env:ZAI_API_KEY = "your-api-key-here"

# Or in a .env file (not committed to Git)
echo "ZAI_API_KEY=your-key" > .env
```

### 3. (Optional) Set Model

```powershell
# Default is synthetic-glm-4.7, but you can specify:
# $env:CODE_PUPPY_MODEL = "gtk-5"          # Best reasoning
$env:CODE_PUPPY_MODEL = "synthetic-glm-4.7"  # Faster, good for boilerplate
```

### 4. (Optional) Set Port

```powershell
$env:PORT = "3000"
```

## Usage

### Starting the Server

```bash
npm start
```

You should see:
```
Dog Walker   http://localhost:3000
Workspace    C:\path\to\your\projects
```

### Setup Your Projects

Each project needs a `notes.md` file in its root:

```markdown
# My Project

- [ ] Task 1: Set up project structure
- [ ] Task 2: Write main logic
- [ ] Task 3: Add tests

## Context
Add context here about your project...
```

Now visit http://localhost:3000 and you'll see your projects listed!

### Using the UI

**Managing Tasks:**
- Click a task checkbox to toggle completion
- Type in the "Add a task" input and press Enter to add new tasks
- Click × next to a task to remove it

**Collapsing/Hiding:**
- Click the chevron button to collapse a project card
- Click the hide button (X) to hide a project from view
- Reveal hidden projects via the tray at the bottom

**Invoking Agents:**
1. Type instructions in the agent input: "write a hello world function"
2. Click Run (or press Enter)
3. Watch streaming output in real-time
4. Click Stop to cancel if needed

**Replying to Agent Questions:**
- When an agent asks a question, type your answer in the chat input
- Your answer will be appended back to the project's notes.md

### Model Selection

Dog Walker uses code-puppy with GLM models. Key models:

| Model | Description | Best For |
|-------|-------------|----------|
| `synthetic-glm-4.7` | Default - Optimized for code | Fast, good boilerplate |
| `glm-5` | Latest generation | Best reasoning, fewer bugs |

Set it via: `$env:CODE_PUPPY_MODEL="synthetic-glm-4.7"`

## Architecture & Security Details

### File Access Control

```javascript
// Path validation (in server.js)
function guardPath(filePath, res) {
  if (!filePath) { res.status(400).json({ error: 'Missing filePath' }); return false }
  if (!path.resolve(filePath).startsWith(WORKSPACE)) {
    res.status(403).json({ error: 'Forbidden' }); return false  // Prevents path traversal
  }
  return true
}
```

This ensures:
- All file operations are scoped to your workspace
- Path traversal attacks are prevented
- No file access outside the configured directory

### XSS Protection

```javascript
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
```

All user-generated content is escaped before rendering.

### Agent Execution

- Agents run via `spawn()` with controlled PATH and environment
- No shell injection possible (args are validated)
- `--prompt` flag ensures non-interactive mode
- Processes are killable via Stop button

## Adding a Video to README

Yes! GitHub supports videos in README files via two methods:

### Method 1: GIF (Easiest)

1. Record a GIF or screen recording
2. Place it in `docs/demo.gif`
3. Add to README:
```markdown
![Dog Walker Demo](docs/demo.gif)
```

### Method 2: Video File

1. Upload video to YouTube or similar
2. Embed with markdown:
```markdown
[![Watch Demo](https://img.youtube.com/vi/VIDEO_ID/maxresdefault.jpg)](https://www.youtube.com/watch?v=VIDEO_ID)
```

### Recording Tools

- **OBS Studio** - Free and powerful
- **LICEcap** - Lightweight GIF recording
- **Windows Game Bar** - Built into Windows (Win+G)

## Environment Variables

```bash
# Required
WORKSPACE=/path/to/your/projects    # Your projects directory

# API Keys (one required for AI features)
ZAI_API_KEY=your-zai-key           # For GLM models
OPENAI_API_KEY=your-openai-key     # For OpenAI
ANTHROPIC_API_KEY=your-key         # For Claude

# Optional
CODE_PUPPY_MODEL=synthetic-glm-4.7  # Model selection
PORT=3000                          # Web server port
```

## Troubleshooting

### "Agent needs a model" error

Your `ZAI_API_KEY` is missing or invalid. Set it:
```bash
$env:ZAI_API_KEY = "your-actual-api-key"
```

### "UnicodeEncodeError" or Console Errors

These should be handled automatically. If not, the environment is missing:
- `PYTHONIOENCODING=utf-8`
- `PYTHONUTF8=1`

### No Projects Showing

Verify your workspace has projects with `notes.md` files:
```bash
ls $env:WORKSPACE  # Should show project directories
```

### "code-puppy not recognized"

uvx isn't in your PATH. Install code-puppy:
```bash
pip install uv
uvx code-puppy --help  # Should show help text
```

## Contributing

Feel free to open issues or PRs! This is a personal project, but feedback is welcome.

## License

MIT License - Use however you'd like, but at your own risk (especially for security-sensitive use cases).

## Author

Made by [your-username] - A lightweight project management tool for multi-project workflows.

---

**Remember:** Dog Walker is designed for **localhost development use only**. Do not deploy to production or public environments without adding authentication and proper security controls. 🐕
