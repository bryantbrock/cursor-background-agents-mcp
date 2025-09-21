#!/usr/bin/env node

import express from 'express';
import { createHmac } from 'crypto';

const app = express();
const PORT = process.env.PORT || 3000;
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || 'default-secret';

// Middleware to parse JSON and capture raw body for signature verification
app.use('/webhook', express.raw({ type: 'application/json' }));
app.use(express.json());

// Verify webhook signature
function verifySignature(payload, signature, secret) {
  const expectedSignature = createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
  
  return `sha256=${expectedSignature}` === signature;
}

// Main webhook endpoint
app.post('/webhook', (req, res) => {
  try {
    const signature = req.headers['x-cursor-signature'];
    const payload = JSON.parse(req.body);

    // Verify signature if provided
    if (signature && !verifySignature(req.body, signature, WEBHOOK_SECRET)) {
      console.log('❌ Invalid webhook signature');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    console.log('🪝 Webhook received:', {
      event: payload.event,
      agentId: payload.agentId,
      timestamp: new Date().toISOString()
    });

    // Handle different event types
    switch (payload.event) {
      case 'FINISHED':
        handleAgentFinished(payload);
        break;
      case 'ERROR':
        handleAgentError(payload);
        break;
      case 'PROGRESS':
        handleAgentProgress(payload);
        break;
      default:
        console.log('ℹ️ Unknown event type:', payload.event);
    }

    res.status(200).json({ received: true });
  } catch (error) {
    console.error('❌ Webhook processing error:', error);
    res.status(500).json({ error: 'Processing failed' });
  }
});

// Event handlers
function handleAgentFinished(payload) {
  console.log('🎉 Agent completed successfully!');
  console.log(`Agent ID: ${payload.agentId}`);
  console.log(`PR URL: ${payload.prUrl || 'Not provided'}`);
  console.log(`Dashboard: ${payload.dashboardUrl || 'Not provided'}`);
  
  // Add your custom logic here:
  // - Send Slack/Discord notifications
  // - Update project management tools
  // - Trigger additional workflows
  // - Send emails to stakeholders
}

function handleAgentError(payload) {
  console.log('❌ Agent encountered an error!');
  console.log(`Agent ID: ${payload.agentId}`);
  console.log(`Error: ${payload.error || 'Unknown error'}`);
  console.log(`Dashboard: ${payload.dashboardUrl || 'Not provided'}`);
  
  // Add your custom error handling:
  // - Alert development team
  // - Log to error tracking service
  // - Create follow-up issues
  // - Retry logic if appropriate
}

function handleAgentProgress(payload) {
  console.log('📊 Agent progress update:');
  console.log(`Agent ID: ${payload.agentId}`);
  console.log(`Progress: ${payload.progress || 'No details'}`);
  
  // Add progress tracking:
  // - Update dashboards
  // - Send periodic updates
  // - Track metrics
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    port: PORT
  });
});

// Root endpoint with usage info
app.get('/', (req, res) => {
  res.json({
    message: 'Cursor Webhook Handler',
    endpoints: {
      webhook: 'POST /webhook - Receive Cursor agent events',
      health: 'GET /health - Health check'
    },
    usage: {
      'Set webhook URL': `${req.protocol}://${req.get('host')}/webhook`,
      'Example curl': `curl -X POST ${req.protocol}://${req.get('host')}/webhook -H "Content-Type: application/json" -d '{"event":"FINISHED","agentId":"test"}'`
    }
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Cursor Webhook Handler running on port ${PORT}`);
  console.log(`📡 Webhook endpoint: http://localhost:${PORT}/webhook`);
  console.log(`🔍 Health check: http://localhost:${PORT}/health`);
  console.log('');
  console.log('Usage in MCP:');
  console.log(`  webhookUrl: "http://localhost:${PORT}/webhook"`);
  console.log('');
  console.log('Set WEBHOOK_SECRET environment variable for signature verification');
});
