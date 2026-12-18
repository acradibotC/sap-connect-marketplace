// sfgen: build SAP Smart Form XML from a compact spec, using node templates taken from SF_EXAMPLE_01 (exported from the user's own system).
// The example XML (exported with ZSF_DEVTOOL mode E) supplies the exact node shapes SAP expects.
const fs = require('fs');
const { parse, serialize, E, child, all, txt } = require('./xdom');
const clone = el => JSON.parse(JSON.stringify(el));

function loadTemplates(exampleXml) {
  const ex = parse(fs.readFileSync(exampleXml, 'utf8'));
  const strip = (el, names) => { el.children = el.children.filter(c => !names.has(c.name)); el.children.forEach(c => strip(c, names)); };
  strip(ex, new Set(['T_CAPTION', 'T_TEXT']));
  const objOf = n => { const o = child(n, 'sf:OBJ'); return o && o.children[0]; };
  const iname = n => { const o = objOf(n); const nm = o && child(o, 'NAME'); return nm ? txt(nm, 'INAME') : undefined; };
  const find = (name, type) => all(ex, e => e.name === 'sf:NODE' && iname(e) === name && (!type || txt(e, 'NODETYPE') === type))[0];
  const noIds = el => { delete el.attrs.ID; el.children.forEach(noIds); return el; };
  const t = name => noIds(clone(find(...name)));
  return {
    ex,
    page: t(['FIRST', 'PA']),
    window: t(['ADDRESS', 'WI']),
    borderOA: noIds(clone(child(find('MYSAPCOM', 'WI'), 'sf:OUTATTR'))),
    text: t(['GREETINGS', 'TI']),
    table: t(['TABLE', 'SE']),
    evHead: t(['%EVENT2', 'EV']),
    evBody: t(['%EVENT4', 'EV']),
    evFoot: t(['%EVENT5', 'EV']),
    row: t(['TABLE_HEADER', 'SE']),
    cell: t(['HEADER_CELL_1', 'SE']),
    code: t(['SUMS', 'CO']),
  };
}

