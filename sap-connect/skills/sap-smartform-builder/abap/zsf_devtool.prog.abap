REPORT zsf_devtool LINE-SIZE 255.
" Smart Form / Smart Style helper without file dialogs.
"  E = export form P_FORM as XML into the source of program P_BUF ('*' comment chunks)
"  I = import XML (from frontend file P_FILE, else from P_BUF) into form P_FORM ($TMP), store active, generate
"  S = create/update Smart Style P_FORM (copy of SF_STYLE_01 plus the formats below), save and activate
"  R = run: import P_FILE as in I (skipped when P_FILE is empty), then call form P_FORM with the sample
"      values in frontend file P_DATA ("PARAM=value" lines; a table parameter repeats its name, one line
"      per row; '#' starts a comment), write the PDF to P_PDF (device P_DEST) and, with P_PREV = X,
"      open the print preview. Reports the page count, so an overflowing main window shows at once.

PARAMETERS: p_mode TYPE c LENGTH 1 DEFAULT 'E',
            p_form TYPE tdsfname DEFAULT 'SF_EXAMPLE_01',
            p_buf  TYPE progname DEFAULT 'ZSF_XMLBUF',
            p_file TYPE string LOWER CASE,  " I/R: read XML from this frontend file instead of P_BUF
            p_data TYPE string LOWER CASE,  " R: sample data file
            p_pdf  TYPE string LOWER CASE,  " R: PDF output file
            p_dest TYPE rspopname DEFAULT 'LOPL',
            p_prev TYPE c LENGTH 1.         " R: X = also open the print preview

CLASS lcl_tool DEFINITION.
  PUBLIC SECTION.
    CLASS-METHODS export_form.
    CLASS-METHODS import_form RETURNING VALUE(rv_ok) TYPE abap_bool.
    CLASS-METHODS run_form.
    CLASS-METHODS read_file IMPORTING iv_path TYPE string RETURNING VALUE(rv_txt) TYPE string.
    CLASS-METHODS create_style.
    CLASS-METHODS write_buffer IMPORTING iv_xml TYPE string.
    CLASS-METHODS read_buffer RETURNING VALUE(rv_xml) TYPE string.
  PRIVATE SECTION.
    CLASS-DATA: gt_para  TYPE STANDARD TABLE OF ssfparas WITH DEFAULT KEY,
                gt_str   TYPE STANDARD TABLE OF ssfstrings WITH DEFAULT KEY,
                gs_ptpl  TYPE ssfparas,
                gs_stpl  TYPE ssfstrings.
    CLASS-METHODS para IMPORTING name    TYPE tdpargraph
                                 caption TYPE csequence
                                 family  TYPE tdfamily
                                 height  TYPE i
                                 bold    TYPE abap_bool DEFAULT space
                                 italic  TYPE abap_bool DEFAULT space
                                 justify TYPE csequence DEFAULT 'LEFT'
                                 r       TYPE i DEFAULT -1
                                 g       TYPE i DEFAULT 0
                                 b       TYPE i DEFAULT 0
                                 pad     TYPE i DEFAULT 0.
    CLASS-METHODS chr IMPORTING name    TYPE tdstring
                                caption TYPE csequence
                                family  TYPE tdfamily DEFAULT space
                                height  TYPE i DEFAULT 0
                                bold    TYPE abap_bool DEFAULT space
                                italic  TYPE abap_bool DEFAULT space
                                r       TYPE i DEFAULT -1
                                g       TYPE i DEFAULT 0
                                b       TYPE i DEFAULT 0
                                barcode TYPE tdbarcode DEFAULT space.
ENDCLASS.

