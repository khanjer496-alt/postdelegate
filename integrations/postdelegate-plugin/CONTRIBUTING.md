# Releasing the PostDelegate plugin

## Update the skill

`skills/postdelegate/SKILL.md` follows the [hosted skill](https://postdelegate.com/agents/postdelegate/SKILL.md), adapted to the 24 tools on `https://app.postdelegate.com/mcp-oauth-claude`. The hosted file also covers Studio video rendering and the upload widget, which that address does not offer. Do not copy it over this one.

1. Compare the two files and carry over changed networks, limits, settings and rules.
2. Check the tool table against the [server card](https://app.postdelegate.com/.well-known/mcp/server-card.json), which lists the same 24 tools.
3. Raise `version` in `.claude-plugin/plugin.json` and `.cursor-plugin/plugin.json`.
4. Run the checks:

```bash
claude plugin validate . --profile directory --strict
```

## Other marketplaces

Cursor: a Marketplace listing requires submitting this repository for [Cursor's review](https://cursor.com/marketplace/publish).

Grok Build: open a pull request to [xai-org/plugin-marketplace](https://github.com/xai-org/plugin-marketplace) that adds this entry to `.grok-plugin/marketplace.json`, with the full commit SHA of the public repository, then regenerate the index as its CONTRIBUTING guide describes:

```json
{
  "name": "postdelegate",
  "description": "PostDelegate social media scheduling for Grok Build via the hosted PostDelegate MCP server. Draft, schedule, list, update and delete posts and upload media on your connected channels. Sign in with your PostDelegate account on first connect.",
  "category": "productivity",
  "source": {
    "source": "url",
    "url": "https://github.com/khanjer496-alt/postdelegate-plugin.git",
    "sha": "FULL_40_CHARACTER_COMMIT_SHA"
  },
  "homepage": "https://postdelegate.com/docs/mcp",
  "keywords": ["postdelegate", "postdelegate mcp", "postdelegate posts", "postdelegate calendar"],
  "domains": ["postdelegate.com", "app.postdelegate.com"]
}
```