function buildForm(spec, T) {
  let oa = 300, nodeNo = 0;
  const objOf = n => child(n, 'sf:OBJ').children[0];
  const setF = (el, name, value) => {
    if (value === null) { el.children = el.children.filter(x => x.name !== name); return; }
    let c = child(el, name);
    if (!c) { c = E(name); el.children.push(c); }
    c.children = []; c.text = String(value);
  };
  const setName = (n, name, caption) => {
    const o = objOf(n);
    child(o, 'NAME').children = [E('INAME', name)];
    if (caption !== undefined) setF(o, 'CAPTION', caption.slice(0, 30));
  };
  const setSucc = (n, kids) => {
    let s = child(n, 'sf:SUCC');
    if (!s) { s = E('sf:SUCC'); n.children.push(s); }
    s.children = kids.map(k => E('sf:item', k));
  };
  const renameOA = n => {
    for (const o of all(n, e => e.name === 'sf:OUTATTR' && child(e, 'NAME'))) child(o, 'NAME').children = [E('INAME', '%OUTATTRIB' + (oa++))];
  };
  const uniq = p => `${p}_${++nodeNo}`;
  const rgb = c => [E('RED', String(c[0]).padStart(3, '0')), E('GREEN', String(c[1]).padStart(3, '0')), E('BLUE', String(c[2]).padStart(3, '0'))];

  // ---- text node ----
  function textNode(lines, name) {
    const n = clone(T.text);
    setName(n, name || uniq('T'), name || 'Text');
    const o = objOf(n);
    setF(o, 'STYLE_NAME', null);
    child(o, 'TEXT') || o.children.push(E('TEXT'));
    child(o, 'TEXT').children = lines.map(([f, l]) => E('item', f ? E('TDFORMAT', f) : null, l ? E('TDLINE', l) : null));
    return n;
  }

  // ---- code node ----
  function codeNode(code, inputs, outputs, name) {
    const n = clone(T.code);
    setName(n, name || uniq('CODE'), 'Program lines');
    const o = objOf(n);
    child(o, 'PLIST').children = [...inputs.map(i => E('item', E('OPD', i), E('OUTIN', 'I'))), ...outputs.map(i => E('item', E('OPD', i), E('OUTIN', 'O')))];
    child(o, 'CODE').children = code.replace(/^\n/, '').split('\n').map(l => E('item', l));
    setSucc(n, []);
    return n;
  }

  // ---- table node ----
  // tbl: {name, tab, wa, width, lines: {LT: {widths:[cm], border:{color,tw}, fill:[rgb|null per col]}},
  //       header:[row], body:[row], footer:[row]}; row: {lt, cells:[ [[fmt,line],..] | {text, nodes} ]}
  function tableNode(tbl) {
    const n = clone(T.table);
    setName(n, tbl.name || uniq('TABLE'), tbl.caption || 'Table');
    const o = objOf(n);
    setF(o, 'TABNAME', tbl.tab);
    setF(o, 'TABHEADER', tbl.wa);
    setF(o, 'WIDTH', tbl.width.toFixed(2));
    setF(o, 'USEBORDER', tbl.useBorder === false ? null : 'X');
    const names = Object.keys(tbl.lines);
    child(o, 'DYNLINES').children = names.map((ln, i) => E('item', E('NAME', ln), i === 0 ? E('DEFAULTVAL', 'X') : null, E('SHADING', '000')));
    const cells = [];
    for (const ln of names) {
      const L = tbl.lines[ln];
      L.widths.forEach((w, i) => {
        const b = L.border || { color: [0, 0, 0], tw: 0 };
        const fill = L.fill && L.fill[i];
        const side = (thick) => [thick, 'TW'];
        const used = b.tw > 0 ? E('USED', 'X') : null;
        // per-cell override: lines.LT.omit = { <column 1-based>: 'ALL' | ['LEFT','TOP','RIGHT','BOTTOM'] }
        const om = L.omit && L.omit[i + 1];
        const omitted = om === 'ALL' ? ['LEFT', 'TOP', 'RIGHT', 'BOTTOM'] : (om || []);
        const th = s => (omitted.includes(s) ? 0 : b.tw).toFixed(2);
        cells.push(E('item', E('NAME', ln), E('COLUMNNR', String(i + 1).padStart(3, '0')), E('CWIDTH', w.toFixed(2)), E('U_CWIDTH', 'CM'), E('SHADING', '000'),
          E('BORDERS', E('item', E('IDX', '001'), E('INTENSITY', fill ? '100' : '000'),
            E('LLEFT', th('LEFT')), E('LLEFT_U', 'TW'), E('LTOP', th('TOP')), E('LTOP_U', 'TW'),
            E('LRIGHT', th('RIGHT')), E('LRIGHT_U', 'TW'), E('LBOTTOM', th('BOTTOM')), E('LBOTTOM_U', 'TW'),
            E('FILLCOLOR', ...rgb(fill || [0, 0, 0]), fill ? E('USED', 'X') : null),
            E('CLEFT', ...rgb(b.color), used), E('CTOP', ...rgb(b.color), used ? clone(used) : null),
            E('CRIGHT', ...rgb(b.color), used ? clone(used) : null), E('CBOTTOM', ...rgb(b.color), used ? clone(used) : null)))));
      });
    }
    child(o, 'CELLS').children = cells;

    const mkRow = (r) => {
      const rn = clone(T.row);
      setName(rn, uniq('ROW'), 'Row');
      setF(child(child(rn, 'sf:OUTATTR'), 'sf:OUTATTR'), 'T_LINETYPE', r.lt);
      setSucc(rn, r.cells.map(c => {
        const cn = clone(T.cell);
        setName(cn, uniq('CELL'), 'Cell');
        const kids = Array.isArray(c) ? [textNode(c)] : c.nodes;
        setSucc(cn, kids);
        return cn;
      }));
      renameOA(rn);
      return rn;
    };
    const ev = (tpl, rows) => { const e = clone(tpl); setName(e, '%EVENT' + (++nodeNo), 'Event'); setSucc(e, rows.map(mkRow)); return e; };
    const events = [];
    if (tbl.header && tbl.header.length) events.push(ev(T.evHead, tbl.header));
    events.push(ev(T.evBody, tbl.body));
    if (tbl.footer && tbl.footer.length) events.push(ev(T.evFoot, tbl.footer));
    setF(o, 'OTABHEADER', tbl.header && tbl.header.length ? 'A' : null);
    setF(o, 'OTABFOOTER', tbl.footer && tbl.footer.length ? 'E' : null);
    setSucc(n, events);
    return n;
  }

  function contentNode(c) {
    if (c.text) return textNode(c.text, c.name);
    if (c.table) return tableNode(c.table);
    if (c.code) return codeNode(c.code, c.inputs || [], c.outputs || [], c.name);
    throw new Error('unknown content ' + JSON.stringify(c).slice(0, 80));
  }

  // ---- window ----
  function windowNode(w) {
    const n = clone(T.window);
    const o = objOf(n);
    child(o, 'NAME').children = [E('INAME', w.name)];
    setF(o, 'CAPTION', (w.caption || w.name).slice(0, 30));
    setF(o, 'WTYPE', w.main ? 'M' : 'T');
    const rc = child(o, 'sf:PROC_CTRL').children[0];
    setSucc(rc, (w.content || []).map(contentNode));
    // output attributes: geometry, border, shading
    const oaEl = child(child(n, 'sf:OUTATTR'), 'sf:OUTATTR');
    child(oaEl, 'NAME').children = [E('INAME', '%OUTATTRIB' + (oa++))];
    setF(oaEl, 'CAPTION', 'Output options');
    for (const [k, v] of [['WLEFT', w.left], ['WTOP', w.top], ['WWIDTH', w.width], ['WHEIGHT', w.height]]) {
      setF(oaEl, k, v.toFixed(2)); setF(oaEl, 'U_' + k, 'CM');
    }
    setF(oaEl, 'WSHADING', w.shade ? String(w.shade).padStart(3, '0') : null);
    setF(oaEl, 'BORDER', null);
    if (w.border) {
      const border = clone(child(child(T.borderOA, 'sf:OUTATTR'), 'BORDER'));
      const sides = w.border.sides || ['LEFT', 'TOP', 'RIGHT', 'BOTTOM'];
      border.children = [];
      for (const s of sides) {
        border.children.push(E(s + 'LINE', 'X'));
        border.children.push(E(s + 'ATTR', E('THICKNESS', (w.border.pt || 1).toFixed(2)), E('THICKNESSU', 'PT'),
          E('DISTANCE', (w.border.dist || 0).toFixed(2)), E('DISTANCEU', 'CM'),
          E('COLOR', ...rgb(w.border.color || [0, 0, 0]), E('TRANS', '000'))));
      }
      oaEl.children.push(border);
    }
    return n;
  }

  // ---- assemble ----
  const doc = clone(T.ex);
  const today = new Date().toISOString().slice(0, 10), now = new Date().toTimeString().slice(0, 8);
  const hdr = child(doc, 'HEADER');
  setF(hdr, 'FORMNAME', spec.name); setF(hdr, 'CAPTION', spec.caption.slice(0, 30));
  setF(hdr, 'MASTERLANG', 'E'); setF(hdr, 'DEVCLASS', '$TMP');
  for (const f of ['FIRSTDATE', 'LASTDATE']) setF(hdr, f, today);
  for (const f of ['FIRSTTIME', 'LASTTIME']) setF(hdr, f, now);
  doc.attrs['sf:language'] = 'EN';

  const itf = child(doc, 'INTERFACE');
  itf.children = itf.children.filter(i => txt(i, 'STANDARD'));
  for (const [name, type, opt] of spec.params)
    itf.children.push(E('item', E('IOTYPE', 'I'), E('NAME', name), E('TYPING', 'TYPE'), E('TYPENAME', type), opt ? E('OPTIONAL', 'X') : null, E('BYVALUE', 'X')));

  const lines = s => s.replace(/^\n/, '').split('\n').map(l => E('item', l));
  child(doc, 'GTYPES').children = lines(spec.gtypes || '');
  child(doc, 'GDATA').children = spec.gdata.map(([n, t]) => E('item', E('NAME', n), E('TYPING', 'TYPE'), E('TYPENAME', t)));
  child(doc, 'GCODING').children = lines(spec.gcoding || '');
  child(doc, 'FCODING').children = lines(spec.fcoding || '');
  let gpl = child(doc, 'GPLIST');
  if (!gpl) { gpl = E('GPLIST'); doc.children.splice(doc.children.indexOf(child(doc, 'GCODING')), 0, gpl); }
  gpl.children = [...spec.params.map(p => E('item', E('OPD', p[0]), E('OUTIN', 'I'))), ...spec.gdata.map(g => E('item', E('OPD', g[0]), E('OUTIN', 'O')))];

  const vh = child(child(doc, 'sf:VARHEADER'), 'sf:item');
  setF(vh, 'STDSTYLE', spec.style);
  setF(vh, 'PAGEFORMAT', spec.pageFormat || 'DINA4');
  const rp = child(vh, 'sf:PAGETREE').children[0];
  const page = clone(T.page);
  setName(page, 'PAGE1', 'Page');
  const po = objOf(page);
  child(po, 'NEXTPAGE').children = [E('INAME', 'PAGE1')];
  setF(po, 'PAGEORTN', spec.orientation === 'L' ? 'L' : 'P');   // 'L' = landscape (A4: 29.7 × 21 cm)
  setSucc(page, spec.windows.map(windowNode));
  setSucc(rp, [page]);

  return '<?xml version="1.0" encoding="utf-16"?>' + serialize(doc);
}

