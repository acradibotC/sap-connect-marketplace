REPORT zsf_demo_drv.
" Driver for the demo Smart Forms ZSF_HD_BANHANG (VN sales invoice) and ZSF_JP_SEIKYU (JP bill).
" All company, customer and item data are fictitious sample values.

PARAMETERS: p_bh   RADIOBUTTON GROUP f DEFAULT 'X',
            p_jp   RADIOBUTTON GROUP f,
            p_prev AS CHECKBOX DEFAULT 'X',
            p_pdf  TYPE string LOWER CASE,
            p_dest TYPE rspopname DEFAULT 'LOPL'.

DATA: gs_ctrl TYPE ssfctrlop,
      gs_opt  TYPE ssfcompop,
      gs_job  TYPE ssfcrescl.

FORM call_banhang USING p_fm TYPE rs38l_fnam.
  DATA(lt_hang) = VALUE string_table(
    ( `Điện thoại di động Mẫu X1 Plus|Chiếc|4|18990000` )
    ( `Điện thoại di động Mẫu S7|Chiếc|6|18490000` ) ).
  CALL FUNCTION p_fm
    EXPORTING
      control_parameters = gs_ctrl
      output_options     = gs_opt
      user_settings      = abap_false
      iv_mau_so          = '2'
      iv_kyhieu          = 'C26TMA'
      iv_so_hd           = '0000123'
      iv_ngay_hd         = sy-datum
      iv_ghichu          = '(Bán hàng hóa, cung cấp dịch vụ)'
      iv_ma_tracuu       = 'DEMO-ABC-0001'
      iv_ban_logo        = 'ABC TELECOM'
      iv_ban_ten         = 'CÔNG TY CỔ PHẦN VIỄN THÔNG MẪU ABC'
      iv_ban_mst         = '0100000000'
      iv_ban_dc          = 'Số 1 Đường Mẫu, Phường Mẫu, Quận Mẫu, Hà Nội'
      iv_ban_dt          = '024 0000 0000'
      iv_ban_fax         = ''
      iv_mua_nguoi       = 'Lê Văn B'
      iv_mua_namsinh     = ''
      iv_mua_ma          = 'KH0001'
      iv_mua_donvi       = 'Công ty TNHH Thiết bị Mẫu XYZ'
      iv_mua_mst         = '3600000000'
      iv_mua_tk          = '0000 0000 XXXX'
      iv_mua_dc          = 'Lô A1, Khu công nghiệp Mẫu, Tỉnh Đồng Nai'
      iv_httt            = 'TM/CK'
      it_hang            = lt_hang
    IMPORTING
      job_output_info    = gs_job
    EXCEPTIONS
      OTHERS             = 1.
ENDFORM.

FORM call_seikyu USING p_fm TYPE rs38l_fnam.
  DATA(lt_det) = VALUE string_table( ( `ABCテレコム東日本分ご請求額|4553` ) ).
  DATA(lt_note) = VALUE string_table(
    ( `03-XXXX-XXXX` )
    ( `※ABCテレコムのサービスにつきましては、ホームページ（http://www.example.jp）でもご案内しております。` )
    ( `` )
    ( `お問い合わせは「0120-XXX-XXX」へ（無料）` ) ).
  DATA(lv_month) = CONV d( |{ sy-datum(6) }01| ).
  lv_month = lv_month - 1.
  lv_month = |{ lv_month(6) }01|.
  CALL FUNCTION p_fm
    EXPORTING
      control_parameters = gs_ctrl
      output_options     = gs_opt
      user_settings      = abap_false
      iv_zip             = '163-XXXX'
      iv_addr1           = '新宿区×××○丁目○-○'
      iv_addr2           = '××マンション×××号'
      iv_name            = '山田　太郎'
      iv_barcode         = '0123456789012345'
      iv_issuer          = 'ABCファイナンス株式会社'
      iv_issuer_zip      = '100-0000'
      iv_issuer_addr     = '千代田区○○1-2-3'
      iv_issue_date      = sy-datum
      iv_tel             = '0120-XXX-XXX'
      iv_refund          = 'ABCテレコム　お問合せセンター'
      iv_refund_addr     = '〒170-XXXX　××市×××○丁目○-○'
      iv_custno          = '03-XXXX-XXXX'
      iv_month           = lv_month
      iv_due             = CONV d( sy-datum + 20 )
      iv_service         = 'ABCテレコム東日本'
      it_detail          = lt_det
      it_note            = lt_note
    IMPORTING
      job_output_info    = gs_job
    EXCEPTIONS
      OTHERS             = 1.
ENDFORM.

START-OF-SELECTION.
  DATA lv_fm TYPE rs38l_fnam.
  DATA(lv_form) = COND tdsfname( WHEN p_bh = abap_true THEN 'ZSF_HD_BANHANG' ELSE 'ZSF_JP_SEIKYU' ).
  CALL FUNCTION 'SSF_FUNCTION_MODULE_NAME'
    EXPORTING  formname = lv_form
    IMPORTING  fm_name  = lv_fm
    EXCEPTIONS OTHERS   = 1.
  IF sy-subrc <> 0.
    WRITE: / 'Smart Form not found or not active:', lv_form.
    RETURN.
  ENDIF.
  gs_opt-tddest   = p_dest.
  gs_opt-tdnoprint = abap_true.
  gs_ctrl-no_dialog = abap_true.

  DO 2 TIMES.
    CASE sy-index.
      WHEN 1.
        CHECK p_pdf IS NOT INITIAL.
        gs_ctrl-getotf = abap_true. gs_ctrl-preview = abap_false.
      WHEN 2.
        CHECK p_prev = abap_true.
        gs_ctrl-getotf = abap_false. gs_ctrl-preview = abap_true.
    ENDCASE.
    CLEAR gs_job.
    IF p_bh = abap_true.
      PERFORM call_banhang USING lv_fm.
    ELSE.
      PERFORM call_seikyu USING lv_fm.
    ENDIF.
    IF sy-subrc <> 0.
      MESSAGE ID sy-msgid TYPE 'S' NUMBER sy-msgno WITH sy-msgv1 sy-msgv2 sy-msgv3 sy-msgv4 INTO DATA(lv_msg).
      WRITE: / |{ lv_form } call failed: { lv_msg }|.
      RETURN.
    ENDIF.
    IF sy-index = 1.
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
        WRITE: / |PDF written: { p_pdf } ({ lv_size } bytes), form { lv_form }, device { p_dest }|.
      ELSE.
        WRITE: / 'PDF download failed:', p_pdf.
      ENDIF.
    ENDIF.
  ENDDO.
