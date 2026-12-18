// ZSF_HD_BANHANG: Vietnamese sales invoice ("Hóa đơn bán hàng") laid out like a printed e-invoice.
// Fictitious seller and buyer; no real brand, logo or digital signature.
// usage: node build_banhang.js <sf_example_01.xml exported from your SAP system> <out.xml>
const fs = require('fs');
// The skill's scripts: SF_SCRIPTS when set (a copy of this file elsewhere), else ../scripts next to it.
const SK = process.env.SF_SCRIPTS || require('path').join(__dirname, '..', 'scripts');
const { loadTemplates, buildForm } = require(SK + '/sfgen');
const { FMT_SO, DOC_SO_VN } = require(SK + '/abap_snippets');
const [EX, OUT] = process.argv.slice(2);

const RED = [192, 0, 0];
const thin = { color: RED, tw: 10 };          // 0.5 pt red grid lines
const L = 1.3, W = 18.4;                        // left margin and content width (cm)

const spec = {
  name: 'ZSF_HD_BANHANG',
  caption: 'Hóa đơn bán hàng (mẫu)',
  style: 'ZSF_STYLE_DEMO',
  params: [
    ['IV_MAU_SO', 'TDLINE'], ['IV_KYHIEU', 'TDLINE'], ['IV_SO_HD', 'TDLINE'], ['IV_NGAY_HD', 'DATUM'],
    ['IV_GHICHU', 'TDLINE', 1], ['IV_MA_TRACUU', 'TDLINE', 1],
    ['IV_BAN_TEN', 'TDLINE'], ['IV_BAN_MST', 'TDLINE'], ['IV_BAN_DC', 'TDLINE'], ['IV_BAN_DT', 'TDLINE', 1], ['IV_BAN_FAX', 'TDLINE', 1],
    ['IV_BAN_LOGO', 'TDLINE', 1],
    ['IV_MUA_NGUOI', 'TDLINE', 1], ['IV_MUA_NAMSINH', 'TDLINE', 1], ['IV_MUA_MA', 'TDLINE', 1],
    ['IV_MUA_DONVI', 'TDLINE', 1], ['IV_MUA_MST', 'TDLINE', 1], ['IV_MUA_TK', 'TDLINE', 1], ['IV_MUA_DC', 'TDLINE', 1],
    ['IV_HTTT', 'TDLINE', 1],
    // items: one line per item "Tên hàng|ĐVT|Số lượng|Đơn giá"
    ['IT_HANG', 'STRING_TABLE'],
  ],
  gtypes: `
TYPES ty_tien TYPE p LENGTH 15 DECIMALS 0.
TYPES: BEGIN OF ty_hang,
         stt    TYPE string,
         ten    TYPE string,
         dvt    TYPE string,
         sl     TYPE string,
         gia    TYPE string,
         tien   TYPE string,
       END OF ty_hang.
TYPES tt_hang TYPE STANDARD TABLE OF ty_hang WITH DEFAULT KEY.`,
  gdata: [
    ['GT_HANG', 'TT_HANG'], ['GS_HANG', 'TY_HANG'], ['GV_TONG', 'TY_TIEN'], ['GV_S_TONG', 'STRING'],
    ['GV_BANGCHU', 'STRING'], ['GV_NGAY', 'STRING'], ['GV_THANG', 'STRING'], ['GV_NAM', 'STRING'], ['GV_QR', 'STRING'],
  ],
  gcoding: `
* Doc dong hang "ten|dvt|so luong|don gia", tinh thanh tien va tong
DATA: lv_line TYPE string,
      lv_ten  TYPE string,
      lv_dvt  TYPE string,
      lv_sl   TYPE string,
      lv_gia  TYPE string,
      lv_q    TYPE ty_tien,
      lv_p    TYPE ty_tien,
      lv_t    TYPE ty_tien,
      lv_no   TYPE i.
CLEAR: gt_hang, gv_tong.
LOOP AT it_hang INTO lv_line.
  CLEAR: lv_ten, lv_dvt, lv_sl, lv_gia.
  SPLIT lv_line AT '|' INTO lv_ten lv_dvt lv_sl lv_gia.
  lv_q = lv_sl.
  lv_p = lv_gia.
  lv_t = lv_q * lv_p.
  gv_tong = gv_tong + lv_t.
  lv_no = lv_no + 1.
  CLEAR gs_hang.
  gs_hang-stt = |{ lv_no }|.
  gs_hang-ten = lv_ten.
  gs_hang-dvt = lv_dvt.
  PERFORM fmt_so USING lv_q '.' CHANGING gs_hang-sl.
  PERFORM fmt_so USING lv_p '.' CHANGING gs_hang-gia.
  PERFORM fmt_so USING lv_t '.' CHANGING gs_hang-tien.
  APPEND gs_hang TO gt_hang.
ENDLOOP.
* hai dong trong de giong mau in san
DO 2 TIMES.
  CLEAR gs_hang.
  APPEND gs_hang TO gt_hang.
ENDDO.
PERFORM fmt_so USING gv_tong '.' CHANGING gv_s_tong.
PERFORM doc_so USING gv_tong CHANGING gv_bangchu.
gv_ngay  = iv_ngay_hd+6(2).
gv_thang = iv_ngay_hd+4(2).
gv_nam   = iv_ngay_hd(4).
gv_qr = |{ iv_kyhieu }-{ iv_so_hd }-{ iv_ma_tracuu }|.`,
  fcoding: FMT_SO + '\n' + DOC_SO_VN,
  windows: [
    // decorative outer frame (drawn first, other windows sit on top)
    { name: 'KHUNG', caption: 'Khung viền', left: 1.0, top: 1.0, width: 19.0, height: 19.6, border: { color: RED, pt: 2 }, content: [{ text: [['V1', '<W>.</>']] }] },
    { name: 'LOGO', caption: 'Tên viết tắt đơn vị bán', left: L, top: 1.4, width: 4.6, height: 2.2,
      content: [{ text: [['V3', '<R>&IV_BAN_LOGO&</>'], ['V8', '(dữ liệu minh họa)']] }] },
    { name: 'TIEUDE', caption: 'Tiêu đề hóa đơn', left: 6.0, top: 1.3, width: 8.6, height: 2.9,
      content: [{ text: [
        ['V2', 'HÓA ĐƠN BÁN HÀNG'],
        ['V3', 'Bản thể hiện của hóa đơn điện tử'],
        ['V4', '&IV_GHICHU&'],
        ['V7', 'Ngày &GV_NGAY& tháng &GV_THANG& năm &GV_NAM&'],
      ] }] },
    { name: 'KYHIEU', caption: 'Mẫu số, ký hiệu, số', left: 14.9, top: 1.4, width: 4.9, height: 2.0,
      content: [{ text: [
        ['V1', 'Mẫu số: <R>&IV_MAU_SO&</>'],
        ['V1', 'Ký hiệu: <R>&IV_KYHIEU&</>'],
        ['V1', 'Số: <R>&IV_SO_HD&</>'],
      ] }] },
    { name: 'BEN_BAN', caption: 'Đơn vị bán', left: L, top: 4.3, width: W, height: 2.3,
      border: { color: RED, pt: 1, sides: ['TOP', 'BOTTOM'] },
      content: [{ text: [
        ['V1', 'Đơn vị bán: <R>&IV_BAN_TEN&</>'],
        ['V1', 'Mã số thuế: <R>&IV_BAN_MST&</>'],
        ['V1', 'Địa chỉ: <R>&IV_BAN_DC&</>'],
        ['V1', 'Điện thoại: <R>&IV_BAN_DT&</>            Fax: &IV_BAN_FAX&'],
      ] }] },
    { name: 'BEN_MUA', caption: 'Người mua', left: L, top: 6.7, width: W, height: 2.8,
      content: [{ text: [
        ['V1', 'Người mua hàng: <B>&IV_MUA_NGUOI&</>      Năm sinh: &IV_MUA_NAMSINH&      Mã khách hàng: &IV_MUA_MA&'],
        ['V1', 'Tên đơn vị: <B>&IV_MUA_DONVI&</>'],
        ['V1', 'Mã số thuế: <B>&IV_MUA_MST&</>          Số tài khoản: <B>&IV_MUA_TK&</>'],
        ['V1', 'Địa chỉ: <B>&IV_MUA_DC&</>'],
        ['V1', 'Hình thức thanh toán: <B>&IV_HTTT&</>'],
      ] }] },
    // "MẪU" stamp, marks the document as a sample
    { name: 'DAU_MAU', caption: 'Dấu MẪU', left: 15.6, top: 7.5, width: 3.2, height: 1.3,
      border: { color: RED, pt: 2.5 }, content: [{ text: [['V2', 'MẪU']] }] },
    { name: 'MAIN', caption: 'Bảng hàng hóa', main: true, left: L, top: 9.6, width: W, height: 6.5,
      content: [
        { table: {
          name: 'BANG_HANG', caption: 'Hàng hóa, dịch vụ', tab: 'GT_HANG', wa: 'GS_HANG', width: W,
          lines: {
            L6: { widths: [1.2, 7.4, 2.2, 1.8, 2.8, 3.0], border: thin },
            L2: { widths: [15.4, 3.0], border: thin },
          },
          header: [
            { lt: 'L6', cells: [[['V6', 'STT']], [['V6', 'Tên hàng hóa, dịch vụ']], [['V6', 'Đơn vị tính']], [['V6', 'Số lượng']], [['V6', 'Đơn giá']], [['V6', 'Thành tiền']]] },
            { lt: 'L6', cells: [[['V4', '1']], [['V4', '2']], [['V4', '3']], [['V4', '4']], [['V4', '5']], [['V4', '6 = 4 x 5']]] },
          ],
          body: [
            { lt: 'L6', cells: [[['V7', '&GS_HANG-STT&']], [['V1', '&GS_HANG-TEN&']], [['V7', '&GS_HANG-DVT&']], [['V7', '&GS_HANG-SL&']], [['V5', '&GS_HANG-GIA&']], [['V5', '&GS_HANG-TIEN&']]] },
          ],
          footer: [
            { lt: 'L2', cells: [[['V5', '<B>Tổng cộng tiền thanh toán:</>']], [['V5', '<B>&GV_S_TONG&</>']]] },
          ],
        } },
        { text: [['V1', '<B>Số tiền viết bằng chữ:</> &GV_BANGCHU&']] },
      ] },
    { name: 'KY_MUA', caption: 'Người mua ký', left: L, top: 17.3, width: 6.8, height: 2.0,
      border: { color: RED, pt: 1, sides: ['TOP'] },
      content: [{ text: [['V9', 'Người mua hàng'], ['V8', '(Ký, ghi rõ họ tên)']] }] },
    { name: 'KY_BAN', caption: 'Người bán ký', left: 8.3, top: 17.3, width: 6.8, height: 2.0,
      border: { color: RED, pt: 1, sides: ['TOP'] },
      content: [{ text: [['V9', 'Người bán hàng'], ['V8', '(Ký, ghi rõ họ tên)']] }] },
    { name: 'QR', caption: 'Mã QR tra cứu', left: 16.4, top: 16.2, width: 3.3, height: 3.1,
      content: [{ text: [['V7', '<QR>&GV_QR&</>']] }] },
    { name: 'CHAN', caption: 'Chân hóa đơn', left: L, top: 19.4, width: W, height: 1.1,
      border: { color: RED, pt: 1, sides: ['TOP'] },
      content: [{ text: [
        ['V8', 'Cần kiểm tra, đối chiếu khi lập, giao, nhận hóa đơn'],
        ['V8', 'Hóa đơn mẫu tạo bằng SAP Smart Forms - dữ liệu minh họa, không có giá trị pháp lý. Mã tra cứu: &IV_MA_TRACUU&'],
      ] }] },
  ],
};

const T = loadTemplates(EX);
const xml = buildForm(spec, T);
fs.writeFileSync(OUT, xml);
console.log(`${spec.name}: ${xml.length} chars`);
