# sap-smartform-preview

Shows an SAP Smart Form beside the chat, for Claude Code on Windows. Each time Claude runs a form through the `SAP` tool of the [sap-connect](../sap-connect) plugin and it writes a PDF, the pane shows the new pages, at the place you were looking at before.

- turn pages, zoom in to 3×, and move over the page;
- the runs before it, one of them beside the current one;
- a sample (PDF or picture) beside the form it should look like, chosen once per form;
- a warning when the number of pages changed, and the error text when a run failed;
- a field to ask Claude for a change: it is sent with the form, page, files and the part of the page you see.

`/sap-form` opens the pane; `/sap-form file.pdf` shows any PDF.

> Not affiliated with, endorsed or sponsored by SAP SE. SAP, ABAP and Smart Forms are trademarks or registered trademarks of SAP SE in Germany and other countries.

## With the debugger

When Claude debugs a Smart Form (`debug` `RUN` with `smartform`, sap-connect 0.1.46 or later), the PDF of that same run shows here once it ends. The [sap-debug-replay](../sap-debug-replay) plugin keeps its steps and variables.

## Limits

It shows the PDF, not the form in the Form Builder. A PDF device without CJK fonts leaves Japanese text out: check it on the print preview in SAP GUI. Pages are drawn by Windows itself (`scripts/render.ps1`), so the pane works on Windows only, in the Claude desktop app.

## Privacy

The last 12 PDFs and the pages drawn of them are kept in the plugin's data folder on this machine, and can hold business data. "Clear runs" deletes them. The plugin makes no network requests; a change request goes to Claude as a message of yours.

## Install

```
/plugin install sap-smartform-preview --marketplace acradibotC/sap-connect-marketplace
```

## Credits

By acradibotC (Nguyen Tuan Anh). MIT, see `LICENSE` at the repository root.
