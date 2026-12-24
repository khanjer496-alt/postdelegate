---
layout: ../../layouts/DocsLayout.astro
title: AI in PostDelegate
description: Add your own OpenAI key in Settings > AI for AI writing, the Agent and AI images. PostDelegate never charges for AI. How it differs from MCP.
---

PostDelegate's AI writing, Agent and images run on your own OpenAI account. An admin adds the workspace's OpenAI API key once, and every AI feature in the app uses it. You pay OpenAI directly for what you use.

<div class="callout">

**PostDelegate never charges for AI.** There is no AI add-on and no AI credit to buy. Without a key, the AI features are simply switched off. AI video is not available.

</div>

## Add your OpenAI key

You need an OpenAI API key from your OpenAI account. A ChatGPT Plus subscription does not include API usage, so the key is billed separately by OpenAI.

1. Open **Settings > AI**. Only workspace admins see this tab.
2. Choose **Get an API key** to open your OpenAI API keys page, and create a key there.
3. Paste the key into the field and choose **Save**.

PostDelegate checks the key with OpenAI before saving it. If OpenAI refuses it, nothing is saved and you see why, for example "OpenAI rejected this key. Check it's an active API key with access to models."

Once the key is saved, the tab shows it masked, for example `OpenAI key: sk-…a9F2`. Nobody can read the full key back, including admins. The AI features turn on for the whole workspace without a reload.

### Replace or remove the key

- Choose **Replace** to paste a new key. It is checked the same way.
- Choose **Remove** to delete the key. AI features turn off for the workspace.

For safety, a key can only be saved a limited number of times per hour. If you see "Too many attempts. Try again in an hour.", wait and try again.

AI works on every plan once the workspace has a key.

## What the key powers

| Feature | Where to find it |
| --- | --- |
| **Writing help** | An assistant inside the post composer that helps you refine your posts. |
| **The Agent** | **Agent** in the main menu. Chat with it to plan and create posts for the channels you select. |
| **AI images** | In the composer, next to the media options. It opens **Generate AI Image**, where you write a prompt and pick a style. The image is added to the post. |
| **Studio captions** | In [Studio](/docs/studio#captions), choose **With your AI**. OpenAI gets the sound of the clip and returns each word with its timing. |
| **Studio AI UGC** | In [Studio](/docs/studio#ai-ugc). It writes the script, makes the voice and makes optional still images. A script you type yourself, with no voice, needs no key. |
| **MCP tools that use AI** | `ask_postdelegate` and `generateImageTool`, for assistants that connect to `https://app.postdelegate.com/api/mcp`. The connector in Claude's directory does not have them. See [MCP tools](/docs/mcp/tools). |

Without a key, the Agent page shows **Connect your OpenAI key to start**. Admins get an **Add your OpenAI key** button. Other members see "Ask your workspace admin to add a key".

Posts the Agent creates count as AI-created posts. They follow the **AI agent guardrails** in **Settings > Approvals**, so they can wait for approval before they publish. See [Approvals](/docs/approvals#posts-from-ai-agents).

## What OpenAI charges

OpenAI bills the account your key belongs to. API use is [billed separately from a ChatGPT subscription](https://help.openai.com/en/articles/8156019). The cost depends on the models and features you use. See [OpenAI's API prices](https://developers.openai.com/api/docs/pricing).

New OpenAI API accounts pay in advance. OpenAI's [help article on prepaid billing](https://help.openai.com/en/articles/8264644), checked in December 2026, says:

- You buy credit first, from $5. Your balance goes down as you use the API.
- Auto recharge buys more credit when your balance falls below a level you set. You can set a monthly limit on these automatic purchases. The limit does not cover credit you buy yourself, and it does not limit API use.
- When the credit runs out, requests fail until you add more. The stop may not be immediate, so do not rely on the balance as an exact spending cap.
- Credit expires after one year. Credit bought in Japan after November 13, 2026 expires after 180 days.

## Common questions

### Can I use a key from another AI company?

No. The AI features in the app take an OpenAI key only. To write with Claude or another assistant, [connect it over MCP](/docs/mcp). It uses your account with that company and needs no OpenAI key.

### Can I use my ChatGPT subscription instead of a key?

Not for the AI features in the app. They need an OpenAI API key. Your ChatGPT account can do the writing over MCP if your plan allows custom MCP servers. [Codex](/docs/mcp/clients#codex) connects with your ChatGPT sign-in. See [which subscriptions work](/docs/mcp#which-subscriptions-work).

### Do AI-written posts publish on their own?

Not by default in a new workspace. New workspaces start with **Require approval for AI-created posts** on. A post that the Agent or an MCP assistant tries to schedule waits in **Approvals** until a person approves it. A draft stays a draft. Writing help and AI images work inside a post you are editing, so you save that post yourself.

## AI in PostDelegate or your own assistant over MCP

There are two separate ways to use AI with PostDelegate. You can use either, both or neither.

| | OpenAI key in Settings > AI | Claude, ChatGPT or another assistant over MCP |
| --- | --- | --- |
| **Where you work** | Inside PostDelegate: the composer, the Agent and the media tools. | Inside your assistant, such as claude.ai, ChatGPT, Claude Code or Cursor. |
| **What it needs** | An OpenAI API key, added by an admin. | Your assistant's own account, connected to PostDelegate. No OpenAI key needed. |
| **Who bills you** | OpenAI, for API usage on your key. | Your assistant's provider, under your plan with them. |
| **What PostDelegate charges** | Nothing for AI. | Nothing for AI. MCP is included in every plan. |

With MCP, your assistant does the writing and PostDelegate is the calendar and publisher. The assistant calls PostDelegate's tools to list channels, upload media and create drafts or scheduled posts. Two MCP tools, listed above, use the workspace's OpenAI key. A Studio video uses it too if you ask for an AI voice. Set it up with the [MCP overview](/docs/mcp), or follow the guides for [Claude](/docs/mcp/claude) and [ChatGPT](/docs/mcp/chatgpt).

## Privacy

The key is stored encrypted and is only used for this workspace's AI requests. What you send to the AI features is processed by OpenAI under your OpenAI account. Removing the key deletes it from PostDelegate. See [Privacy and data deletion](/docs/privacy) for the rest of your data.
