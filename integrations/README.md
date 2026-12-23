# Integrations

## Claude plugin

`postdelegate-plugin/` is a copy of the public repository [khanjer496-alt/postdelegate-plugin](https://github.com/khanjer496-alt/postdelegate-plugin), without its license file. Claude's plugin directory and the install commands on [the docs page](https://postdelegate.com/docs/mcp/clients) read the public repository, so release there and keep this copy the same.

### Release a new version

1. Compare `skills/postdelegate/SKILL.md` with the [hosted skill](https://postdelegate.com/agents/postdelegate/SKILL.md) and carry over changed networks, limits, settings and rules. The hosted file also covers the REST API, Studio video rendering and the upload widget. Leave those out: the plugin connects to `https://app.postdelegate.com/mcp-oauth-claude`, which does not offer them.
2. Check the tool table against the [server card](https://app.postdelegate.com/.well-known/mcp/server-card.json).
3. Raise `version` in `.claude-plugin/plugin.json` and `.cursor-plugin/plugin.json`.
4. Run `claude plugin validate . --profile directory --strict` in the plugin folder.
5. Push to `main` of the public repository, and only when the version is ready. The plugin is live and **Publish new versions automatically** is on, so the directory picks up a push within minutes, and a version that passes its checks can go live without another step. Follow the result under **Versions** in the [developer portal](https://claude.ai/directory/manage).

### What the directory refuses

An automatic check reads every file in the plugin after you submit. The local validator does not run it.

- **Commands.** No install steps, terminal commands, package manager names, `$TOKEN` variables or names of settings files, in the README too. That is why the release steps live here and the install steps live on the docs page.
- **Images.** One icon at `.claude-plugin/icon.png` and no other image. No text may name an image file.
- **Web addresses.** Once the plugin is live, an address in the skill can block an update. Keep addresses in the README and in the link fields of `plugin.json`.

### Other marketplaces

Cursor: a Marketplace listing requires submitting the public repository for [Cursor's review](https://cursor.com/marketplace/publish).

Grok Build: open a pull request to [xai-org/plugin-marketplace](https://github.com/xai-org/plugin-marketplace) that adds this entry to `.grok-plugin/marketplace.json`, with the full commit SHA of the public repository. Then regenerate the index as its CONTRIBUTING guide describes.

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
