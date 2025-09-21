# Enhanced Cursor MCP Server

A comprehensive MCP server that orchestrates **end-to-end GitHub issue workflows** using Cursor's Background Agents API. Launch agents that automatically implement solutions, create PRs, and manage the complete issue lifecycle.

## 🚀 Features

### **Complete Issue-to-PR Workflow**
- 🎯 **One-click issue resolution:** `work_issue(issueUrl)` handles everything
- 🤖 **Smart agent prompts:** Auto-generates comprehensive prompts from issue details  
- 🔗 **Automatic PR linking:** Uses "Closes #N" to link PRs to issues
- 🏷️ **Status tracking:** Manages labels (in-progress → completed/error)
- 💬 **Progress updates:** Posts comments on issues with status updates
- 🪝 **Webhook integration:** Real-time notifications when agents finish

## 🛠️ Setup

### 1. Install Dependencies
```bash
cd ~/brocksoftware/mcps/custom-cursor-mcp
bun install
```

### 2. Get API Keys
- **Cursor API Key:** [Cursor Dashboard](https://cursor.com/dashboard)
- **GitHub Token:** [GitHub Settings](https://github.com/settings/tokens) with `repo`, `issues`, `pull_requests` scopes

### 3. Configure Environment
```bash
export CURSOR_API_KEY=your_cursor_api_key_here
export GITHUB_TOKEN=your_github_personal_access_token_here
export WEBHOOK_SECRET=your_webhook_secret  # optional
```

### 4. Build and Start
```bash
bun run build
bun start
```

## 🎯 Core Tools

### `work_issue` - **Complete Workflow**
Handles entire issue-to-PR workflow in one command.

```typescript
work_issue({
  issueUrl: "https://github.com/owner/repo/issues/123",
  customPrompt: "Use TypeScript and include tests",
  webhookUrl: "https://your-webhook.com/cursor"
})
```

**Process:**
1. ✅ Fetches issue details from GitHub
2. ✅ Adds "in-progress" label
3. ✅ Posts "work started" comment  
4. ✅ Launches Cursor agent with comprehensive prompt
5. ✅ Agent creates PR with "Closes #123"
6. ✅ Webhook updates issue when complete

### `launch_agent_for_issue` - **Manual Launch**
```typescript
launch_agent_for_issue({
  owner: "myorg",
  repo: "myproject",
  issueNumber: 42,
  customPrompt: "Focus on performance"
})
```

### `followup_agent` - **Guide Agents**
```typescript
followup_agent({
  agentId: "bc_123456789",
  prompt: "Also add unit tests"
})
```

## 🔧 GitHub Tools

### Issue Management
- `comment_on_issue` - Add comments to issues
- `update_issue_labels` - Manage issue labels  
- `get_issue_details` - Fetch issue information
- `link_pr_to_issue` - Connect PRs to issues

## 📱 Claude Integration

Add to Claude Code Desktop MCP config:

```json
{
  "mcpServers": {
    "cursor-agents": {
      "command": "bun",
      "args": ["run", "~/brocksoftware/mcps/custom-cursor-mcp/dist/index.js"],
      "env": {
        "CURSOR_API_KEY": "your_cursor_api_key_here",
        "GITHUB_TOKEN": "your_github_personal_access_token_here",
        "WEBHOOK_SECRET": "your_webhook_secret"
      }
    }
  }
}
```

## 🎬 Usage Examples

### **Claude Command:**
*"Work on issue https://github.com/myorg/api/issues/42"*

**Result:**
- Analyzes issue #42
- Launches background agent
- Agent implements solution
- Creates PR with "Closes #42"
- Updates issue with progress

### **Multi-Agent Workflow:**
```typescript
// Launch multiple agents
const issues = [23, 24, 25];
issues.forEach(num => {
  work_issue({
    issueUrl: `https://github.com/myorg/backend/issues/${num}`,
    customPrompt: "Ensure backward compatibility"
  })
})
```

### **Agent Guidance:**
```typescript
// Launch agent
const result = launch_agent_for_issue({
  owner: "myorg", repo: "frontend", issueNumber: 15
})

// Guide mid-work
followup_agent({
  agentId: result.agentId,
  prompt: "Add error handling and loading states"
})
```

## 🪝 Webhook Events

**FINISHED**: Agent completed
- Removes "in-progress" label
- Adds "agent-completed" label
- Posts success comment with PR link

**ERROR**: Agent failed
- Removes "in-progress" label  
- Adds "agent-error" label
- Posts error details

## 🔒 Security

**GitHub Token Scopes:**
- `repo` - Repository access
- `issues` - Issue management
- `pull_requests` - PR management

**Branch Safety:**
- Agents use `cursor/issue-N` branch pattern
- Avoid naming conflicts with `cursor/*` branches

## ⚡ Limits

- **256 active agents** per Cursor API key
- **5,000 GitHub API requests/hour**
- Beta API - subject to changes

## 🔄 Development

```bash
# Development mode
bun run dev

# Build for production  
bun run build

# Type checking
bun run type-check
```

## 🐛 Troubleshooting

**Agent fails:**
- Verify CURSOR_API_KEY
- Check repository access
- Ensure branch/ref exists

**GitHub errors:**
- Verify GITHUB_TOKEN scopes
- Check repository permissions
- Confirm issue/PR numbers

**Webhook issues:**
- Use HTTPS endpoints
- Verify WEBHOOK_SECRET
- Check public accessibility

## 📄 License

MIT

---

**Start automating:** Say *"Work on issue URL"* in Claude and watch the magic happen! 🚀