CLASS lcl_tool IMPLEMENTATION.
  METHOD write_buffer.
    DATA lt_src TYPE STANDARD TABLE OF string WITH EMPTY KEY.
    DATA l_pos TYPE i.
    APPEND |REPORT { to_lower( p_buf ) }.| TO lt_src.
    DATA(l_len) = strlen( iv_xml ).
    WHILE l_pos < l_len.
      APPEND `*` && substring( val = iv_xml off = l_pos len = nmin( val1 = 200 val2 = l_len - l_pos ) ) TO lt_src.
      l_pos = l_pos + 200.
    ENDWHILE.
    INSERT REPORT p_buf FROM lt_src.
    COMMIT WORK.
    WRITE: / |Exported { p_form }: { l_len } chars into { p_buf } ({ lines( lt_src ) } lines)|.
  ENDMETHOD.

  METHOD read_file.
    DATA lt_bin TYPE solix_tab.
    DATA l_size TYPE i.
    cl_gui_frontend_services=>gui_upload( EXPORTING filename = iv_path filetype = 'BIN'
                                          IMPORTING filelength = l_size
                                          CHANGING  data_tab = lt_bin
                                          EXCEPTIONS OTHERS = 1 ).
    IF sy-subrc <> 0.
      WRITE: / 'Cannot read file:', iv_path.
      RETURN.
    ENDIF.
    DATA(l_xstr) = cl_bcs_convert=>solix_to_xstring( it_solix = lt_bin iv_size = l_size ).
    rv_txt = cl_abap_codepage=>convert_from( source = l_xstr codepage = `UTF-8` ).
    " drop UTF-8 BOM if present
    IF strlen( rv_txt ) > 0 AND rv_txt(1) = cl_abap_conv_in_ce=>uccp( 'FEFF' ).
      rv_txt = substring( val = rv_txt off = 1 ).
    ENDIF.
    WRITE: / |Read { l_size } bytes from { iv_path }|.
  ENDMETHOD.

  METHOD read_buffer.
    DATA lt_src TYPE STANDARD TABLE OF string WITH EMPTY KEY.
    IF p_file IS NOT INITIAL.
      rv_xml = read_file( p_file ).
      RETURN.
    ENDIF.
    READ REPORT p_buf INTO lt_src.
    LOOP AT lt_src INTO DATA(l_line).
      IF strlen( l_line ) > 0 AND l_line(1) = '*'.
        rv_xml = rv_xml && substring( val = l_line off = 1 ).
      ENDIF.
    ENDLOOP.
  ENDMETHOD.

  METHOD export_form.
    DATA l_xml TYPE string.
    DATA(lo_ixml) = cl_ixml=>create( ).
    DATA(lo_doc) = lo_ixml->create_document( ).
    DATA(lo_sf) = NEW cl_ssf_fb_smart_form( ).
    TRY.
        lo_sf->load( im_formname = p_form im_language = sy-langu ).
      CATCH cx_ssf_fb INTO DATA(lx).
        WRITE: / 'Load failed:', lx->get_text( ).
        RETURN.
    ENDTRY.
    lo_sf->xml_init( ).
    lo_sf->xml_download( EXPORTING parent = lo_doc CHANGING document = lo_doc ).
    DATA(lo_root) = lo_doc->get_root_element( ).
    lo_root->set_attribute( name = 'sf' namespace = 'xmlns' value = cl_ssf_fb_sf_basis=>xml_ns_uri_sf ).
    lo_root->set_attribute( name = 'xmlns' value = cl_ssf_fb_sf_basis=>xml_ns_uri_ifr ).
    lo_root->set_attribute( name = 'language' namespace = 'sf' value = 'EN' ).
    DATA(lo_os) = lo_ixml->create_stream_factory( )->create_ostream_cstring( string = l_xml ).
    lo_doc->render( ostream = lo_os ).
    write_buffer( l_xml ).
  ENDMETHOD.

  METHOD import_form.
    DATA(l_xml) = read_buffer( ).
    IF l_xml IS INITIAL.
      WRITE: / 'No XML read (empty buffer or file)'.
      RETURN.
    ENDIF.
    " parse
    DATA(lo_ixml) = cl_ixml=>create( ).
    DATA(lo_doc) = lo_ixml->create_document( ).
    DATA(lo_sfact) = lo_ixml->create_stream_factory( ).
    DATA(lo_parser) = lo_ixml->create_parser( stream_factory = lo_sfact
                                              istream = lo_sfact->create_istream_string( l_xml )
                                              document = lo_doc ).
    IF lo_parser->parse( ) <> 0.
      DO lo_parser->num_errors( ) TIMES.
        DATA(lo_err) = lo_parser->get_error( index = sy-index - 1 ).
        WRITE: / 'XML error line', lo_err->get_line( ), 'col', lo_err->get_column( ), ':', lo_err->get_reason( ).
      ENDDO.
      RETURN.
    ENDIF.
    DATA(lo_root) = lo_doc->get_root_element( ).

    " enqueue (no correction dialog), insert or modify
    SELECT SINGLE formname FROM stxfadm WHERE formname = @p_form INTO @DATA(l_exists).
    DATA(l_mode) = COND string( WHEN l_exists IS INITIAL THEN `INSERT` ELSE `MODIFY` ).
    DATA(lo_sf) = NEW cl_ssf_fb_smart_form( ).
    TRY.
        lo_sf->enqueue( suppress_corr_check = 'X'
                        language_upd_exit   = ' '
                        master_language     = sy-langu
                        mode                = l_mode
                        formname            = p_form ).
      CATCH cx_ssf_fb INTO DATA(lx_enq).
        WRITE: / 'Enqueue failed:', lx_enq->get_text( ).
        RETURN.
    ENDTRY.

    " upload into a new form object
    DATA(lo_up) = NEW cl_ssf_fb_smart_form( ).
    lo_up->xml_upload( EXPORTING dom = lo_root formname = p_form language = sy-langu
                       CHANGING  sform = lo_sf ).
    IF lo_up->header-devclass IS INITIAL.
      lo_up->header-devclass = '$TMP'.
    ENDIF.
    lo_up->header-masterlang = sy-langu.
    lo_up->header-lastuser = sy-uname.
    lo_up->header-lastdate = sy-datum.
    lo_up->header-lasttime = sy-uzeit.
    TRY.
        lo_up->store( im_formname = p_form im_language = sy-langu im_active = 'X' ).
      CATCH cx_ssf_fb INTO DATA(lx_st).
        WRITE: / 'Store failed:', lx_st->get_text( ).
        lo_sf->dequeue( formname = p_form ).
        ROLLBACK WORK.
        RETURN.
    ENDTRY.
    lo_sf->dequeue( formname = p_form ).
    COMMIT WORK AND WAIT.
    WRITE: / |Stored { p_form } ({ l_mode }) in package { lo_up->header-devclass }|.

    " generate the function module
    CALL FUNCTION 'FB_GENERATE_FORM'
      EXPORTING  i_formname = p_form
      EXCEPTIONS no_name = 1 no_form = 2 no_active_source = 3 generation_error = 4 illegal_formtype = 5 OTHERS = 6.
    IF sy-subrc <> 0.
      MESSAGE ID sy-msgid TYPE 'S' NUMBER sy-msgno WITH sy-msgv1 sy-msgv2 sy-msgv3 sy-msgv4 INTO DATA(l_msg).
      WRITE: / |Generation failed (rc { sy-subrc }): { l_msg }|.
      RETURN.
    ENDIF.
    COMMIT WORK AND WAIT.
    DATA l_fm TYPE rs38l_fnam.
    CALL FUNCTION 'SSF_FUNCTION_MODULE_NAME'
      EXPORTING  formname = p_form
      IMPORTING  fm_name  = l_fm
      EXCEPTIONS OTHERS   = 1.
    WRITE: / |Generated OK. Function module: { l_fm }|.
    rv_ok = abap_true.
  ENDMETHOD.

  METHOD run_form.
    TYPES: BEGIN OF ty_par,
             parameter TYPE fupararef-parameter,
             structure TYPE fupararef-structure,
             optional  TYPE fupararef-optional,
           END OF ty_par.
    DATA: l_fm    TYPE rs38l_fnam,
          lt_par  TYPE STANDARD TABLE OF ty_par WITH DEFAULT KEY,
          lt_ptab TYPE abap_func_parmbind_tab,
          lt_etab TYPE abap_func_excpbind_tab,
          ls_ctrl TYPE ssfctrlop,
          ls_opt  TYPE ssfcompop,
          ls_job  TYPE ssfcrescl,
          l_user  TYPE tdbool,
          l_ok    TYPE abap_bool VALUE abap_true.
    FIELD-SYMBOLS: <t> TYPE STANDARD TABLE,
                   <v> TYPE any.

    CALL FUNCTION 'SSF_FUNCTION_MODULE_NAME'
      EXPORTING  formname = p_form
      IMPORTING  fm_name  = l_fm
      EXCEPTIONS OTHERS   = 1.
    IF sy-subrc <> 0.
      WRITE: / 'Form not found or not generated:', p_form.
      RETURN.
    ENDIF.
    SELECT parameter, structure, optional FROM fupararef
      WHERE funcname = @l_fm AND r3state = 'A' AND paramtype = 'I'
      INTO CORRESPONDING FIELDS OF TABLE @lt_par.

    " sample values: PARAM=value, a table parameter once per row
    IF p_data IS NOT INITIAL.
      DATA(l_txt) = read_file( p_data ).
      REPLACE ALL OCCURRENCES OF cl_abap_char_utilities=>cr_lf IN l_txt WITH cl_abap_char_utilities=>newline.
      SPLIT l_txt AT cl_abap_char_utilities=>newline INTO TABLE DATA(lt_lines).
      LOOP AT lt_lines INTO DATA(l_line).
        IF l_line IS INITIAL OR l_line(1) = '#'.
          CONTINUE.
        ENDIF.
        FIND FIRST OCCURRENCE OF '=' IN l_line MATCH OFFSET DATA(l_off).
        IF sy-subrc <> 0.
          WRITE: / 'Data line without "=":', l_line.
          l_ok = abap_false.
          CONTINUE.
        ENDIF.
        DATA(l_name) = to_upper( condense( substring( val = l_line len = l_off ) ) ).
        DATA(l_val) = substring( val = l_line off = l_off + 1 ).
        READ TABLE lt_par INTO DATA(ls_par) WITH KEY parameter = l_name.
        IF sy-subrc <> 0.
          WRITE: / 'Not an import parameter of the form:', l_name.
          l_ok = abap_false.
          CONTINUE.
        ENDIF.
        READ TABLE lt_ptab ASSIGNING FIELD-SYMBOL(<pb>) WITH TABLE KEY kind = abap_func_exporting name = l_name.
        IF sy-subrc <> 0.
          INSERT VALUE #( name = l_name kind = abap_func_exporting ) INTO TABLE lt_ptab ASSIGNING <pb>.
          CREATE DATA <pb>-value TYPE (ls_par-structure).
        ENDIF.
        ASSIGN <pb>-value->* TO <v>.
        DATA(l_kind) = cl_abap_typedescr=>describe_by_data( <v> )->kind.
        TRY.
            CASE l_kind.
              WHEN cl_abap_typedescr=>kind_table.
                ASSIGN <v> TO <t>.
                APPEND INITIAL LINE TO <t> ASSIGNING FIELD-SYMBOL(<row>).
                <row> = l_val.
              WHEN cl_abap_typedescr=>kind_elem.
                <v> = l_val.
              WHEN OTHERS.
                WRITE: / |{ l_name }: only elementary and flat-line table parameters are supported|.
                l_ok = abap_false.
            ENDCASE.
          CATCH cx_sy_conversion_error INTO DATA(lx_conv).
            WRITE: / |{ l_name }: cannot convert "{ l_val }": { lx_conv->get_text( ) }|.
            l_ok = abap_false.
        ENDTRY.
      ENDLOOP.
    ENDIF.
    LOOP AT lt_par INTO ls_par WHERE optional IS INITIAL.
      IF NOT line_exists( lt_ptab[ name = ls_par-parameter ] ).
        WRITE: / 'Missing value for mandatory parameter', ls_par-parameter.
        l_ok = abap_false.
      ENDIF.
    ENDLOOP.
    IF l_ok = abap_false.
      WRITE: / 'Form not called: fix the data file first.'.
      RETURN.
    ENDIF.

    DELETE lt_ptab WHERE name = 'CONTROL_PARAMETERS' OR name = 'OUTPUT_OPTIONS' OR name = 'USER_SETTINGS'.
    INSERT VALUE #( name = 'CONTROL_PARAMETERS' kind = abap_func_exporting value = REF #( ls_ctrl ) ) INTO TABLE lt_ptab.
    INSERT VALUE #( name = 'OUTPUT_OPTIONS' kind = abap_func_exporting value = REF #( ls_opt ) ) INTO TABLE lt_ptab.
    INSERT VALUE #( name = 'USER_SETTINGS' kind = abap_func_exporting value = REF #( l_user ) ) INTO TABLE lt_ptab.
    INSERT VALUE #( name = 'JOB_OUTPUT_INFO' kind = abap_func_importing value = REF #( ls_job ) ) INTO TABLE lt_ptab.
    lt_etab = VALUE #( ( name = 'OTHERS' value = 99 ) ).
    ls_opt-tddest    = p_dest.
    ls_opt-tdnoprint = abap_true.
    ls_ctrl-no_dialog = abap_true.

    DO 2 TIMES.
      DATA(l_pass) = sy-index.
      IF l_pass = 1.
        CHECK p_pdf IS NOT INITIAL.
        ls_ctrl-getotf = abap_true.
        ls_ctrl-preview = abap_false.
      ELSE.
        CHECK p_prev = 'X'.
        ls_ctrl-getotf = abap_false.
        ls_ctrl-preview = abap_true.
      ENDIF.
      CLEAR ls_job.
      CALL FUNCTION l_fm PARAMETER-TABLE lt_ptab EXCEPTION-TABLE lt_etab.
      IF sy-subrc <> 0.
        MESSAGE ID sy-msgid TYPE 'S' NUMBER sy-msgno WITH sy-msgv1 sy-msgv2 sy-msgv3 sy-msgv4 INTO DATA(l_msg).
        WRITE: / |Form call failed (rc { sy-subrc }): { l_msg }|.
        RETURN.
      ENDIF.
      IF l_pass = 1.
        DATA(l_pages) = REDUCE i( INIT n = 0 FOR o IN ls_job-otfdata WHERE ( tdprintcom = 'EP' ) NEXT n = n + 1 ).
        DATA: l_pdf   TYPE xstring,
              l_size  TYPE i,
              lt_tl   TYPE STANDARD TABLE OF tline WITH DEFAULT KEY.
        CALL FUNCTION 'CONVERT_OTF'
          EXPORTING  format       = 'PDF'
          IMPORTING  bin_filesize = l_size
                     bin_file     = l_pdf
          TABLES     otf          = ls_job-otfdata
                     lines        = lt_tl
          EXCEPTIONS OTHERS       = 1.
        IF sy-subrc <> 0.
          WRITE: / 'CONVERT_OTF failed'.
          RETURN.
        ENDIF.
        DATA(lt_bin) = cl_bcs_convert=>xstring_to_solix( l_pdf ).
        cl_gui_frontend_services=>gui_download( EXPORTING bin_filesize = l_size
                                                          filename     = p_pdf
                                                          filetype     = 'BIN'
                                                CHANGING  data_tab     = lt_bin
                                                EXCEPTIONS OTHERS = 1 ).
        IF sy-subrc = 0.
          WRITE: / |PDF written: { p_pdf } ({ l_size } bytes), { l_pages } page(s), device { p_dest }|.
        ELSE.
          WRITE: / 'PDF download failed (file open or locked?):', p_pdf.
        ENDIF.
      ENDIF.
    ENDDO.
  ENDMETHOD.

  METHOD para.
    DATA(ls) = gs_ptpl.
    ls-tdpargraph = name.
    ls-caption    = caption.
    ls-langu      = sy-langu.
    ls-tdfamily   = family.
    ls-tdheight   = height.
    ls-tdbold     = bold.
    ls-tditalic   = italic.
    ls-tdpjustify = justify.
    IF pad > 0.                       " left/right indent in mm: keeps text off cell borders
      ls-tdpleft = pad. ls-tdpleftu = 'MM'.
      ls-tdpright = pad. ls-tdprightu = 'MM'.
    ENDIF.
    IF r >= 0.
      ls-red = r. ls-green = g. ls-blue = b. ls-used = abap_true.
    ELSE.
      CLEAR: ls-red, ls-green, ls-blue, ls-used.
    ENDIF.
    DELETE gt_para WHERE tdpargraph = name.
    APPEND ls TO gt_para.
  ENDMETHOD.

  METHOD chr.
    DATA(ls) = gs_stpl.
    ls-tdstring  = name.
    ls-caption   = caption.
    ls-langu     = sy-langu.
    ls-tdfamily  = family.
    ls-tdheight  = height.
    ls-tdbold    = bold.
    ls-tditalic  = italic.
    ls-tdbarcode = barcode.
    IF r >= 0.
      ls-red = r. ls-green = g. ls-blue = b. ls-used = abap_true.
    ELSE.
      CLEAR: ls-red, ls-green, ls-blue, ls-used.
    ENDIF.
    DELETE gt_str WHERE tdstring = name.
    APPEND ls TO gt_str.
  ENDMETHOD.

  METHOD create_style.
    DATA: ls_head TYPE ssfcats,
          lt_tab  TYPE STANDARD TABLE OF stxstab WITH DEFAULT KEY,
          lt_msg  TYPE STANDARD TABLE OF tline WITH DEFAULT KEY.
    DATA l_style TYPE tdssname.
    l_style = p_form.

    SELECT SINGLE stylename FROM stxsadm WHERE stylename = @l_style INTO @DATA(l_exists).
    IF sy-subrc <> 0.
      CALL FUNCTION 'SSF_COPY_STYLE'
        EXPORTING  i_stylename_old = 'SF_STYLE_01'
                   i_stylename_new = l_style
                   i_with_dialog   = space
        EXCEPTIONS OTHERS          = 1.
      IF sy-subrc <> 0.
        MESSAGE ID sy-msgid TYPE 'S' NUMBER sy-msgno WITH sy-msgv1 sy-msgv2 sy-msgv3 sy-msgv4 INTO DATA(l_m1).
        WRITE: / |Copy SF_STYLE_01 -> { l_style } failed: { l_m1 }|.
        RETURN.
      ENDIF.
      COMMIT WORK AND WAIT.
      WRITE: / |Copied SF_STYLE_01 -> { l_style }|.
    ENDIF.

    DO 2 TIMES.
      DATA(l_flag) = COND tdactivate( WHEN sy-index = 1 THEN 'A' ELSE 'I' ).
      CALL FUNCTION 'SSF_READ_STYLE'
        EXPORTING  i_style_name        = l_style
                   i_style_active_flag = l_flag
        IMPORTING  e_header            = ls_head
        TABLES     e_paragraphs        = gt_para
                   e_strings           = gt_str
                   e_tabstops          = lt_tab
        EXCEPTIONS OTHERS              = 1.
      IF sy-subrc = 0. EXIT. ENDIF.
    ENDDO.
    IF ls_head IS INITIAL.
      WRITE: / 'Cannot read style', l_style.
      RETURN.
    ENDIF.
    WRITE: / |Read { l_style } ({ l_flag }): { lines( gt_para ) } paragraph and { lines( gt_str ) } character formats|.
    LOOP AT gt_para INTO DATA(lp).
      WRITE: / '  para', lp-tdpargraph, lp-tdpjustify, lp-tdfamily, lp-tdheight, lp-tdbold, lp-caption.
    ENDLOOP.
    READ TABLE gt_para INTO gs_ptpl INDEX 1.
    READ TABLE gt_str  INTO gs_stpl INDEX 1.

    " Vietnamese invoice formats (Times, like a printed VAT invoice)
    para( name = 'V1' caption = 'VN text'            family = 'TIMES' height = 110 ).
    para( name = 'V2' caption = 'VN title red'       family = 'TIMES' height = 190 bold = 'X' justify = 'CENTER' r = 192 ).
    para( name = 'V3' caption = 'VN subtitle bold'   family = 'TIMES' height = 120 bold = 'X' justify = 'CENTER' ).
    para( name = 'V4' caption = 'VN italic center'   family = 'TIMES' height = 110 italic = 'X' justify = 'CENTER' ).
    para( name = 'V5' caption = 'VN right'           family = 'TIMES' height = 110 justify = 'RIGHT' ).
    para( name = 'V6' caption = 'VN table head red'  family = 'TIMES' height = 110 bold = 'X' justify = 'CENTER' r = 192 ).
    para( name = 'V7' caption = 'VN center'          family = 'TIMES' height = 110 justify = 'CENTER' ).
    para( name = 'V8' caption = 'VN small italic'    family = 'TIMES' height = 85  italic = 'X' justify = 'CENTER' ).
    para( name = 'V9' caption = 'VN center red bold' family = 'TIMES' height = 110 bold = 'X' justify = 'CENTER' r = 192 ).
    " Japanese billing statement formats
    para( name = 'J1' caption = 'JP text'            family = 'JPMINCHO' height = 90 ).
    para( name = 'J2' caption = 'JP title'           family = 'JPMINCHO' height = 160 bold = 'X' ).
    para( name = 'J3' caption = 'JP center'          family = 'JPMINCHO' height = 90 justify = 'CENTER' ).
    para( name = 'J4' caption = 'JP amount right'    family = 'JPMINCHO' height = 120 bold = 'X' justify = 'RIGHT' ).
    para( name = 'J5' caption = 'JP small'           family = 'JPMINCHO' height = 70 ).
    para( name = 'J6' caption = 'JP small center'    family = 'JPMINCHO' height = 70 justify = 'CENTER' ).
    para( name = 'J7' caption = 'JP right'           family = 'JPMINCHO' height = 90 justify = 'RIGHT' ).
    para( name = 'J8' caption = 'JP head center'     family = 'JPMINCHO' height = 100 bold = 'X' justify = 'CENTER' ).
    " table cells with 1 mm padding
    para( name = 'VL' caption = 'VN cell left padded'  family = 'TIMES'    height = 110 pad = 1 ).
    para( name = 'VR' caption = 'VN cell right padded' family = 'TIMES'    height = 110 justify = 'RIGHT' pad = 1 ).
    para( name = 'JL' caption = 'JP cell left padded'  family = 'JPMINCHO' height = 90  pad = 1 ).
    para( name = 'JR' caption = 'JP cell right padded' family = 'JPMINCHO' height = 90  justify = 'RIGHT' pad = 1 ).
    " character formats
    chr( name = 'B'  caption = 'Bold'                bold = 'X' ).
    chr( name = 'I'  caption = 'Italic'              italic = 'X' ).
    chr( name = 'R'  caption = 'Red bold'            bold = 'X' r = 192 ).
    chr( name = 'S'  caption = 'Small'               height = 80 ).
    chr( name = 'L'  caption = 'Large bold'          height = 140 bold = 'X' ).
    chr( name = 'BL' caption = 'Blue bold'           bold = 'X' r = 0 g = 70 b = 140 ).
    chr( name = 'QR' caption = 'QR code'             barcode = 'QRCODE' ).
    chr( name = 'BC' caption = 'Barcode Code 128'    barcode = 'BC_C128B' ).
    chr( name = 'W'  caption = 'White (invisible filler)' r = 255 g = 255 b = 255 ).
    chr( name = 'RN' caption = 'Red normal'          r = 192 ).

    ls_head-stylename = l_style.
    ls_head-caption   = 'Demo style: VN invoice and JP bill'.
    CALL FUNCTION 'SSF_SAVE_STYLE'
      EXPORTING i_header     = ls_head
                i_lock_style = 'X'
      IMPORTING e_header     = ls_head
      TABLES    i_paragraphs = gt_para
                i_strings    = gt_str
                i_tabstops   = lt_tab.
    COMMIT WORK AND WAIT.
    WRITE: / |Saved { l_style }: { lines( gt_para ) } paragraph and { lines( gt_str ) } character formats|.

    CALL FUNCTION 'SSF_ACTIVATE_STYLE'
      EXPORTING  i_stylename        = l_style
                 i_with_dialog      = space
                 redirect_error_msg = 'X'
      TABLES     error_msg          = lt_msg
      EXCEPTIONS OTHERS             = 1.
    DATA(l_rc) = sy-subrc.
    COMMIT WORK AND WAIT.
    WRITE: / |Activate { l_style }: rc { l_rc }|.
    LOOP AT lt_msg INTO DATA(lm).
      WRITE: / '  ', lm-tdline.
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.

START-OF-SELECTION.
  CASE p_mode.
    WHEN 'E'. lcl_tool=>export_form( ).
    WHEN 'I'. lcl_tool=>import_form( ).
    WHEN 'S'. lcl_tool=>create_style( ).
    WHEN 'R'.
      IF p_file IS INITIAL OR lcl_tool=>import_form( ) = abap_true.
        lcl_tool=>run_form( ).
      ENDIF.
    WHEN OTHERS. WRITE: / 'P_MODE must be E, I, S or R'.
  ENDCASE.
