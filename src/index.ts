#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
  CallToolRequest,
  CallToolResult,
  TextContent,
} from "@modelcontextprotocol/sdk/types.js";
import { Octokit } from "@octokit/rest";
import { createHmac } from "crypto";

// Environment variables
const CURSOR_API_KEY = process.env.CURSOR_API_KEY;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "default-secret";
const CURSOR_API_BASE = "https://api.cursor.com/v0";

if (!CURSOR_API_KEY) {
  console.error("CURSOR_API_KEY environment variable is required");
  process.exit(1);
}

if (!GITHUB_TOKEN) {
  console.error("GITHUB_TOKEN environment variable is required");
  process.exit(1);
}

// Initialize GitHub client
const github = new Octokit({ auth: GITHUB_TOKEN });

interface CursorAgentRequest {
  prompt: { text: string };
  source: { repository: string; ref?: string };
  target?: { autoCreatePr?: boolean };
  webhook?: { url: string };
  model?: string;
}

interface CursorAgentResponse {
  id: string;
  branch: string;
  dashboardUrl: string;
}

interface GitHubIssue {
  number: number;
  title: string;
  body: string;
  labels: Array<{ name: string }>;
  assignees: Array<{ login: string }>;
  state: string;
  html_url: string;
}

class EnhancedCursorMCPServer {
  private server: Server;
  private agentToIssueMap: Map<
    string,
    { owner: string; repo: string; issueNumber: number }
  > = new Map();

  constructor() {
    this.server = new Server(
      {
        name: "enhanced-cursor-mcp",
        version: "2.0.0",
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupToolHandlers();
  }

  private setupToolHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      return {
        tools: [
          {
            name: "work_issue",
            description:
              "Complete end-to-end workflow: fetch issue, launch agent, create PR, and update issue",
            inputSchema: {
              type: "object",
              properties: {
                issueUrl: {
                  type: "string",
                  description:
                    "Full GitHub issue URL (e.g., https://github.com/owner/repo/issues/123)",
                },
                customPrompt: {
                  type: "string",
                  description:
                    "Optional custom prompt addition to the issue description",
                },
                targetBranch: {
                  type: "string",
                  description: "Target branch for the PR (default: main)",
                  default: "main",
                },
                webhookUrl: {
                  type: "string",
                  description: "Webhook URL for status updates (optional)",
                },
                model: {
                  type: "string",
                  description:
                    "LLM to use for the background agent (default: gpt-5)",
                },
              },
              required: ["issueUrl"],
            },
          },
          {
            name: "launch_agent_for_issue",
            description: "Launch a Cursor agent for a specific GitHub issue",
            inputSchema: {
              type: "object",
              properties: {
                owner: { type: "string", description: "Repository owner" },
                repo: { type: "string", description: "Repository name" },
                issueNumber: { type: "number", description: "Issue number" },
                customPrompt: {
                  type: "string",
                  description: "Additional prompt context",
                },
                ref: {
                  type: "string",
                  description: "Git ref/branch",
                  default: "main",
                },
                webhookUrl: {
                  type: "string",
                  description: "Webhook URL for updates",
                },
                model: {
                  type: "string",
                  description:
                    "LLM to use for the background agent (default: gpt-5)",
                },
              },
              required: ["owner", "repo", "issueNumber"],
            },
          },
          {
            name: "followup_agent",
            description: "Send followup instruction to a running agent",
            inputSchema: {
              type: "object",
              properties: {
                agentId: { type: "string", description: "Agent ID" },
                prompt: { type: "string", description: "Followup instruction" },
              },
              required: ["agentId", "prompt"],
            },
          },
          {
            name: "comment_on_issue",
            description: "Add a comment to a GitHub issue",
            inputSchema: {
              type: "object",
              properties: {
                owner: { type: "string", description: "Repository owner" },
                repo: { type: "string", description: "Repository name" },
                issueNumber: { type: "number", description: "Issue number" },
                body: { type: "string", description: "Comment body" },
              },
              required: ["owner", "repo", "issueNumber", "body"],
            },
          },
          {
            name: "link_pr_to_issue",
            description:
              'Link a PR to an issue (adds "Closes #N" to PR description)',
            inputSchema: {
              type: "object",
              properties: {
                owner: { type: "string", description: "Repository owner" },
                repo: { type: "string", description: "Repository name" },
                prNumber: { type: "number", description: "PR number" },
                issueNumber: { type: "number", description: "Issue number" },
              },
              required: ["owner", "repo", "prNumber", "issueNumber"],
            },
          },
          {
            name: "get_issue_details",
            description: "Fetch detailed information about a GitHub issue",
            inputSchema: {
              type: "object",
              properties: {
                owner: { type: "string", description: "Repository owner" },
                repo: { type: "string", description: "Repository name" },
                issueNumber: { type: "number", description: "Issue number" },
              },
              required: ["owner", "repo", "issueNumber"],
            },
          },
          {
            name: "update_issue_labels",
            description: "Add or remove labels from an issue",
            inputSchema: {
              type: "object",
              properties: {
                owner: { type: "string", description: "Repository owner" },
                repo: { type: "string", description: "Repository name" },
                issueNumber: { type: "number", description: "Issue number" },
                addLabels: {
                  type: "array",
                  items: { type: "string" },
                  description: "Labels to add",
                },
                removeLabels: {
                  type: "array",
                  items: { type: "string" },
                  description: "Labels to remove",
                },
              },
              required: ["owner", "repo", "issueNumber"],
            },
          },
          {
            name: "handle_webhook",
            description: "Process incoming Cursor webhook events",
            inputSchema: {
              type: "object",
              properties: {
                payload: { type: "object", description: "Webhook payload" },
                signature: {
                  type: "string",
                  description: "Webhook signature for verification",
                },
              },
              required: ["payload"],
            },
          },
        ] satisfies Tool[],
      };
    });

