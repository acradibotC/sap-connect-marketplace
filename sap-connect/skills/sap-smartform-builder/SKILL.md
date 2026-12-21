---
name: sap-smartform-builder
description: Build an SAP Smart Form (SSFO) from a sample image, PDF or description - invoices, bills, statements - without the graphical Form Builder. Generates the form XML on the local machine from a compact spec, uploads, generates and runs it in SAP in one ADT call (SAP GUI only as a fallback), writes a driver program and checks the PDF output. Use when the user asks to create, copy or redesign a Smart Form ("smartform", "SMARTFORMS", "hóa đơn", "biểu mẫu in", "請求書", print form), or to reproduce a printed document layout in SAP.
---

# SAP Smart Form builder

ADT has no Smart Form editor. This skill builds forms as XML on the local machine and loads them with SAP's own
classes (`CL_SSF_FB_SMART_FORM` → `FB_GENERATE_FORM`): by default through the `SAP` tool's `smartform` command
(a temporary report run over ADT, one call), or through SAP GUI and ZSF_DEVTOOL. Proven on an S/4HANA on-premise system (SAP GUI 8.00):
`ZSF_HOADON_DIEN`, `ZSF_HD_BANHANG`, `ZSF_JP_SEIKYU`, `ZSF_JP_INVOICE` (A4 landscape).

Skill folder (`<SKILL>` below) = `${CLAUDE_SKILL_DIR}`, the folder holding this file:
- `scripts/xdom.js`, `scripts/sfgen.js` – XML DOM and the form builder; `scripts/abap_snippets.js` – shared ABAP FORMs
  (`fmt_so` thousands separator, `doc_so` Vietnamese amount in words); `scripts/outline.js` – prints a form XML as a tree.
- `abap/zsf_devtool.prog.abap` – helper report; `abap/zsf_demo_drv.prog.abap` – driver example.
- `examples/build_banhang.js` (VN sales invoice), `examples/build_seikyu.js` (JP bill), `examples/build_jp_invoice.js`
  (JP translation invoice: landscape, per-cell borders, `sample` for mode R) – complete specs.

## Tools needed

- **`SAP` tool** (sap-connect plugin, vsp 0.1.29 or later) for the target system: the `smartform` command (upload,
  generate, run, delete), create/edit programs, read SAP source, SQL.
- **`SAP_GUI` tool** only for the SAP GUI route below (fallback) and for checking Japanese/CJK text on the print
  preview. Its transaction policy must allow `SE38`; changing the policy is the user's decision.
- Node.js on the local machine. The user logs on to SAP Logon; never type passwords.
- Writes only on a test/dev system, package `$TMP` unless the user names another.

## Step 0 – check the one-time setup (cheap, do it first)

1. Only for the SAP GUI route or for mode S (style): `SAP(action="search", target="ZSF_DEVTOOL")`. Missing → create it
   from `abap/zsf_devtool.prog.abap` with
   `SAP(action="create", target="PROGRAM", params={program_name, package_name:"$TMP", description, source})`.
2. Style: `SAP(action="query", target="SQL", params={sql_query:"SELECT stylename FROM stxsadm WHERE stylename = 'ZSF_STYLE_DEMO'"})`.
   Missing or lacking a format you need → run ZSF_DEVTOOL with `P_MODE=S`, `P_FORM=ZSF_STYLE_DEMO` (formats are coded
   in method `create_style`; add `para( … )` / `chr( … )` lines there for new ones).
3. Output devices: `SELECT padest, patype FROM tsp03`. Use a Unicode device: `PDFUC` (e.g. LOPL) for PDF,
   `SWINCF` (e.g. LOCL) for preview. Non-Unicode devices print Vietnamese letters as `#`.
4. Node templates: `sfgen.js` copies its nodes from SAP's standard form `SF_EXAMPLE_01`, exported from the user's
   own system once per machine (the skill ships no SAP content). Look for `<TEMPLATE>` =
   `%USERPROFILE%/.sap-smartform/sf_example_01.xml` (`~/.sap-smartform/…` elsewhere); missing → export it (no form is
   changed; a temporary report runs in $TMP, so a read-only system refuses it): `SAP(system=…, action="system", params={"type":"smartform", "form":"SF_EXAMPLE_01",
   "export_file":"<TEMPLATE>"})` (create the folder first). The XML is written by the server; it does not pass
   through the chat. A system without `SF_EXAMPLE_01` (it ships with every SAP system that has Smart Forms): tell the user
   and ask for another system to export it from.

