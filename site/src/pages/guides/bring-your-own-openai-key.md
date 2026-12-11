---
layout: ../../layouts/Guide.astro
title: "How to write social posts with your own AI: an OpenAI key, ChatGPT or Claude"
metaTitle: "Bring Your Own OpenAI Key to Write Social Posts | PostDelegate"
description: "Use your own OpenAI API key inside PostDelegate, or the ChatGPT or Claude you already use over MCP, to write posts. No AI credits to buy and no AI markup."
date: "2026-12-11"
answer: "AI in PostDelegate is bring-your-own. The writing help, the Agent and AI images run on an OpenAI API key that a workspace admin adds in Settings > AI, and OpenAI bills you directly for that use. You can also connect the ChatGPT or Claude you already use over MCP. PostDelegate never charges for AI: there is no AI add-on and no AI credit to buy."
faq:
  - q: "Does PostDelegate charge for AI?"
    a: "No. There is no AI add-on, no credit allowance and no markup. In-app AI is billed to your own OpenAI account, and an assistant connected over MCP is billed by its own provider under your plan with them. MCP itself is included in every PostDelegate plan."
  - q: "Can I use my ChatGPT subscription instead of an OpenAI API key?"
    a: "Not for the features inside PostDelegate. A ChatGPT subscription does not include API usage, so those need an API key from your OpenAI account. Your ChatGPT account can still do the writing over MCP if your ChatGPT plan allows custom MCP servers, and Codex connects by signing in with your ChatGPT account, with no API key. See [Which subscriptions work](/docs/mcp#which-subscriptions-work)."
  - q: "Can I use a Claude or other non-OpenAI key inside the app?"
    a: "No. The in-app AI features run on an OpenAI key. To write with Claude, connect it to PostDelegate over MCP, where it uses your Claude account and needs no OpenAI key. See [Connect Claude](/docs/mcp/claude)."
  - q: "Who can see or change the key?"
    a: "Only workspace admins see Settings > AI. After saving, the key is shown masked, and nobody can read the full key back, admins included. Admins can replace or remove it at any time, and removing it turns the AI features off for the workspace."
  - q: "What happens if my OpenAI account runs out of credit?"
    a: "OpenAI's requests on that key fail with a billing error until you add credit. In Content Studio, if your key is rejected or your OpenAI account has no credit, Studio tells you so and does not retry. You can still write captions or a script by hand without a key."
  - q: "Do posts written by AI publish on their own?"
    a: "Not by default. Posts from the Agent and from assistants connected over MCP count as AI-created, and new workspaces start with Require approval for AI-created posts turned on, so they wait in Approvals until a person approves them. See [Approvals](/docs/approvals#posts-from-ai-agents)."
---

PostDelegate does not provide an AI of its own, so there is nothing to sell you: no monthly allowance of AI credits, no add-on and no AI tier. Instead it uses AI you already pay for, either an OpenAI API key on your own OpenAI account or an assistant such as ChatGPT or Claude that you connect to your calendar.

Below: which features use which, how to add the key, who bills you, where the key is kept, and how approvals still apply. The reference page is [AI in PostDelegate](/docs/ai).

## Two ways to bring your own AI

- **Your OpenAI API key, inside PostDelegate.** An admin adds one key for the whole workspace. The AI features in the app run on it, and OpenAI bills your OpenAI account for what they use.
- **Your own assistant, over MCP.** Claude, ChatGPT, Claude Code, Cursor or another assistant connects to PostDelegate. The assistant does the writing in its own app, and PostDelegate is the calendar and publisher. This needs no OpenAI key.

You can use either, both or neither. Without a key, the in-app AI features are simply switched off.

## What runs on the workspace key

| Feature | Where it is | What the key does |
| --- | --- | --- |
| **Writing help** | In the post composer | An assistant that helps you refine the post you are writing. |
| **The Agent** | **Agent** in the main menu | A chat that plans and creates posts for the channels you select. |
| **AI images** | In the composer, next to the media options | **Generate AI Image** makes an image from your prompt and style and adds it to the post. |
| **Studio captions** | Content Studio, **With your AI** | Sends the clip's sound to OpenAI's Whisper to time each word. |
| **Studio AI UGC** | Content Studio | Writes the script, makes the voice and makes optional still images. |
| **Two MCP tools** | For connected assistants | `ask_postdelegate` and `generateImageTool`. |

Content Studio also works without a key. You can type or paste a script for captions, and an AI UGC video can render your own script as captions with no voice. AI video generation is not available.

## What runs in your own assistant

