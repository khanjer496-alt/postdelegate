| Way in | Address | Sign-in |
| --- | --- | --- |
| MCP | `{{mcp_oauth}}` | OAuth (preferred): the client opens a PostDelegate page, the user signs in and clicks **Authorize**. No key to copy. Or an API key: header `Authorization: Bearer YOUR_API_KEY` (a bare key also works here) |
| REST API (fallback) | `{{rest_base}}` | Header `Authorization: YOUR_API_KEY` (`Bearer ` in front is optional) |

- MCP uses the streamable HTTP transport. Prefer OAuth wherever the client supports it.
- The API key is in the app under **Settings > Agents / Dev**. It acts as the whole workspace, so keep it in the client's config or a secret store. Never ask the user to paste it into a chat, and never commit it.
- The REST API and the MCP address both accept the key with or without `Bearer `. A `401` usually means a wrong, rotated or revoked key. A scoped agent key (starts with `mca_`) works only at the MCP address.
- The public API and MCP are included in every plan ({{plans}}).