## Steps for one form

1. **Analyse the sample.** List windows with position/size in cm (A4 = 21 × 29.7), borders (colour, pt, sides), grey
   shading; tables (columns, widths, header rows, loop row, footer rows, border colour, cell fill colours); data fields
   → interface parameters; computed values (totals, amount in words, dates, weekday); fonts, sizes, colours, alignment.
   If the sample is a real company's document, keep the layout but use fictitious names, tax ids and logos.
2. **Write the spec** `build_<form>.js` next to the user's project files: copy an example (they load the scripts from
   `<SKILL>/scripts` through the environment variable `SF_SCRIPTS`: run them as `SF_SCRIPTS=<SKILL>/scripts node build_<form>.js …`, so they work from any folder). Plan heights
   before writing (see Pitfalls). Spec reference below.
3. **Generate:** `node build_<form>.js <TEMPLATE> <out>.xml`. With `spec.sample` and
   `writeOutputs(spec, xml, out)` this also writes `<out>.data.txt` (sample values for mode R) and
   `<form>_drv.prog.abap` (driver). Optional check: `node <SKILL>/scripts/outline.js <out>.xml`.
4. **Upload, generate, run – one ADT call** (default):
   `SAP(system=…, action="system", params={"type":"smartform", "form":"<name>", "xml_file":"<out>.xml",
   "data_file":"<out>.data.txt", "pdf_file":"<new>.pdf"})`. Optional `package` (a local package, default `$TMP`) and
   `dest` (default LOPL). The files are read and written by the server on this machine; nothing passes through the
   chat. The answer says `stored and generated: /1BCDWB/SF…` and `Ran: N page(s), PDF … written`; more pages than
   planned means the main window overflowed. Errors come back as text: XML parse errors with line and column,
   "Generation failed …" (then `SMARTFORMS` → Check in SAP GUI lists every error), data-file errors (unknown or missing
   mandatory parameters, conversion errors; the form is not called then). Without `xml_file` it only runs the form;
   without `pdf_file` it only uploads and generates. A form that already exists in another package is left alone.
   Measured on ZSF_JP_INVOICE: 3 tool calls / 27 s against 16 calls / 64 s through SAP GUI, same PDF.

   **SAP GUI route** (fallback, and for the print preview of CJK text) – one F8 (sap-gui): `sap_connect_existing(system=…)` → `sap_execute_transaction("SE38")` →
   `sap_set_field("wnd[0]/usr/ctxtRS38M-PROGRAMM","ZSF_DEVTOOL")` → F8 → `sap_set_batch_fields` with
   `txtP_MODE=R`, `txtP_FORM=<name>`, `txtP_FILE=<out>.xml`, `txtP_DATA=<out>.data.txt`, `txtP_PDF=<new>.pdf`,
   `txtP_PREV=X` (preview, for CJK) and, only to change the default LOPL, `txtP_DEST` → F8.
   First upload shows "Create Object Directory Entry" prefilled with `$TMP` → `sap_handle_popup(press, "Local Object")`.
   With `P_PREV=X` the preview opens: `sap_screenshot(save_path=…, inline=False)` if needed → F3 → `sap_read_list()`.
   The list must show `Generated OK. Function module: /1BCDWB/SF…` and `PDF written: … N page(s)`; more pages than
   planned means the main window overflowed. The run checks the data file against the form interface (unknown or
   missing mandatory parameters, conversion errors) and does not call the form then.
   Mode `I` (upload and generate only) still exists. `P_FILE` empty in mode `R` = run the form as it is.
   On "Generation failed": `SMARTFORMS` → form name → Display (`btnF7`) → Check (`tbar[1]/btn[28]`) → read the error
   grid `wnd[0]/shellcont[2]/shell` with `sap_read_table`; fix the spec; repeat from step 3.
5. **Verify:** Read the PDF (one read per iteration) and check layout, accents and numbers against the sample;
   recompute totals yourself. LOPL PDFs lack CJK glyphs without CJK fonts (SE73): check Japanese on the screenshot.
