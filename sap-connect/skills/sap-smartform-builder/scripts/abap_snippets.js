// Shared ABAP routines placed in the forms' FCODING.
module.exports.FMT_SO = `
* So nguyen -> chuoi co dau ngan cach hang nghin (p_sep = '.' hoac ',')
FORM fmt_so USING p_val p_sep TYPE c CHANGING c_out TYPE string.
  DATA: lv_n   TYPE p LENGTH 16 DECIMALS 0,
        lv_d   TYPE string,
        lv_len TYPE i,
        lv_cnt TYPE i.
  lv_n = p_val.
  lv_d = |{ abs( lv_n ) }|.
  CLEAR c_out.
  lv_len = strlen( lv_d ).
  WHILE lv_len > 0.
    lv_len = lv_len - 1.
    IF lv_cnt > 0 AND lv_cnt MOD 3 = 0.
      c_out = p_sep && c_out.
    ENDIF.
    c_out = lv_d+lv_len(1) && c_out.
    lv_cnt = lv_cnt + 1.
  ENDWHILE.
  IF lv_n < 0. c_out = |-{ c_out }|. ENDIF.
ENDFORM.`;

module.exports.DOC_SO_VN = `
* Doc so tien bang chu tieng Viet (dung "le" cho hang chuc bang 0)
FORM doc_so USING p_val CHANGING c_out TYPE string.
  DATA: lv_n    TYPE p LENGTH 16 DECIMALS 0,
        lt_grp  TYPE STANDARD TABLE OF i WITH DEFAULT KEY,
        lv_grp  TYPE i,
        lv_idx  TYPE i,
        lv_cnt  TYPE i,
        lv_full TYPE abap_bool,
        lv_part TYPE string,
        lv_unit TYPE string.
  lv_n = abs( p_val ).
  IF lv_n = 0.
    c_out = 'Không đồng'.
    RETURN.
  ENDIF.
  WHILE lv_n > 0.
    lv_grp = lv_n MOD 1000.
    APPEND lv_grp TO lt_grp.
    lv_n = lv_n DIV 1000.
  ENDWHILE.
  CLEAR c_out.
  lv_cnt = lines( lt_grp ).
  lv_idx = lv_cnt.
  WHILE lv_idx > 0.
    READ TABLE lt_grp INTO lv_grp INDEX lv_idx.
    IF lv_grp > 0.
      lv_full = xsdbool( lv_idx < lv_cnt ).
      PERFORM doc_3so USING lv_grp lv_full CHANGING lv_part.
      CASE ( lv_idx - 1 ) MOD 3.
        WHEN 0. lv_unit = ''.
        WHEN 1. lv_unit = 'nghìn'.
        WHEN 2. lv_unit = 'triệu'.
      ENDCASE.
      IF lv_idx > 3 AND ( lv_idx - 1 ) MOD 3 = 0.
        lv_unit = 'tỷ'.
      ENDIF.
      c_out = |{ c_out } { lv_part } { lv_unit }|.
    ELSEIF lv_idx > 3 AND ( lv_idx - 1 ) MOD 3 = 0 AND c_out IS NOT INITIAL.
      c_out = |{ c_out } tỷ|.
    ENDIF.
    lv_idx = lv_idx - 1.
  ENDWHILE.
  CONDENSE c_out.
  c_out = to_upper( substring( val = c_out len = 1 ) ) && substring( val = c_out off = 1 ) && ' đồng chẵn'.
ENDFORM.

FORM doc_3so USING p_n TYPE i p_full TYPE abap_bool CHANGING c_out TYPE string.
  DATA: lt_so  TYPE STANDARD TABLE OF string WITH DEFAULT KEY,
        lv_tr  TYPE i,
        lv_ch  TYPE i,
        lv_dv  TYPE i,
        lv_w   TYPE string.
  lt_so = VALUE #( ( |không| ) ( |một| ) ( |hai| ) ( |ba| ) ( |bốn| )
                   ( |năm| ) ( |sáu| ) ( |bảy| ) ( |tám| ) ( |chín| ) ).
  lv_tr = p_n DIV 100.
  lv_ch = ( p_n MOD 100 ) DIV 10.
  lv_dv = p_n MOD 10.
  CLEAR c_out.
  IF p_full = abap_true OR lv_tr > 0.
    READ TABLE lt_so INTO lv_w INDEX lv_tr + 1.
    c_out = |{ lv_w } trăm|.
  ENDIF.
  IF lv_ch = 0.
    IF lv_dv > 0 AND c_out IS NOT INITIAL.
      c_out = |{ c_out } lẻ|.
    ENDIF.
  ELSEIF lv_ch = 1.
    c_out = |{ c_out } mười|.
  ELSE.
    READ TABLE lt_so INTO lv_w INDEX lv_ch + 1.
    c_out = |{ c_out } { lv_w } mươi|.
  ENDIF.
  IF lv_dv > 0.
    IF lv_dv = 1 AND lv_ch > 1.
      lv_w = 'mốt'.
    ELSEIF lv_dv = 5 AND lv_ch > 0.
      lv_w = 'lăm'.
    ELSE.
      READ TABLE lt_so INTO lv_w INDEX lv_dv + 1.
    ENDIF.
    c_out = |{ c_out } { lv_w }|.
  ENDIF.
  CONDENSE c_out.
ENDFORM.`;
