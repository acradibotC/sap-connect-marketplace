---
description: Open Acrad Studio, the AI workspace for SAP data, in the browser pane
---

The user typed `/acrad-studio:open`. Call the `studio_open` tool of the `acrad` MCP server, then open the address it returns in the browser pane. The address carries a one-time key: do not paste it anywhere else, and do not open it twice (a used key shows "link already used"; call `studio_open` again for a new one).

Then tell the user in one or two lines, in their language:
- Acrad Studio is open; questions about SAP data are asked there, and this version only reads data.
- SAP systems come from the sap-connect hub. If no system is listed, add one with `/sap-connect:sap manage`.

If `studio_open` fails, report its message in one line and stop.