6. **Fix and repeat** steps 2–5.
7. **Driver, once at the end** (asp-abap): `SAP(action="create", target="PROGRAM", params={program_name, package_name,
   description, source})` with the generated `<form>_drv.prog.abap`; for an existing driver use `edit` with the full
   source. `SAP(action="system", params={type:"deploy_from_file", …})` currently works as a syntax check only because
   of an asp-abap bug (it reports syntax errors, then fails with 423 on write); once that bug is fixed it really
   writes to SAP, so use it for checking only on objects you mean to overwrite. Return SAP to `/n` and `sap_disconnect` at the end if SAP GUI was used.
8. **Clean up test forms**: `SAP(action="system", params={"type":"smartform", "form":"<name>", "delete":true})`
   deletes the form and its function module, only from the given local package (default `$TMP`).

## Spec reference (`buildForm(spec, loadTemplates(exampleXml))`)

```js
{
  name: 'ZSF_X', caption: '≤30 chars', style: 'ZSF_STYLE_DEMO', pageFormat: 'DINA4',
  orientation: 'L',               // optional: landscape (A4 = 29.7 × 21 cm); default portrait
  params: [['IV_NAME', 'TDLINE'], ['IV_DATE', 'DATUM'], ['IV_QTY', 'INT4', 1 /*optional*/], ['IT_ITEMS', 'STRING_TABLE']],
  gtypes: `TYPES ...`,            // ABAP lines: local types (tables need a structure + table type)
  gdata: [['GT_ITEMS', 'TT_ITEM'], ['GS_ITEM', 'TY_ITEM'], ['GV_TOTAL', 'STRING']],
  gcoding: `...`,                 // initialization; all params are inputs, all gdata outputs (set automatically)
  fcoding: FMT_SO + DOC_SO_VN,    // FORM routines
  sample: { IV_NAME: 'Lê Văn B', IV_DATE: '20261201', IT_ITEMS: ['a|b|1', 'c|d|2'] },  // mode R data + driver
                                  // (mandatory params required; tables only as STRING_TABLE in the driver)
  windows: [{
    name: 'MAIN', main: true,     // exactly one main window; others are secondary
    left: 1.3, top: 9.6, width: 18.4, height: 6.5,              // cm
    border: { color: [192,0,0], pt: 1, sides: ['TOP','BOTTOM'] }, // optional, default all sides
    shade: 10,                                                   // optional grey %
    content: [
      { text: [['V1', 'Label: <B>&IV_NAME&</>'], ['V8', 'small italic line']] },   // [paragraph, line]
      { table: {
          name: 'ITEMS', tab: 'GT_ITEMS', wa: 'GS_ITEMS', width: 18.4, useBorder: true,
          lines: { L6: { widths: [1.2,7.4,2.2,1.8,2.8,3.0], border: { color: [192,0,0], tw: 10 },
                         fill: [null, [250,218,208], null, null, null, null],     // tw: twips, 20 = 1 pt
                         omit: { 1: 'ALL', 6: ['BOTTOM'] } } },  // optional: per-cell sides without a line
          header: [{ lt: 'L6', cells: [[['V6','STT']], [['V6','Name']], /* one cell per column */ ] }],
          body:   [{ lt: 'L6', cells: [[['V7','&GS_ITEMS-STT&']], /* ... */ ] }],
          footer: [{ lt: 'L2', cells: [/* a line type with fewer, wider columns merges cells */] }],
      } },
    ],
  }],
}
```

- A table always loops over `tab`. For a one-row block (summary boxes, a shaded bar) loop over a one-line table
  (`APPEND INITIAL LINE TO gt_one`).
- Item lists come in as `STRING_TABLE` lines `a|b|c`; `SPLIT` them in `gcoding`. No DDIC objects needed.
- Format numbers and dates into STRING fields in `gcoding` (`PERFORM fmt_so USING v '.' CHANGING s`), so the output
  does not depend on the user's decimal settings.
