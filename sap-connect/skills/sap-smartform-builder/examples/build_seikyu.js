// ZSF_JP_SEIKYU: Japanese billing statement (請求書) laid out like a postcard-style bill.
// Fictitious issuer and customer; no real company name, seal or logo.
// usage: node build_seikyu.js <sf_example_01.xml exported from your SAP system> <out.xml>
const fs = require('fs');
// The skill's scripts: SF_SCRIPTS when set (a copy of this file elsewhere), else ../scripts next to it.
const SK = process.env.SF_SCRIPTS || require('path').join(__dirname, '..', 'scripts');
const { loadTemplates, buildForm } = require(SK + '/sfgen');
const { FMT_SO } = require(SK + '/abap_snippets');
const [EX, OUT] = process.argv.slice(2);

const BLUE = [30, 80, 160];
const HEAD_BLUE = [222, 230, 244];
const HEAD_PINK = [250, 218, 208];
const BAR_GREY = [214, 219, 230];

const spec = {
  name: 'ZSF_JP_SEIKYU',
  caption: 'JP billing statement (demo)',
  style: 'ZSF_STYLE_DEMO',
  params: [
    ['IV_ZIP', 'TDLINE'], ['IV_ADDR1', 'TDLINE'], ['IV_ADDR2', 'TDLINE', 1], ['IV_NAME', 'TDLINE'],
    ['IV_BARCODE', 'TDLINE', 1],
    ['IV_ISSUER', 'TDLINE'], ['IV_ISSUER_ZIP', 'TDLINE'], ['IV_ISSUER_ADDR', 'TDLINE'],
    ['IV_ISSUE_DATE', 'DATUM'], ['IV_TEL', 'TDLINE'], ['IV_REFUND', 'TDLINE', 1], ['IV_REFUND_ADDR', 'TDLINE', 1],
    ['IV_CUSTNO', 'TDLINE'], ['IV_MONTH', 'DATUM'], ['IV_DUE', 'DATUM'], ['IV_SERVICE', 'TDLINE', 1],
    // breakdown lines "label|amount" and free notice lines
    ['IT_DETAIL', 'STRING_TABLE'], ['IT_NOTE', 'STRING_TABLE', 1],
  ],
  gtypes: `
TYPES ty_yen TYPE p LENGTH 15 DECIMALS 0.
TYPES: BEGIN OF ty_one,
         x TYPE c LENGTH 1,
       END OF ty_one.
TYPES tt_one TYPE STANDARD TABLE OF ty_one WITH DEFAULT KEY.
TYPES: BEGIN OF ty_det,
         label  TYPE string,
         amount TYPE string,
       END OF ty_det.
TYPES tt_det TYPE STANDARD TABLE OF ty_det WITH DEFAULT KEY.
TYPES: BEGIN OF ty_note,
         txt TYPE string,
       END OF ty_note.
TYPES tt_note TYPE STANDARD TABLE OF ty_note WITH DEFAULT KEY.`,
  gdata: [
    ['GT_ONE', 'TT_ONE'], ['GS_ONE', 'TY_ONE'], ['GT_DET', 'TT_DET'], ['GS_DET', 'TY_DET'],
    ['GT_NOTE', 'TT_NOTE'], ['GS_NOTE', 'TY_NOTE'], ['GV_TOTAL', 'TY_YEN'], ['GV_S_TOTAL', 'STRING'],
    ['GV_S_ISSUE', 'STRING'], ['GV_S_MONTH', 'STRING'], ['GV_S_DUE', 'STRING'],
  ],
  gcoding: `
* Breakdown lines "label|amount" -> table and total; Japanese date strings
DATA: lv_line TYPE string,
      lv_lab  TYPE string,
      lv_amt  TYPE string,
      lv_n    TYPE ty_yen,
      lv_wd   TYPE i,
      lv_wdt  TYPE string,
      lt_wd   TYPE STANDARD TABLE OF string WITH DEFAULT KEY.
CLEAR: gt_one, gt_det, gt_note, gv_total.
APPEND INITIAL LINE TO gt_one.
LOOP AT it_detail INTO lv_line.
  CLEAR: lv_lab, lv_amt.
  SPLIT lv_line AT '|' INTO lv_lab lv_amt.
  lv_n = lv_amt.
  gv_total = gv_total + lv_n.
  CLEAR gs_det.
  gs_det-label = lv_lab.
  PERFORM fmt_so USING lv_n ',' CHANGING gs_det-amount.
  APPEND gs_det TO gt_det.
ENDLOOP.
LOOP AT it_note INTO lv_line.
  gs_note-txt = lv_line.
  APPEND gs_note TO gt_note.
ENDLOOP.
PERFORM fmt_so USING gv_total ',' CHANGING gv_s_total.
lt_wd = VALUE #( ( |月| ) ( |火| ) ( |水| ) ( |木| ) ( |金| ) ( |土| ) ( |日| ) ).
lv_wd = ( iv_due - CONV d( '19000101' ) ) MOD 7.
READ TABLE lt_wd INTO lv_wdt INDEX lv_wd + 1.
gv_s_due   = |{ iv_due(4) }年 { CONV i( iv_due+4(2) ) }月 { CONV i( iv_due+6(2) ) }日（{ lv_wdt }）|.
gv_s_month = |{ iv_month(4) }年 { CONV i( iv_month+4(2) ) }月ご請求分|.
gv_s_issue = |{ iv_issue_date(4) }年 { CONV i( iv_issue_date+4(2) ) }月 { CONV i( iv_issue_date+6(2) ) }日発行|.`,
  fcoding: FMT_SO,
  windows: [
    { name: 'TITLE', caption: 'Title bar', left: 1.0, top: 1.0, width: 9.6, height: 0.9, shade: 15,
      content: [{ text: [['J2', '請求書']] }] },
    { name: 'ADDRESS', caption: 'Recipient address', left: 1.3, top: 2.1, width: 7.2, height: 2.7,
      content: [{ text: [['J1', '〒&IV_ZIP&'], ['J1', '&IV_ADDR1&'], ['J1', '&IV_ADDR2&'], ['J1', ''], ['J1', '<L>&IV_NAME&　様</>']] }] },
    { name: 'POSTMARK', caption: 'Postal mark', left: 8.7, top: 2.1, width: 1.9, height: 0.6,
      border: { color: [0, 0, 0], pt: 0.5 }, content: [{ text: [['J6', '郵便区内特別']] }] },
    { name: 'BARCODE', caption: 'Customer barcode', left: 1.3, top: 5.0, width: 8.8, height: 1.6,
      content: [{ text: [['J3', '<BC>&IV_BARCODE&</>'], ['J6', '&IV_BARCODE&']] }] },
    { name: 'ISSUER', caption: 'Issuer', left: 12.3, top: 1.0, width: 7.7, height: 1.7,
      content: [{ text: [['J4', '&IV_ISSUER&'], ['J7', '〒&IV_ISSUER_ZIP&　&IV_ISSUER_ADDR&'], ['J7', '（デモ用の架空データ）']] }] },
    { name: 'INFO', caption: 'Issue details', left: 12.0, top: 2.9, width: 8.0, height: 3.3, shade: 8,
      border: { color: BLUE, pt: 0.5 },
      content: [{ text: [
        ['J1', '発行年月日　&GV_S_ISSUE&'],
        ['J1', '発行会社　　&IV_ISSUER&'],
        ['J1', ''],
        ['J1', 'お問合せ先　&IV_TEL&'],
        ['J1', '【還付先】　&IV_REFUND&'],
        ['J1', '　　　　　　&IV_REFUND_ADDR&'],
      ] }] },
    { name: 'GREETING', caption: 'Greeting', left: 1.0, top: 6.8, width: 19.0, height: 0.9,
      content: [{ text: [
        ['J5', '日頃、&IV_ISSUER&をご利用いただきまして誠にありがとうございます。'],
        ['J5', '下記に記載の料金をご請求させていただきますので、お支払期限までにお支払いをお願いします。'],
      ] }] },
    { name: 'PAGENO', caption: 'Page number', left: 16.0, top: 7.6, width: 4.0, height: 0.5,
      content: [{ text: [['J7', '（ &SFSY-PAGE& ／ &SFSY-FORMPAGES& ページ）']] }] },
    { name: 'MAIN', caption: 'Main', main: true, left: 1.0, top: 8.2, width: 19.0, height: 18.0,
      content: [
        { table: {
          name: 'SUMMARY', caption: 'Billing summary', tab: 'GT_ONE', wa: 'GS_ONE', width: 19.0,
          lines: {
            H4: { widths: [5.0, 4.6, 4.7, 4.7], border: { color: BLUE, tw: 20 }, fill: [HEAD_BLUE, HEAD_BLUE, HEAD_PINK, HEAD_PINK] },
            B4: { widths: [5.0, 4.6, 4.7, 4.7], border: { color: BLUE, tw: 20 }, fill: [HEAD_BLUE, null, null, null] },
          },
          header: [{ lt: 'H4', cells: [
            [['J8', 'お客様電話番号等'], ['J6', '(BILLING NUMBER)'], ['J6', 'お客様番号 (CUSTOMER NUMBER)']],
            [['J8', '請　求　年　月'], ['J6', '(MONTH OF ISSUE)']],
            [['J8', 'ご 請 求 金 額'], ['J6', '(TOTAL AMOUNT)']],
            [['J8', 'お 支 払 期 限'], ['J6', '(DUE DATE)']],
          ] }],
          body: [{ lt: 'B4', cells: [
            [['J3', '&IV_CUSTNO&']],
            [['J3', '&GV_S_MONTH&']],
            [['J4', '&GV_S_TOTAL&　円']],
            [['J3', '&GV_S_DUE&']],
          ] }],
        } },
        { table: {
          name: 'NOTICE_BAR', caption: 'Notice bar', tab: 'GT_ONE', wa: 'GS_ONE', width: 19.0,
          lines: { G1: { widths: [19.0], border: { color: BAR_GREY, tw: 0 }, fill: [BAR_GREY] } },
          body: [{ lt: 'G1', cells: [[['J3', 'お　　　知　　　ら　　　せ']]] }],
        } },
        { text: [
          ['J1', '【&IV_ISSUER&からのお知らせ】――――――――――――――――――――――――――'],
          ['J1', '＊＊＊　グループ各社ご請求金額　＊＊＊'],
        ] },
        { table: {
          name: 'DETAIL', caption: 'Breakdown', tab: 'GT_DET', wa: 'GS_DET', width: 19.0, useBorder: false,
          lines: { D3: { widths: [9.0, 4.0, 6.0], border: { color: [0, 0, 0], tw: 0 } } },
          body: [{ lt: 'D3', cells: [[['J1', '&GS_DET-LABEL&']], [['J7', '&GS_DET-AMOUNT&円']], [['J1', '']]] }],
        } },
        { text: [
          ['J1', '（合計）　　　　　　　　　　&GV_S_TOTAL&円　詳細については、「ご請求内訳」をご覧ください。'],
          ['J1', ''],
          ['J1', '【&IV_SERVICE&からのお知らせ】――――――――――――――――――――――――――'],
        ] },
        { table: {
          name: 'NOTES', caption: 'Notices', tab: 'GT_NOTE', wa: 'GS_NOTE', width: 19.0, useBorder: false,
          lines: { N1: { widths: [19.0], border: { color: [0, 0, 0], tw: 0 } } },
          body: [{ lt: 'N1', cells: [[['J1', '&GS_NOTE-TXT&']]] }],
        } },
      ] },
  ],
};

const T = loadTemplates(EX);
const xml = buildForm(spec, T);
fs.writeFileSync(OUT, xml);
console.log(`${spec.name}: ${xml.length} chars`);
