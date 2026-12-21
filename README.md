# SAP team plugins for Claude Code

Marketplace for the team. Claude Code only (Windows): `sap-connect` ships `bin/sca-m.exe`, a local MCP server.

| Plugin | What it does |
|---|---|
| `sap-connect` | One MCP server (`SAP`, `SAP_GUI`) for every SAP system: ADT read/edit/debug, SAP GUI fallback, connections managed on a local page (`/sap-connect:sap manage`), passwords from KeePassXC. Skills: `sap-connect`, `sap-smartform-builder`, `fiori-playwright-test`, `excel-spec-reader` and `excel-spec-writer` (Excel design documents to text and back), `sap-design-docs` (BD, DD and code, from the templates of the project), `sap-unit-test` (ABAP Unit: test cases, test class, run and report). |
| `sap-debug-replay` | Records debug sessions of the `SAP` tool and replays them step by step in a pane (`/sap-replay`). |
| `sap-smartform-preview` | Shows a Smart Form beside the chat each time Claude runs or debugs it (`/sap-form`): pages, zoom, earlier runs, the sample beside it, and a field to ask for a change. Windows, desktop app. |
| `sap-unit-test-panel` | Shows ABAP Unit results beside the chat each time Claude runs tests (`/sap-unit`): planned test cases, which have a test, passed or failed, earlier runs. |
| `acrad-studio` | An AI workspace for SAP data in the browser pane (`/acrad-studio:open`): ask in plain language, get answers with tables and charts. Read-only; uses the `sap-connect` hub, which it starts with `SAP_READ_ONLY`. Needs `sap-connect`. |

## Install

Prerequisites: Claude Code on Windows, Git with access to this repository (Git Credential Manager signs in once), KeePassXC with the browser integration on, SAP GUI for Windows and [uv](https://docs.astral.sh/uv/) (`winget install astral-sh.uv`) for the SAP GUI fallback, Node.js for the Smart Form scripts.

```
/plugin marketplace add acradibotC/sap-connect-marketplace
/plugin install sap-connect@acradibotC
/plugin install sap-debug-replay@acradibotC
/plugin install sap-smartform-preview@acradibotC
/plugin install sap-unit-test-panel@acradibotC
/plugin install acrad-studio@acradibotC
```

Restart Claude Code (or `/mcp` → reconnect `sap`), then add your SAP systems on the management page: `/sap-connect:sap manage`. Passwords stay in KeePassXC; nothing in this repository holds one.

Acrad Studio: run `/acrad-studio:open` and open the link in the browser pane. It lists the systems from its own `settings.json` (in `%APPDATA%\acrad-studio`) and asks the hub with read-only tools only.

## Update

```
/plugin marketplace update acradibotC
/plugin update sap-connect@acradibotC
```

then reconnect `sap` in `/mcp`.

## Rules

- Never commit passwords, cookies, `.env`, `.kdbx` or connection files.
- A new version: bump `version` in the plugin's `.claude-plugin/plugin.json` and in `.claude-plugin/marketplace.json`, commit, push.
- `acrad-studio/` is built, not edited here: run `scripts/release-plugin.sh <this folder> <version>` in the sap-acrad-studio repository, then commit the result.

## License

MIT (see `LICENSE`). `bin/sca-m.exe` is built from [sap-connect-agent](https://github.com/acradibotC/sap-connect-agent), which is based on [oisee/vibing-steampunk](https://github.com/oisee/vibing-steampunk) (MIT, copyright Alice Vinogradova and contributors).