- Texts: `&FIELD&` symbols, char formats `<B>…</>`, `<R>` red bold, `<RN>` red normal, `<L>` large bold, `<BL>` blue,
  `<S>` small, `<I>` italic, `<W>` white, `<QR>…</>` QR code, `<BC>…</>` Code 128. `&SFSY-PAGE&` / `&SFSY-FORMPAGES&` page numbers.
- Style ZSF_STYLE_DEMO paragraphs: V1 text 11pt Times, V2 title 19pt red bold centred, V3 12pt bold centred,
  V4 italic centred, V5 right, V6 table head red bold centred, V7 centred, V8 8.5pt italic centred, V9 red bold centred;
  J1 JP 9pt Mincho, J2 JP title 16pt bold, J3 centred, J4 12pt bold right, J5 7pt, J6 7pt centred, J7 right,
  J8 10pt bold centred. Table cells with 1 mm left/right padding (text off the borders): VL / VR (Times 11pt
  left / right), JL / JR (Mincho 9pt left / right). Also SF_STYLE_01's AS, C, TB, TH.
- Conditional colour: a symbol's value cannot carry format tags. Compute two fields and print both, only one of them
  filled: `<RN>&X-NEG&</>&X-POS&` (negative amounts red, zero/positive black).

## Pitfalls (each cost time before)

- A window whose only content is blank is not printed: a frame-only window needs `<W>.</>`.
- One long line in a ≥16 pt paragraph that wraps overlaps the next line: shorten it or use a smaller format.
- QR codes print large (≈3 cm for ~30 chars): keep the content short, reserve ~3.3 × 3.1 cm.
- Reusing nodes from the example: drop `sf:COND` (print conditions) and old field references, or generation fails.
- CJK in PDF needs CJK fonts for PDF in SE73 (Basis); without them the PDF lacks the Japanese glyphs, but the SAP GUI
  preview shows them on both LOCL and LOPL, so `P_PREV=X` + `sap_screenshot` in the same run is enough to check.
- Heights: a table row with a 9 pt font is about 0.55 cm, 11 pt about 0.6 cm; a text line about 0.42 cm (6 LPI).
  A secondary window that is too low silently cuts off its last lines, so size windows from the line count plus
  ~0.1 cm. A main window that overflows moves the rest to page 2: the run lists `N page(s)` and the preview title
  shows `Page 1 of 2`.
- asp-abap: `deploy_from_file` fails with 423 "not locked" (use `edit` with full `source`); `RUN_REPORT` needs
  ZADT_VSP (the `smartform` command does not); unit tests with RISK LEVEL DANGEROUS may be blocked – do not
  relabel tests to get around a system limit.
- `gui_download` fails if the target PDF is open/locked: write to a new file name.
- The SAP GUI user and the ADT user may differ; objects then belong to the GUI user.

## Debugging a form

When a value, a line or a window of a form is wrong or missing, or the user asks to debug a Smart Form, run it under
the debugger with its sample data (a server whose `debug` help lists `smartform`):
`SAP(system=…, action="debug", target="RUN", params={"smartform":"<name>", "data_file":"<out>.data.txt"})`.
It stops at the end of the initialization, where every computed value can be read. `GET_VARIABLES`, then
`STEP` `stepRunToLine` into the include /1BCDWB/LSF<number>F01 (`%WI<n>` = a window, `%EV<n>` = a table's rows);
`SFSY-WINDOWNAME` says which window is being printed. `DETACH` ends it and writes the PDF of that same run: read
the PDF and compare it with the values. Always finish with `DETACH`.

## Keeping it cheap

Start each new form in a fresh session with this skill, use the example specs instead of re-reading SAP source,
use the `smartform` command (one call per iteration) rather than SAP GUI, and check outputs with one PDF read per
iteration.
Measured: ZSF_JP_INVOICE in a fresh session (before mode R) took 26 model calls, 34k output tokens, 3.4M input
tokens (97% cache reads), 8 min,
one fix iteration; about half of the calls were SAP GUI steps. Mode R measured on the same form: upload +
driver + run went from 9 calls / 0.50 USD to 3 calls (driver generated, written to SAP once at the end); a fix
iteration saves one call. Expected for a new form: ~21 calls (USD figures here are the test session's estimates, not measured bills). The fixed context
(~72k tokens of system prompt and tool schemas per call) and writing the spec stay the main costs.
