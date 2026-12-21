# sap-connect

One MCP server for every SAP system you work on, for Claude Code on Windows.

`sap-connect` runs `sca-m` ([sap-connect-agent](https://github.com/acradibotC/sap-connect-agent)) on your own machine. It talks to SAP over the ABAP Development Tools (ADT) REST API, with SAP GUI for Windows as a fallback for what ADT cannot do. You manage the connections on a local page; passwords come from KeePassXC or the Windows Credential Manager. Nothing is hosted elsewhere.

> Not affiliated with, endorsed or sponsored by SAP SE. SAP, ABAP, SAP GUI, Smart Forms and Fiori are trademarks or registered trademarks of SAP SE in Germany and other countries. This plugin is an independent tool that works with them.

## What it adds

| Part | What it does |
|---|---|
| MCP server `sap` (`bin/sca-m.exe hub`) | Tools `SAP` (ADT: search, read, edit, activate, unit tests, ATC, debug, transports), `SAP_GUI` (SAP GUI scripting fallback), `sap_systems`, `sap_test`, `sap_manage`. |
| Command `/sap-connect:sap` | Lists the systems, tests one, or opens the management page. |
| Pane `/sap-panel` | The systems of the current project at a glance. |
| Hook (PreToolUse) | Refuses edits and shell commands that would change the connection list behind the user's back; only the management page changes it. |
| Skills | `sap-connect` (how to work through the plugin), `sap-smartform-builder` (Smart Forms from a sample), `fiori-playwright-test` (regression tests for Fiori apps). |

## Safety

What Claude may do on a system is set per system on the management page, and enforced by the server before anything is sent:

- **Read only**: every write, activation and code execution is refused.
- **Allowed packages**: writes only into the packages listed (`$TMP`, `Z*`, …); `*` allows any package and the page flags it.
- Running ABAP (`execute_abap`, debugger `RUN`, Smart Form upload) creates a temporary report in `$TMP` and deletes it again; a read-only system refuses it.
- sca-m never imports a transport; it can add a request to the import queue, the import stays a human step.
- Logons are never retried after a refusal, so a wrong password cannot lock the user.

Point it at development and test systems. Use read-only for anything that matters.

## Privacy and network

- Runs locally. It connects to the SAP systems you add (their ADT URL), to the local management page on `127.0.0.1`, and to KeePassXC on this machine. It sends nothing anywhere else.
- Passwords are read from KeePassXC (or the Windows Credential Manager) when a system first needs one; the connection list holds none.
- Debug values, source and data read from SAP go to Claude as tool results, like any other tool output.

## Install

```
/plugin install sap-connect --marketplace acradibotC/sap-connect-marketplace
```

Then open the management page with `/sap-connect:sap manage` and add your systems.

## Requirements

Windows, Claude Code, KeePassXC with its browser integration (or the Windows Credential Manager), SAP GUI for Windows and [uv](https://docs.astral.sh/uv/) (`winget install astral-sh.uv`) for the SAP GUI fallback, Node.js for the Smart Form scripts.

## Credits

sca-m is built on vibing-steampunk, the work of Alice Vinogradova and contributors ([oisee/vibing-steampunk](https://github.com/oisee/vibing-steampunk), MIT). This plugin packages a fork of it with the connection hub, the management page and the skills, by acradibotC (Nguyen Tuan Anh).

Which SAP objects are released, and their replacements, comes from SAP's [Cloudification Repository](https://github.com/SAP/abap-atc-cr-cv-s4hc) (Apache-2.0, SAP SE or an SAP affiliate company and contributors), repacked in `bin/sca-m.exe`. The idea of offering it to an agent is from [ROSA](https://github.com/ClementRingot/ROSA) (MIT).

SAP GUI is driven by [mcp-sap-gui](https://github.com/kts982/mcp-sap-gui) (MIT), which uv downloads on first use; it is not part of this repository.

## License

MIT, see `LICENSE` at the repository root.