// ---- sample data and driver from spec.sample ----
// spec.sample: { PARAM: 'value' | ['row', ...] }. Dates as 'YYYYMMDD', numbers as plain digits.
function sampleRows(spec) {
  const smp = spec.sample || {};
  const known = new Set(spec.params.map(p => p[0]));
  for (const k of Object.keys(smp)) if (!known.has(k)) throw new Error(`sample: ${k} is not a parameter`);
  for (const [n, , opt] of spec.params) if (!opt && smp[n] === undefined) throw new Error(`sample: missing mandatory ${n}`);
  return spec.params.filter(p => smp[p[0]] !== undefined).map(([n, t]) => [n, t, smp[n]]);
}

// Data file for ZSF_DEVTOOL mode R: "PARAM=value", a table parameter once per row.
function sampleData(spec) {
  const out = [`# sample data for ${spec.name} (ZSF_DEVTOOL P_MODE=R, P_DATA)`];
  for (const [n, , v] of sampleRows(spec)) {
    for (const x of (Array.isArray(v) ? v : [v])) {
      if (/[\r\n]/.test(String(x))) throw new Error(`sample: ${n} contains a line break`);
      out.push(`${n}=${x}`);
    }
  }
  return out.join('\n') + '\n';
}

// Driver report calling the form with the sample values (PDF via getotf, optional preview).
function driverSource(spec, prog) {
  prog = (prog || spec.name + '_DRV').toLowerCase();
  const lit = v => '`' + String(v).replace(/`/g, '``') + '`';
  const rows = sampleRows(spec);
  const tabs = [], args = [];
  for (const [n, t, v] of rows) {
    if (Array.isArray(v)) {
      if (t !== 'STRING_TABLE') throw new Error(`driver: table parameter ${n} must be STRING_TABLE`);
      tabs.push(`  DATA(lt_${n.toLowerCase()}) = VALUE string_table(`, ...v.map(x => `    ( ${lit(x)} )`), '  ).');
      args.push([n, `lt_${n.toLowerCase()}`]);
    } else {
      args.push([n, `CONV ${t.toLowerCase()}( ${lit(v)} )`]);
    }
  }
  const w = Math.max(18, ...args.map(a => a[0].length));
  const pad = n => n.toLowerCase().padEnd(w);
  return `REPORT ${prog}.
" Driver for Smart Form ${spec.name}, generated by sfgen.driverSource from the form spec.
" Sample values only.

PARAMETERS: p_prev AS CHECKBOX DEFAULT 'X',
            p_pdf  TYPE string LOWER CASE,
            p_dest TYPE rspopname DEFAULT 'LOPL'.

DATA: gs_ctrl TYPE ssfctrlop,
      gs_opt  TYPE ssfcompop,
      gs_job  TYPE ssfcrescl.

FORM call_form USING p_fm TYPE rs38l_fnam.
${tabs.join('\n')}
  CALL FUNCTION p_fm
    EXPORTING
      ${pad('control_parameters')} = gs_ctrl
      ${pad('output_options')} = gs_opt
      ${pad('user_settings')} = abap_false
${args.map(([n, e]) => `      ${pad(n)} = ${e}`).join('\n')}
    IMPORTING
      ${pad('job_output_info')} = gs_job
    EXCEPTIONS
      ${pad('OTHERS')} = 1.
ENDFORM.

START-OF-SELECTION.
  DATA lv_fm TYPE rs38l_fnam.
  CALL FUNCTION 'SSF_FUNCTION_MODULE_NAME'
    EXPORTING  formname = '${spec.name}'
    IMPORTING  fm_name  = lv_fm
    EXCEPTIONS OTHERS   = 1.
  IF sy-subrc <> 0.
    WRITE: / 'Smart Form ${spec.name} not found or not active'.
    RETURN.
  ENDIF.
  gs_opt-tddest     = p_dest.
  gs_opt-tdnoprint  = abap_true.
  gs_ctrl-no_dialog = abap_true.

  DO 2 TIMES.
    DATA(lv_pass) = sy-index.
    IF lv_pass = 1.
      CHECK p_pdf IS NOT INITIAL.
      gs_ctrl-getotf = abap_true. gs_ctrl-preview = abap_false.
    ELSE.
      CHECK p_prev = abap_true.
      gs_ctrl-getotf = abap_false. gs_ctrl-preview = abap_true.
    ENDIF.
    CLEAR gs_job.
    PERFORM call_form USING lv_fm.
    IF sy-subrc <> 0.
      MESSAGE ID sy-msgid TYPE 'S' NUMBER sy-msgno WITH sy-msgv1 sy-msgv2 sy-msgv3 sy-msgv4 INTO DATA(lv_msg).
      WRITE: / |${spec.name} call failed: { lv_msg }|.
      RETURN.
    ENDIF.
    IF lv_pass = 1.
      DATA: lv_pdf   TYPE xstring,
            lv_size  TYPE i,
            lt_lines TYPE STANDARD TABLE OF tline.
      CALL FUNCTION 'CONVERT_OTF'
        EXPORTING  format       = 'PDF'
        IMPORTING  bin_filesize = lv_size
                   bin_file     = lv_pdf
        TABLES     otf          = gs_job-otfdata
                   lines        = lt_lines
        EXCEPTIONS OTHERS       = 1.
      IF sy-subrc <> 0.
        WRITE: / 'CONVERT_OTF failed'.
        RETURN.
      ENDIF.
      DATA(lt_bin) = cl_bcs_convert=>xstring_to_solix( lv_pdf ).
      cl_gui_frontend_services=>gui_download( EXPORTING bin_filesize = lv_size
                                                        filename     = p_pdf
                                                        filetype     = 'BIN'
                                              CHANGING  data_tab     = lt_bin
                                              EXCEPTIONS OTHERS = 1 ).
      IF sy-subrc = 0.
        WRITE: / |PDF written: { p_pdf } ({ lv_size } bytes), device { p_dest }|.
      ELSE.
        WRITE: / 'PDF download failed:', p_pdf.
      ENDIF.
    ENDIF.
  ENDDO.
`;
}

// Write <out>.xml, plus <out>.data.txt and <form>_drv.prog.abap (next to it) when the spec has a sample.
function writeOutputs(spec, xml, out) {
  const path = require('path');
  fs.writeFileSync(out, xml);
  const done = [out];
  if (spec.sample) {
    const data = out.replace(/\.xml$/i, '') + '.data.txt';
    const drv = path.join(path.dirname(out), spec.name.toLowerCase() + '_drv.prog.abap');
    fs.writeFileSync(data, sampleData(spec));
    fs.writeFileSync(drv, driverSource(spec));
    done.push(data, drv);
  }
  console.log(`${spec.name}: ${xml.length} chars -> ${done.join(', ')}`);
}

module.exports = { loadTemplates, buildForm, sampleData, driverSource, writeOutputs };
