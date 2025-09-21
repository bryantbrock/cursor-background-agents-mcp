# Simple Webhook Handler

A basic webhook handler example for receiving Cursor agent status updates.

## Quick Deploy Options

### 1. Webhook.site (Testing)
- Go to https://webhook.site
- Copy your unique URL
- Use as `webhookUrl` when launching agents
- View real-time events in browser

### 2. Simple Express Server
```bash
cd webhook-handler
bun install
bun start
```

### 3. Deploy to Vercel/Netlify
- Use `webhook-handler.js` as your function
- Set environment variables
- Deploy and use the function URL

## Usage

```typescript
// When launching agents, include webhook URL
work_issue({
  issueUrl: "https://github.com/owner/repo/issues/123",
  webhookUrl: "https://your-webhook-handler.com/cursor-events"
})
```

## Webhook Events

The handler receives these events:
- `FINISHED` - Agent completed successfully
- `ERROR` - Agent encountered an error
- `PROGRESS` - Agent progress updates (if supported)

## Example Response

```json
{
  "event": "FINISHED",
  "agentId": "bc_123456789",
  "prUrl": "https://github.com/owner/repo/pull/45",
  "dashboardUrl": "https://cursor.com/dashboard/agents/bc_123456789",
  "timestamp": "2025-01-20T10:30:00Z"
}
```
