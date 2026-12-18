// ZSF_JP_INVOICE: Japanese-English translation invoice (請求書 Invoice), A4 landscape.
// Layout follows samples/jp_invoice_sample.webp; every name, phone, mail, URL and bank account here is fictitious.
// usage: node build_jp_invoice.js <sf_example_01.xml exported from your SAP system> <out.xml>
const fs = require('fs');
// The skill's scripts: SF_SCRIPTS when set (a copy of this file elsewhere), else ../scripts next to it.
const SK = process.env.SF_SCRIPTS || require('path').join(__dirname, '..', 'scripts');
const { loadTemplates, buildForm, writeOutputs } = require(SK + '/sfgen');
const { FMT_SO } = require(SK + '/abap_snippets');
const [EX, OUT] = process.argv.slice(2);

const K = [0, 0, 0];
// item table columns (cm): received, delivered, in charge, description, text, hours, total chars, gross, tax, net
const COLS = [2.49, 2.59, 2.73, 9.21, 1.41, 1.15, 1.73, 2.01, 2.18, 2.10];
const LEFT4 = COLS.slice(0, 4).reduce((a, b) => a + b, 0);   // 17.02
const W = 27.6;

const FCODE = FMT_SO + `
* date -> 2026年11月2日
FORM fmt_jdate USING p_d TYPE d CHANGING c_out TYPE string.
  IF p_d IS INITIAL. CLEAR c_out. RETURN. ENDIF.
  c_out = |{ p_d(4) }年{ CONV i( p_d+4(2) ) }月{ CONV i( p_d+6(2) ) }日|.
ENDFORM.
* yen amount -> ¥1,234 / tax -> red '-¥1,234' or black '¥0'
FORM fmt_yen USING p_v CHANGING c_out TYPE string.
  DATA lv_s TYPE string.
  PERFORM fmt_so USING p_v ',' CHANGING lv_s.
  c_out = |¥{ lv_s }|.
ENDFORM.
FORM fmt_tax USING p_v CHANGING c_red TYPE string c_blk TYPE string.
  DATA lv_s TYPE string.
  CLEAR: c_red, c_blk.
  PERFORM fmt_so USING p_v ',' CHANGING lv_s.
  IF p_v > 0.
    c_red = |-¥{ lv_s }|.
  ELSE.
    c_blk = |¥{ lv_s }|.
  ENDIF.
ENDFORM.`;

