# SAP team plugins for Claude Code

Marketplace for the team. Claude Code only (Windows): `sap-connect` ships `bin/vsp.exe`, a local MCP server.

| Plugin | What it does |
|---|---|
| `sap-connect` | One MCP server (`SAP`, `SAP_GUI`) for every SAP system: ADT read/edit/debug, SAP GUI fallback, connections managed on a local page (`/sap-connect:sap manage`), passwords from KeePassXC. Skills: `sap-connect`, `sap-smartform-builder`, `fiori-playwright-test`. |
| `sap-debug-replay` | Records debug sessions of the `SAP` tool and replays them step by step in a pane (`/sap-replay`). |

## Install

Prerequisites: Claude Code on Windows, Git with access to this repository (Git Credential Manager signs in once), KeePassXC with the browser integration on, SAP GUI for Windows for the SAP GUI fallback, Node.js for the Smart Form scripts.

```
/plugin marketplace add acradibotC/sap-connect-marketplace
/plugin install sap-connect@acradibotC
/plugin install sap-debug-replay@acradibotC
```

Restart Claude Code (or `/mcp` → reconnect `sap`), then add your SAP systems on the management page: `/sap-connect:sap manage`. Passwords stay in KeePassXC; nothing in this repository holds one.

## Update

```
/plugin marketplace update acradibotC
/plugin update sap-connect@acradibotC
```

then reconnect `sap` in `/mcp`.

## Rules

- Never commit passwords, cookies, `.env`, `.kdbx` or connection files.
- A new version: bump `version` in the plugin's `.claude-plugin/plugin.json` and in `.claude-plugin/marketplace.json`, commit, push.

## License

MIT (see `LICENSE`). `bin/vsp.exe` is built from a fork of [oisee/vibing-steampunk](https://github.com/oisee/vibing-steampunk) (MIT, copyright Alice Vinogradova and contributors).
