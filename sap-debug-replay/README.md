# sap-debug-replay

A pane that replays SAP debug sessions step by step, for Claude Code.

When Claude debugs an ABAP program through the `SAP` tool of the [sap-connect](../sap-connect) plugin, this plugin watches the debug answers (it never changes them and sends nothing to SAP) and turns each stop into a frame. `/sap-replay` opens the pane:

- step back and forth, or play, through the stops;
- where it stopped (program, include, line, block) and how the call stack moved;
- the code around the line, once Claude has read that program or include;
- every variable value read, what changed at each step, and one variable's history;
- **Export Markdown** (or `/sap-replay export`) writes the recording to `debug-replays/` in the project.

> Not affiliated with, endorsed or sponsored by SAP SE. SAP and ABAP are trademarks or registered trademarks of SAP SE in Germany and other countries.

## Privacy

Recordings stay on this machine: in the session, in the plugin's local store (the last 20) and, when you export one, in `debug-replays/` of your project. They hold the values the debugger showed, which can include business data: keep `debug-replays/` out of version control (`.gitignore`). The plugin makes no network requests.

## Install

```
/plugin install sap-debug-replay --marketplace acradibotC/sap-connect-marketplace
```

Install `sap-connect` too; then `/sap-replay` opens the pane.

## Requirements

Claude Code with the `sap-connect` plugin (or another vsp server whose tool is named `SAP`).

## Credits

By acradibotC (Nguyen Tuan Anh). MIT, see `LICENSE` at the repository root.