const spec = {
  name: 'ZSF_JP_INVOICE',
  caption: 'JP translation invoice (demo)',
  style: 'ZSF_STYLE_DEMO', orientation: 'L',
  params: [
    ['IV_SENDER', 'TDLINE'], ['IV_CONTACT', 'TDLINE'],
    ['IV_ZIP', 'TDLINE'], ['IV_ADDR1', 'TDLINE'], ['IV_ADDR2', 'TDLINE', 1], ['IV_COMPANY', 'TDLINE'], ['IV_PERSON', 'TDLINE'],
    ['IV_INVNO', 'TDLINE'], ['IV_INVDATE', 'DATUM'], ['IV_AGREE', 'TDLINE'],
    ['IV_B', 'INT4'], ['IV_RATE', 'INT4'],
    ['IV_BANK', 'TDLINE'], ['IV_BRANCH', 'TDLINE'], ['IV_ACCNO', 'TDLINE'], ['IV_ACCTYPE', 'TDLINE'], ['IV_ACCNAME', 'TDLINE'],
    ['IV_SIGNER', 'TDLINE'],
    // "received(YYYYMMDD)|delivered|in charge|file name / description|text chars|hours"
    ['IT_ITEMS', 'STRING_TABLE'],
  ],
  gtypes: `
TYPES ty_yen TYPE p LENGTH 15 DECIMALS 0.
TYPES ty_dec2 TYPE p LENGTH 10 DECIMALS 2.
TYPES: BEGIN OF ty_one,
         x TYPE c LENGTH 1,
       END OF ty_one.
TYPES tt_one TYPE STANDARD TABLE OF ty_one WITH DEFAULT KEY.
TYPES: BEGIN OF ty_row,
         recv     TYPE string,
         deliv    TYPE string,
         incharge TYPE string,
         descr    TYPE string,
         text     TYPE string,
         hours    TYPE string,
         chars    TYPE string,
         gross    TYPE string,
         taxr     TYPE string,
         taxb     TYPE string,
         net      TYPE string,
       END OF ty_row.
TYPES tt_row TYPE STANDARD TABLE OF ty_row WITH DEFAULT KEY.`,
  gdata: [
    ['GT_ONE', 'TT_ONE'], ['GS_ONE', 'TY_ONE'], ['GT_ROW', 'TT_ROW'], ['GS_ROW', 'TY_ROW'], ['GS_TOT', 'TY_ROW'],
    ['GV_S_INVDATE', 'STRING'], ['GV_S_B', 'STRING'], ['GV_S_AT', 'STRING'], ['GV_S_BT', 'STRING'], ['GV_S_DUE', 'STRING'],
  ],
  gcoding: `
* Items -> 10 printed rows; chars = text + hours * 560, gross = chars * rate,
* tax = gross * 10.21 % (rounded), net = gross - tax; totals and factors.
DATA: lv_line  TYPE string,
      lv_r     TYPE string,
      lv_d     TYPE string,
      lv_c     TYPE string,
      lv_ds    TYPE string,
      lv_t     TYPE string,
      lv_h     TYPE string,
      lv_dt    TYPE d,
      lv_text  TYPE i,
      lv_hours TYPE ty_dec2,
      lv_chars TYPE i,
      lv_gross TYPE ty_yen,
      lv_tax   TYPE ty_yen,
      lv_net   TYPE ty_yen,
      lv_ttext TYPE i,
      lv_thour TYPE ty_dec2,
      lv_tchar TYPE i,
      lv_tgros TYPE ty_yen,
      lv_ttax  TYPE ty_yen,
      lv_tnet  TYPE ty_yen,
      lv_x     TYPE ty_dec2.
CLEAR: gt_one, gt_row, gs_tot, lv_ttext, lv_thour, lv_tchar, lv_tgros, lv_ttax, lv_tnet.
APPEND INITIAL LINE TO gt_one.
DO 10 TIMES.
  CLEAR: gs_row, lv_line, lv_r, lv_d, lv_c, lv_ds, lv_t, lv_h, lv_text, lv_hours.
  READ TABLE it_items INTO lv_line INDEX sy-index.
  IF sy-subrc = 0.
    SPLIT lv_line AT '|' INTO lv_r lv_d lv_c lv_ds lv_t lv_h.
    lv_text = lv_t.
    lv_hours = lv_h.
    lv_dt = lv_r. PERFORM fmt_jdate USING lv_dt CHANGING gs_row-recv.
    lv_dt = lv_d. PERFORM fmt_jdate USING lv_dt CHANGING gs_row-deliv.
    gs_row-incharge = lv_c.
    gs_row-descr = lv_ds.
    PERFORM fmt_so USING lv_text ',' CHANGING gs_row-text.
    gs_row-hours = |{ lv_hours DECIMALS = 2 }|.
  ENDIF.
  lv_chars = lv_text + lv_hours * 560.
  lv_gross = lv_chars * iv_rate.
  lv_tax = lv_gross * '0.1021'.
  lv_net = lv_gross - lv_tax.
  PERFORM fmt_so USING lv_chars ',' CHANGING gs_row-chars.
  PERFORM fmt_yen USING lv_gross CHANGING gs_row-gross.
  PERFORM fmt_tax USING lv_tax CHANGING gs_row-taxr gs_row-taxb.
  PERFORM fmt_yen USING lv_net CHANGING gs_row-net.
  APPEND gs_row TO gt_row.
  lv_ttext = lv_ttext + lv_text.
  lv_thour = lv_thour + lv_hours.
  lv_tchar = lv_tchar + lv_chars.
  lv_tgros = lv_tgros + lv_gross.
  lv_ttax = lv_ttax + lv_tax.
  lv_tnet = lv_tnet + lv_net.
ENDDO.
PERFORM fmt_so USING lv_ttext ',' CHANGING gs_tot-text.
gs_tot-hours = |{ lv_thour DECIMALS = 2 }|.
PERFORM fmt_so USING lv_tchar ',' CHANGING gs_tot-chars.
PERFORM fmt_yen USING lv_tgros CHANGING gs_tot-gross.
PERFORM fmt_tax USING lv_ttax CHANGING gs_tot-taxr gs_tot-taxb.
PERFORM fmt_yen USING lv_tnet CHANGING gs_tot-net.
PERFORM fmt_jdate USING iv_invdate CHANGING gv_s_invdate.
PERFORM fmt_so USING iv_b ',' CHANGING gv_s_b.
IF lv_tchar > 0.
  lv_x = lv_tgros / lv_tchar.
  gv_s_at = |¥{ lv_x DECIMALS = 2 }|.
  lv_x = iv_b * 100 / lv_tchar.
  gv_s_bt = |{ lv_x DECIMALS = 2 }%|.
ELSE.
  gv_s_at = '¥0.00'.
  gv_s_bt = '0.00%'.
ENDIF.`,
  fcoding: FCODE,
  // fictitious sample values: ZSF_DEVTOOL mode R data file and the generated driver
  sample: {
    IV_SENDER: '和英翻訳　ABC翻訳サービス　ABC Translation Service (demo)',
    IV_CONTACT: '090-XXXX-XXXX　info@example.jp　http://www.example.jp',
    IV_ZIP: '100-0000', IV_ADDR1: '東京都○○区○○丁目○○番地', IV_ADDR2: '○○ビル○○階',
    IV_COMPANY: '株式会社○○経済研究所', IV_PERSON: '国際調査部、○○様',
    IV_INVNO: 'AB26-11', IV_INVDATE: '20261201', IV_AGREE: '月次翻訳契約', IV_B: 4540, IV_RATE: 14,
    IV_BANK: '○○銀行 Sample Bank', IV_BRANCH: '○○支店 Sample Branch', IV_ACCNO: '0000000',
    IV_ACCTYPE: '普通 Ordinary', IV_ACCNAME: 'ABC HONYAKU SERVICE', IV_SIGNER: 'ABC翻訳サービス　山田 太郎',
    IT_ITEMS: [
      '20261102|20261103|○○様|隔週経済報告.doc / 20261102_biweekly.doc|1660|0.25',
      '20261115|20261116|○○様|隔週経済報告.doc / 20261115_biweekly.doc|1620|0.25',
      '20261125|20261126|○○様|特集レポート.doc / 20261125_special.doc|710|0',
    ],
  },
  windows: [
    { name: 'SENDER', caption: 'Sender', left: 1.0, top: 0.6, width: W, height: 1.3,
      border: { color: K, pt: 1.5, sides: ['BOTTOM'] },
      content: [{ text: [['J3', '&IV_SENDER&'], ['J3', '&IV_CONTACT&']] }] },
    { name: 'TITLE', caption: 'Title', left: 1.0, top: 1.95, width: W, height: 0.6,
      content: [{ text: [['J8', '請求書 Invoice']] }] },
    { name: 'CUSTOMER', caption: 'Customer address', left: 1.0, top: 2.6, width: 7.8, height: 2.3,
      border: { color: K, pt: 1.5 },
      content: [{ text: [['J1', '〒&IV_ZIP&'], ['J1', '&IV_ADDR1&'], ['J1', '&IV_ADDR2&'], ['J1', '&IV_COMPANY&'], ['J1', '&IV_PERSON&']] }] },
    { name: 'INVINFO', caption: 'Invoice no/date/agreement', left: 18.0, top: 2.6, width: 10.6, height: 1.8,
      content: [{ table: {
        name: 'INFO', tab: 'GT_ONE', wa: 'GS_ONE', width: 10.6,
        lines: { I2: { widths: [6.1, 4.5], border: { color: K, tw: 15 } } },
        body: [
          { lt: 'I2', cells: [[['J7', '請求書番号 Invoice No. =']], [['J3', '&IV_INVNO&']]] },
          { lt: 'I2', cells: [[['J7', '本請求書発行年月日 Invoice Date =']], [['J3', '&GV_S_INVDATE&']]] },
          { lt: 'I2', cells: [[['J7', '契約種類 Agreement Type =']], [['J3', '&IV_AGREE&']]] },
        ] } }] },
    { name: 'FACTORS', caption: 'b, A/t, b/t', left: 16.0, top: 4.45, width: 12.6, height: 1.8,
      content: [{ table: {
        name: 'FAC', tab: 'GT_ONE', wa: 'GS_ONE', width: 12.6,
        lines: { FA: { widths: [10.4, 2.2], border: { color: K, tw: 15 }, omit: { 1: 'ALL' } } },
        body: [
          { lt: 'FA', cells: [[['J7', '<B>貴社による「b」の現行設定値 Your firm\'s current b setting =</>']], [['J7', '<B>&GV_S_B&</>']]] },
          { lt: 'FA', cells: [[['J7', '当月の1字当たり料率 Per-char rate this month A/t =']], [['J7', '&GV_S_AT&']]] },
          { lt: 'FA', cells: [[['J7', '基準字数/合計字数 b/t =']], [['J7', '&GV_S_BT&']]] },
        ] } }] },
    { name: 'GREETING', caption: 'Greeting', left: 1.0, top: 5.1, width: 15.0, height: 0.9,
      content: [{ text: [
        ['J1', 'お世話になっております。下記の通り翻訳案件につき請求書をお送り致します。宜しくご確認ください。'],
        ['J1', 'Please kindly confirm the following description of translation services provided to your firm.'],
      ] }] },
    { name: 'MAIN', caption: 'Items', main: true, left: 1.0, top: 6.3, width: W, height: 8.8,
      content: [{ table: {
        name: 'ITEMS', tab: 'GT_ROW', wa: 'GS_ROW', width: W,
        lines: {
          BD: { widths: COLS, border: { color: K, tw: 15 } },
          HD: { widths: COLS, border: { color: K, tw: 0 } },
          TT: { widths: [LEFT4, ...COLS.slice(4)], border: { color: K, tw: 15 }, omit: { 1: 'ALL', 7: ['BOTTOM'] } },
          RM: { widths: [W - 2.10, 2.10], border: { color: K, tw: 25 }, omit: { 1: 'ALL', 2: ['TOP'] } },
        },
        header: [
          { lt: 'HD', cells: [[['J3', '']], [['J3', '']], [['J3', '']], [['J3', '']],
            [['J3', '(1)']], [['J3', '(2)']], [['J3', '(3)']], [['J3', '(4)']], [['J3', '(5)']], [['J3', '(6)']]] },
          { lt: 'HD', cells: [[['J3', 'ご依頼日']], [['J3', '納入日']], [['J3', '貴社担当']], [['J3', 'ファイル名、案件詳細']],
            [['J3', '本文字数']], [['J3', '時間']], [['J3', '合計字数']], [['J3', '税引前金額']], [['J3', '源泉税']], [['J3', '税引後金額']]] },
          { lt: 'HD', cells: [[['J3', 'Received']], [['J3', 'Delivered']], [['J3', 'In Charge']], [['J3', 'File Name and Description']],
            [['J3', 'Text']], [['J3', 'Hours']], [['J3', 'Total Char']], [['J3', 'Gross Amt']], [['J3', 'Tax Withheld']], [['J3', 'Amt Less Tax']]] },
        ],
        body: [{ lt: 'BD', cells: [
          [['J3', '&GS_ROW-RECV&']], [['J3', '&GS_ROW-DELIV&']], [['J3', '&GS_ROW-INCHARGE&']], [['J1', '&GS_ROW-DESCR&']],
          [['J7', '&GS_ROW-TEXT&']], [['J7', '&GS_ROW-HOURS&']], [['J7', '&GS_ROW-CHARS&']], [['J7', '&GS_ROW-GROSS&']],
          [['J7', '<R>&GS_ROW-TAXR&</>&GS_ROW-TAXB&']], [['J7', '&GS_ROW-NET&']]] }],
        footer: [
          { lt: 'TT', cells: [[['J7', '']],
            [['J7', '&GS_TOT-TEXT&']], [['J7', '&GS_TOT-HOURS&']], [['J7', '&GS_TOT-CHARS&']], [['J7', '&GS_TOT-GROSS&']],
            [['J7', '<R>&GS_TOT-TAXR&</>&GS_TOT-TAXB&']], [['J7', '']]] },
          { lt: 'RM', cells: [[['J7', '<B>合計請求金額 Please remit this amount:</>']], [['J4', '&GS_TOT-NET&']]] },
        ],
      } }] },
    { name: 'NOTES', caption: 'Notes (1)-(6)', left: 1.0, top: 15.25, width: 16.6, height: 2.6,
      content: [{ text: [
        ['J5', '(1) 翻訳用原稿の本文字数（仮名＋漢字、英文を除く）。Number of kana+kanji in the source text (English text excluded).'],
        ['J5', '(2) 図表翻訳の時間換算（0.25時間＝140字）。Hourly work for figures, if any (0.25 hour = 140 characters).'],
        ['J5', '(3) 本文字数＋時間換算字数の合計。Total characters = (1) + (2) × 560.'],
        ['J5', '(4) 税引前金額＝合計字数×1字当たり料率。Amount before tax = total characters × per-char rate.'],
        ['J5', '(5) <R>▲</>源泉税10%＋復興税0.21%（四捨五入）。Withholding tax and recovery tax 10.21% (rounded).'],
        ['J5', '(6) 当月の合計請求金額：税引前金額から源泉税を引いた金額。Amount due = (4) minus (5).'],
      ] }] },
    { name: 'BANKHEAD', caption: 'Bank caption', left: 18.0, top: 15.25, width: 10.6, height: 0.5,
      content: [{ text: [['J3', 'Please remit to the following account: お振込先：']] }] },
    { name: 'BANK', caption: 'Bank account', left: 18.0, top: 15.75, width: 10.6, height: 2.9,
      content: [{ table: {
        name: 'BANKTAB', tab: 'GT_ONE', wa: 'GS_ONE', width: 10.6,
        lines: { B2: { widths: [4.4, 6.2], border: { color: K, tw: 15 } } },
        body: [
          { lt: 'B2', cells: [[['J7', '銀行名 Name of Bank =']], [['J1', '&IV_BANK&']]] },
          { lt: 'B2', cells: [[['J7', '支店 Bank Branch =']], [['J1', '&IV_BRANCH&']]] },
          { lt: 'B2', cells: [[['J7', '口座番号 Account No. =']], [['J1', '&IV_ACCNO&']]] },
          { lt: 'B2', cells: [[['J7', '口座種類 Account Type =']], [['J1', '&IV_ACCTYPE&']]] },
          { lt: 'B2', cells: [[['J7', '口座名 Account Name =']], [['J1', '&IV_ACCNAME&']]] },
        ] } }] },
    { name: 'THANKS', caption: 'Thank you', left: 18.0, top: 18.7, width: 10.6, height: 0.5,
      content: [{ text: [['J3', '<I>毎度、誠に有り難うございます　Thank you very much</>']] }] },
    { name: 'CONTACT', caption: 'Questions', left: 1.0, top: 19.35, width: 16.0, height: 1.0,
      content: [{ text: [
        ['J1', '<I>請求書に関し何らご質問があれば、当方のHPをご参照、またはお気軽にご連絡ください。</>'],
        ['J1', 'If you have any questions about this invoice, please see the above website or contact me.'],
      ] }] },
    { name: 'SEAL', caption: 'Seal line', left: 18.0, top: 19.3, width: 10.6, height: 0.5,
      border: { color: K, pt: 1, sides: ['BOTTOM'] },
      content: [{ text: [['J7', '[印]']] }] },
    { name: 'SIGNER', caption: 'Signer', left: 18.0, top: 19.85, width: 10.6, height: 0.5,
      content: [{ text: [['J1', '&IV_SIGNER&']] }] },
  ],
};

const T = loadTemplates(EX);
const xml = buildForm(spec, T);
writeOutputs(spec, xml, OUT);