With MCP, the writing happens in your assistant's own app, on your account with that company. The assistant calls PostDelegate's tools to list your channels, read each network's rules, upload media and create drafts or scheduled posts. Apart from the two tools above, none of this touches your OpenAI key. An assistant can also write the script for a Content Studio video, which Studio renders as captions with no key.

Which subscriptions can connect depends on the assistant's company, not on PostDelegate:

- **Claude:** custom connectors work on Claude's Free plan, which is limited to one, and on its paid plans. Follow [Connect Claude](/docs/mcp/claude) or the [Claude guide](/guides/schedule-social-media-posts-with-claude).
- **ChatGPT:** OpenAI's help article on [connecting custom MCP servers](https://help.openai.com/en/articles/12584461) lists ChatGPT Business and Enterprise/Edu, on the web. It does not list Plus or Free. Follow [Connect ChatGPT](/docs/mcp/chatgpt) or the [ChatGPT guide](/guides/schedule-social-media-posts-with-chatgpt).
- **Codex:** you sign in with your ChatGPT account, and connecting PostDelegate there needs no OpenAI API key. See [Codex setup](/docs/mcp/clients#codex).

Cursor, GitHub Copilot, Gemini CLI and others are listed under [Which subscriptions work](/docs/mcp#which-subscriptions-work). Each AI company sets its own plans, and they change often.

## How to add your OpenAI key

1. Open **Settings > AI**. Only workspace admins see this tab.
2. Choose **Get an API key**. It opens the API keys page of your OpenAI account, where you create a key.
3. Paste the key into the field and choose **Save**.

PostDelegate checks the key with OpenAI before saving it. If OpenAI refuses it, nothing is saved and the tab tells you why, for example "OpenAI rejected this key. Check it's an active API key with access to models." Once saved, the key is shown masked, like `OpenAI key: sk-…a9F2`, and the AI features turn on for the whole workspace without a reload. AI works on every plan once the workspace has a key.

To change it later, choose **Replace** and paste a new key, which is checked the same way, or **Remove** to delete it and turn AI off. A key can only be saved a limited number of times per hour, so if you see "Too many attempts. Try again in an hour.", wait before trying again.

## What it costs and who bills you

**PostDelegate charges nothing for AI.** There is no AI add-on, no AI credit to buy and no markup on what OpenAI charges. MCP is included in every plan.

**OpenAI bills your OpenAI account for the in-app features.** This is separate from any ChatGPT subscription. OpenAI's article on [managing billing for ChatGPT and the API platform](https://help.openai.com/en/articles/8156019) says API usage is billed separately from your ChatGPT subscription, and that charges depend on the models and features you use. As of 11 December 2026, OpenAI's [API pricing page](https://developers.openai.com/api/docs/pricing) lists most model prices per 1M tokens, and audio by other units: Whisper, which Studio uses for captions, is $0.006 per minute.

OpenAI's [prepaid billing article](https://help.openai.com/en/articles/8264644) explains how paying works on its side:

- You buy credits in advance, from $5, and your balance goes down as you use the API.
- Auto recharge tops the balance up when it falls below a threshold you set, and you can set a monthly limit on those automatic purchases. That limit is the simplest way to cap what AI can cost you.
- When the balance runs out, API requests fail with a billing error until you add credit.
- Purchased credits expire after one year.

**Your assistant's company bills you for MCP use**, under your plan with them. PostDelegate is not part of that bill.

## Where the key is kept

The key is stored encrypted and used only for your workspace's AI requests. What you send to the AI features is processed by OpenAI under your OpenAI account. Choosing **Remove** deletes the key from PostDelegate. For the rest of your data, see [Privacy and data deletion](/docs/privacy).

## Approvals still apply to AI-written posts

Bringing your own AI does not mean letting it publish unchecked.

- **The Agent and MCP assistants** create AI-created posts. These follow the **AI agent guardrails** in **Settings > Approvals**. New workspaces start with **Require approval for AI-created posts** on, so a post the Agent or an assistant tries to schedule waits **In review** until a person approves it. A draft stays a draft.
- **Admins can also limit** which channels agents can post to and how many posts agents can create per day.
- **Writing help and AI images** work inside a post you are editing, so the post is still saved by you, under the same team approval settings as any other post.
- **Content Studio** never posts anything on its own when it renders. A finished video goes to your media library, and you schedule it like any other post.

The [approvals docs](/docs/approvals#posts-from-ai-agents) list every setting, and [how to let an AI agent post to social media safely](/guides/ai-social-media-agent-guardrails) walks through a sensible starting setup.

## Next steps

Add your key under **Settings > AI**, or connect your assistant with the [MCP overview](/docs/mcp), then ask for a draft first and check it on the calendar before anything is scheduled. Every plan starts with a [7-day free trial](https://app.postdelegate.com/auth) that needs no credit card.