    this.server.setRequestHandler(
      CallToolRequestSchema,
      async (request: CallToolRequest) => {
        try {
          switch (request.params.name) {
            case "work_issue":
              return await this.workIssue(request.params.arguments);
            case "launch_agent_for_issue":
              return await this.launchAgentForIssue(request.params.arguments);
            case "followup_agent":
              return await this.followupAgent(request.params.arguments);
            case "comment_on_issue":
              return await this.commentOnIssue(request.params.arguments);
            case "link_pr_to_issue":
              return await this.linkPrToIssue(request.params.arguments);
            case "get_issue_details":
              return await this.getIssueDetails(request.params.arguments);
            case "update_issue_labels":
              return await this.updateIssueLabels(request.params.arguments);
            case "handle_webhook":
              return await this.handleWebhook(request.params.arguments);
            default:
              throw new Error(`Unknown tool: ${request.params.name}`);
          }
        } catch (error) {
          const errorMessage =
            error instanceof Error ? error.message : "Unknown error occurred";
          return {
            content: [
              {
                type: "text",
                text: `Error: ${errorMessage}`,
              } satisfies TextContent,
            ],
            isError: true,
          } satisfies CallToolResult;
        }
      }
    );
  }

  private parseIssueUrl(issueUrl: string): {
    owner: string;
    repo: string;
    issueNumber: number;
  } {
    const match = issueUrl.match(
      /github\.com\/([^\/]+)\/([^\/]+)\/issues\/(\d+)/
    );
    if (!match) {
      throw new Error("Invalid GitHub issue URL format");
    }
    return {
      owner: match[1],
      repo: match[2],
      issueNumber: parseInt(match[3], 10),
    };
  }

  private async workIssue(args: any): Promise<CallToolResult> {
    const {
      issueUrl,
      customPrompt,
      targetBranch = "main",
      webhookUrl,
      model,
    } = args;
    const { owner, repo, issueNumber } = this.parseIssueUrl(issueUrl);

    // 1. Fetch issue details
    const issue = await this.fetchIssueDetails(owner, repo, issueNumber);

    // 2. Add "in-progress" label
    await this.addLabelsToIssue(owner, repo, issueNumber, ["in-progress"]);

    // 3. Comment that work is starting
    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: issueNumber,
      body: `🤖 **Cursor Agent Started**\n\nI'm launching a background agent to work on this issue. The agent will:\n- Analyze the requirements\n- Implement the solution\n- Create a pull request automatically\n\nI'll update this issue when the work is complete!`,
    });

    // 4. Launch the agent
    const agentResponse = await this.launchAgentForIssueInternal(
      owner,
      repo,
      issueNumber,
      customPrompt,
      targetBranch,
      webhookUrl,
      model
    );

    return {
      content: [
        {
          type: "text",
          text: `🚀 **End-to-End Workflow Started!**

**Issue:** ${issue.title} (#${issueNumber})
**Repository:** ${owner}/${repo}
**Agent ID:** ${agentResponse.id}
**Branch:** ${agentResponse.branch}
**Dashboard:** ${agentResponse.dashboardUrl}

**Actions Completed:**
✅ Fetched issue details
✅ Added "in-progress" label
✅ Posted start comment
✅ Launched Cursor agent with auto-PR enabled

The agent is now working on the issue. When complete, it will:
- Create a pull request automatically
- Link the PR to this issue
- Post status updates via webhook (if configured)

**Next Steps:**
- Monitor progress in the [Cursor Dashboard](${agentResponse.dashboardUrl})
- Use \`followup_agent\` if you need to provide additional guidance
- The agent will automatically comment on the issue when done`,
        } satisfies TextContent,
      ],
    };
  }

  private async launchAgentForIssue(args: any): Promise<CallToolResult> {
    const {
      owner,
      repo,
      issueNumber,
      customPrompt,
      ref = "main",
      webhookUrl,
      model,
    } = args;
    const agentResponse = await this.launchAgentForIssueInternal(
      owner,
      repo,
      issueNumber,
      customPrompt,
      ref,
      webhookUrl,
      model
    );

    return {
      content: [
        {
          type: "text",
          text: `🚀 Agent launched for issue #${issueNumber}

Agent ID: ${agentResponse.id}
Branch: ${agentResponse.branch}
Dashboard: ${agentResponse.dashboardUrl}`,
        } satisfies TextContent,
      ],
    };
  }

  private async launchAgentForIssueInternal(
    owner: string,
    repo: string,
    issueNumber: number,
    customPrompt?: string,
    ref: string = "main",
    webhookUrl?: string,
    model?: string
  ): Promise<CursorAgentResponse> {
    // Fetch issue details
    const issue = await this.fetchIssueDetails(owner, repo, issueNumber);

    // Build comprehensive prompt
    const prompt = this.buildAgentPrompt(issue, customPrompt);

    // Prepare agent request
    const requestBody: CursorAgentRequest = {
      prompt: { text: prompt },
      source: {
        repository: `https://github.com/${owner}/${repo}`,
        ref,
      },
      target: {
        autoCreatePr: true,
      },
      ...(webhookUrl && { webhook: { url: webhookUrl } }),
      model: model || "gpt-5",
    };

    const response = await fetch(`${CURSOR_API_BASE}/agents`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${CURSOR_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Cursor API error: ${response.status} - ${errorText}`);
    }

    const result = (await response.json()) as CursorAgentResponse;

    // Store mapping for webhook handling
    this.agentToIssueMap.set(result.id, { owner, repo, issueNumber });

    return result;
  }

  private buildAgentPrompt(issue: GitHubIssue, customPrompt?: string): string {
    const labels = issue.labels.map((l) => l.name).join(", ");
    const assignees = issue.assignees.map((a) => a.login).join(", ");

    let prompt = `**GitHub Issue #${issue.number}: ${issue.title}**

**Description:**
${issue.body || "No description provided"}

**Labels:** ${labels || "None"}
**Assignees:** ${assignees || "None"}
**Status:** ${issue.state}

**Instructions:**
Please implement a solution for this GitHub issue. Follow these guidelines:

1. **Analysis:** Carefully read and understand the issue requirements
2. **Implementation:** Write clean, well-documented code that addresses the issue
3. **Testing:** Include appropriate tests if applicable
4. **Documentation:** Update relevant documentation
5. **PR Description:** Include "Closes #${
      issue.number
    }" in the PR description to auto-link

**Important:** This PR will be automatically created and linked to issue #${
      issue.number
    }. Make sure your implementation fully addresses the issue requirements.`;

    if (customPrompt) {
      prompt += `\n\n**Additional Context:**\n${customPrompt}`;
    }

    return prompt;
  }

  private async fetchIssueDetails(
    owner: string,
    repo: string,
    issueNumber: number
  ): Promise<GitHubIssue> {
    const response = await github.rest.issues.get({
      owner,
      repo,
      issue_number: issueNumber,
    });
    return response.data as GitHubIssue;
  }

  private async followupAgent(args: any): Promise<CallToolResult> {
    const { agentId, prompt } = args;

    const response = await fetch(
      `${CURSOR_API_BASE}/agents/${agentId}/followup`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${CURSOR_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt: { text: prompt } }),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Cursor API error: ${response.status} - ${errorText}`);
    }

    return {
      content: [
        {
          type: "text",
          text: `📝 Followup sent to agent ${agentId}: "${prompt}"`,
        } satisfies TextContent,
      ],
    };
  }

  private async commentOnIssue(args: any): Promise<CallToolResult> {
    const { owner, repo, issueNumber, body } = args;

    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: issueNumber,
      body,
    });

    return {
      content: [
        {
          type: "text",
          text: `💬 Comment added to issue #${issueNumber}`,
        } satisfies TextContent,
      ],
    };
  }

  private async linkPrToIssue(args: any): Promise<CallToolResult> {
    const { owner, repo, prNumber, issueNumber } = args;

    // Get current PR
    const pr = await github.rest.pulls.get({
      owner,
      repo,
      pull_number: prNumber,
    });

    // Update PR body to include issue link
    const closesText = `\n\nCloses #${issueNumber}`;
    const newBody = pr.data.body ? pr.data.body + closesText : closesText;

    await github.rest.pulls.update({
      owner,
      repo,
      pull_number: prNumber,
      body: newBody,
    });

    return {
      content: [
        {
          type: "text",
          text: `🔗 Linked PR #${prNumber} to issue #${issueNumber}`,
        } satisfies TextContent,
      ],
    };
  }

  private async getIssueDetails(args: any): Promise<CallToolResult> {
    const { owner, repo, issueNumber } = args;
    const issue = await this.fetchIssueDetails(owner, repo, issueNumber);

    return {
      content: [
        {
          type: "text",
          text: `📋 **Issue #${issue.number}: ${issue.title}**

**State:** ${issue.state}
**URL:** ${issue.html_url}
**Labels:** ${issue.labels.map((l) => l.name).join(", ") || "None"}
**Assignees:** ${issue.assignees.map((a) => a.login).join(", ") || "None"}

**Description:**
${issue.body || "No description"}`,
        } satisfies TextContent,
      ],
    };
  }

  private async updateIssueLabels(args: any): Promise<CallToolResult> {
    const {
      owner,
      repo,
      issueNumber,
      addLabels = [],
      removeLabels = [],
    } = args;

    if (addLabels.length > 0) {
      await this.addLabelsToIssue(owner, repo, issueNumber, addLabels);
    }

    if (removeLabels.length > 0) {
      await this.removeLabelsFromIssue(owner, repo, issueNumber, removeLabels);
    }

    return {
      content: [
        {
          type: "text",
          text: `🏷️ Updated labels for issue #${issueNumber}
${addLabels.length > 0 ? `Added: ${addLabels.join(", ")}` : ""}
${removeLabels.length > 0 ? `Removed: ${removeLabels.join(", ")}` : ""}`,
        } satisfies TextContent,
      ],
    };
  }

  private async addLabelsToIssue(
    owner: string,
    repo: string,
    issueNumber: number,
    labels: string[]
  ) {
    await github.rest.issues.addLabels({
      owner,
      repo,
      issue_number: issueNumber,
      labels,
    });
  }

  private async removeLabelsFromIssue(
    owner: string,
    repo: string,
    issueNumber: number,
    labels: string[]
  ) {
    for (const label of labels) {
      try {
        await github.rest.issues.removeLabel({
          owner,
          repo,
          issue_number: issueNumber,
          name: label,
        });
      } catch (error) {
        // Label might not exist, continue with others
        console.warn(`Failed to remove label "${label}": ${error}`);
      }
    }
  }

  private async handleWebhook(args: any): Promise<CallToolResult> {
    const { payload, signature } = args;

    // Verify webhook signature if provided
    if (signature) {
      const expectedSignature = createHmac("sha256", WEBHOOK_SECRET)
        .update(JSON.stringify(payload))
        .digest("hex");

      if (`sha256=${expectedSignature}` !== signature) {
        throw new Error("Invalid webhook signature");
      }
    }

    // Handle different webhook events
    if (payload.event === "FINISHED" || payload.event === "ERROR") {
      const agentId = payload.agentId;
      const issueInfo = this.agentToIssueMap.get(agentId);

      if (issueInfo) {
        const { owner, repo, issueNumber } = issueInfo;

        if (payload.event === "FINISHED") {
          // Agent completed successfully
          await this.handleAgentFinished(owner, repo, issueNumber, payload);
        } else {
          // Agent encountered an error
          await this.handleAgentError(owner, repo, issueNumber, payload);
        }

        // Clean up mapping
        this.agentToIssueMap.delete(agentId);
      }
    }

    return {
      content: [
        {
          type: "text",
          text: `🪝 Webhook processed: ${payload.event} for agent ${payload.agentId}`,
        } satisfies TextContent,
      ],
    };
  }

  private async handleAgentFinished(
    owner: string,
    repo: string,
    issueNumber: number,
    payload: any
  ) {
    // Remove in-progress label and add completed label
    await this.removeLabelsFromIssue(owner, repo, issueNumber, ["in-progress"]);
    await this.addLabelsToIssue(owner, repo, issueNumber, ["agent-completed"]);

    // Post completion comment
    const comment = `🎉 **Cursor Agent Completed!**

The background agent has finished working on this issue.

${payload.prUrl ? `**Pull Request:** ${payload.prUrl}` : ""}
${payload.dashboardUrl ? `**Dashboard:** ${payload.dashboardUrl}` : ""}

Please review the changes and merge when ready!`;

    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: issueNumber,
      body: comment,
    });
  }

  private async handleAgentError(
    owner: string,
    repo: string,
    issueNumber: number,
    payload: any
  ) {
    // Remove in-progress label and add error label
    await this.removeLabelsFromIssue(owner, repo, issueNumber, ["in-progress"]);
    await this.addLabelsToIssue(owner, repo, issueNumber, ["agent-error"]);

    // Post error comment
    const comment = `❌ **Cursor Agent Error**

The background agent encountered an error while working on this issue.

**Error:** ${payload.error || "Unknown error"}
${payload.dashboardUrl ? `**Dashboard:** ${payload.dashboardUrl}` : ""}

The issue is available for manual work or retry.`;

    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: issueNumber,
      body: comment,
    });
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error("Enhanced Cursor MCP Server running on stdio");
  }
}

const server = new EnhancedCursorMCPServer();
server.run().catch(console.error);
