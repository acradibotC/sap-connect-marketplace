import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'sap-debug-replay',
  component: 'Pane',
  requestId: 'sap-debug-replay',
  props: { title: 'SAP debug replay', isFocused: false, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const

const TOOL = 'mcp__plugin_sap-connect_sap__SAP'

// The SAP tool's answers, as a real session on a test system printed them.
const LISTEN = `Attached to 8B95F36A4F27 (TESTUSER) over https.

Stopped in PROG/P ZDEMO_WORKLIST                      ZDEMO_WORKLIST at ZDEMO_WORKLIST/ZDEMO_WORKLIST:29

  [1] ZDEMO_WORKLIST/ZDEMO_WORKLIST:29 EVENT START-OF-SELECTION
  [1] SAPMSSY0/1000:6 PAI SCREEN 1000

DebuggerGetVariables reads the locals; DebuggerStep moves; DebuggerDetach releases the debuggee.`

const VARS_BEFORE = `Locals of the stopped frame:

GT_ROWS                        TT_ROW                  [0 lines] → GT_ROWS
P_AUART                        AUART                   ZG05
LV_ERROR                       STRING                  `

const STEP = `stepOver executed.

  [1] ZDEMO_WORKLIST/ZDEMO_WORKLIST:30 EVENT START-OF-SELECTION
  [1] SAPMSSY0/1000:6 PAI SCREEN 1000
`

const VARS_AFTER = `Locals of the stopped frame:

GT_ROWS                        TT_ROW                  [2 lines] → GT_ROWS
P_AUART                        AUART                   ZG05`

const ROW = `GT_ROWS[1]-STATUS              CHAR24                  COMPLETED`

type Call = { target?: string; params?: { variable_ids?: unknown } }

function engine(on: any, answer: (e: Call) => string) {
  on('command.register', () => ({ value: { command: 'sap-replay' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('tool.call', (_: unknown, e: Call) => ({ result: {}, text: answer(e) }))
}

async function debugRun($: any) {
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const call = (target: string, params: Record<string, unknown> = {}) =>
    $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target, params })
  await call('SET_BREAKPOINT', { program: 'ZDEMO_WORKLIST', line: 29 })
  await call('LISTEN', { timeout: 60 })
  await call('GET_VARIABLES')
  await call('STEP', { step_type: 'stepOver' })
  await call('GET_VARIABLES')
  await call('GET_VARIABLES', { variable_ids: ['GT_ROWS[1]-STATUS'] })
  await call('DETACH')
}

test('a debug session becomes frames the pane plays back', async ($, on) => {
  // the second plain GET_VARIABLES answers with the values after the step
  let reads = 0
  engine(on, e => {
    if (e.target === 'GET_VARIABLES') {
      if (e.params?.variable_ids) return ROW
      reads++
      return reads === 1 ? VARS_BEFORE : VARS_AFTER
    }
    const map: Record<string, string> = { LISTEN, STEP, DETACH: 'Debuggee released and the debug session closed.' }
    return map[String(e.target)] ?? ''
  })
  await debugRun($)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // it shows the last step: line 30, GT_ROWS changed to 2 lines
  expect((await ui.find({ type: 'Text', text: /Step 2\/2/ }))?.text).toBe('Step 2/2')
  expect((await ui.find({ type: 'Text', text: /📍/ }))?.text).toBe('📍 Line 30')
  expect((await ui.find({ type: 'Text', text: /GT_ROWS = \[2 lines\]/ }))?.text).toContain('● ')
  expect((await ui.find({ type: 'Text', text: /GT_ROWS\[1\]-STATUS = COMPLETED/ }))).toBeTruthy()

  // back one step: line 29, GT_ROWS still empty
  await ui.press({ key: 'prev' })
  expect((await ui.find({ type: 'Text', text: /📍/ }))?.text).toBe('📍 Line 29')
  expect((await ui.find({ type: 'Text', text: /GT_ROWS = \[0 lines\]/ }))).toBeTruthy()
  expect((await ui.find({ type: 'Text', text: /Step 1\/2/ }))?.text).toBe('Step 1/2')
  await ui.unmount()
})

test('a listener that caught nothing records nothing', async ($, on) => {
  engine(on, () => 'No debuggee stopped within 60s.')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'LISTEN', params: {} })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /No debug session recorded yet/ }))).toBeTruthy()
  await ui.unmount()
})

test('other SAP actions pass by unrecorded', async ($, on) => {
  engine(on, () => LISTEN)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'read', target: 'PROG ZDEMO', params: {} })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /No debug session recorded yet/ }))).toBeTruthy()
  await ui.unmount()
})

const NS_LISTEN = `Attached to 8B95F36A4F27 (TESTUSER) over https.

Stopped in FUGR/I /1BCDWB/LSF00000001F01 at /1BCDWB/SAPLSF00000001//1BCDWB/LSF00000001F01:519

  [3] /1BCDWB/SAPLSF00000001//1BCDWB/LSF00000001F01:519 FORM %GLOBAL_INIT
  [2] /1BCDWB/SAPLSF00000001//1BCDWB/LSF00000001U01:423 FUNCTION /1BCDWB/SF00000001
  [1] SAPMSSY0/1000:6 PAI SCREEN 1000
`

test('generated code with a namespace shows its line, and a recording can be deleted', async ($, on) => {
  engine(on, e => (e.target === 'LISTEN' ? NS_LISTEN : ''))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'LISTEN', params: {} })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /📍/ }))?.text).toBe('📍 Line 519')
  expect((await ui.find({ type: 'Text', text: /^Program/ }))?.text).toBe('Program  /1BCDWB/SAPLSF00000001')
  expect((await ui.find({ type: 'Text', text: /^Include/ }))?.text).toBe('Include  /1BCDWB/LSF00000001F01')

  await ui.press({ key: 'delete' })
  expect(await ui.find({ type: 'Text', text: /No debug session recorded yet/ })).toBeTruthy()
  await ui.unmount()
})

test('clear all asks twice', async ($, on) => {
  engine(on, e => (e.target === 'LISTEN' ? NS_LISTEN : ''))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'LISTEN', params: {} })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'LISTEN', params: {} })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'clear' })
  expect(await ui.find({ type: 'Text', text: /📍/ })).toBeTruthy() // nothing gone yet
  await ui.press({ key: 'clear-yes' })
  expect(await ui.find({ type: 'Text', text: /No debug session recorded yet/ })).toBeTruthy()
  await ui.unmount()
})

const RUN_TEXT = `Breakpoint set at ZDEMO_WORKLIST line 29.
Started report ZDEMO_WORKLIST; attached to 8B95F36A4F27 (TESTUSER) over https.

Stopped in PROG/P ZDEMO_WORKLIST                      ZDEMO_WORKLIST at ZDEMO_WORKLIST/ZDEMO_WORKLIST:29

  [1] ZDEMO_WORKLIST/ZDEMO_WORKLIST:29 EVENT START-OF-SELECTION
  [1] SAPMSSY0/1000:6 PAI SCREEN 1000

The program waits in the debugger. GET_VARIABLES reads, STEP moves; DETACH lets it finish and reports how it ended.`

test('RUN opens a recording at its stop, and its variables land there', async ($, on) => {
  engine(on, e => (e.target === 'RUN' ? RUN_TEXT : e.target === 'GET_VARIABLES' ? VARS_BEFORE : ''))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'RUN', params: { report: 'ZDEMO_WORKLIST' } })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'GET_VARIABLES', params: {} })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /📍/ }))?.text).toBe('📍 Line 29')
  expect(await ui.find({ type: 'Text', text: /P_AUART = ZG05/ })).toBeTruthy()
  await ui.unmount()
})

test('variables read with no debug session open are not recorded', async ($, on) => {
  engine(on, () => VARS_BEFORE)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'GET_VARIABLES', params: {} })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /No debug session recorded yet/ })).toBeTruthy()
  await ui.unmount()
})

// vsp numbers frames uniquely, [3] top down to [1], and a STEP that stays at
// the same depth may name only its new top.
const DEEP_LISTEN = `Attached to 8B95F36A4F27 (TESTUSER) over https.

  [3] ZDEMO_WORKLIST/ZDEMO_WORKLIST_I01:10 METHOD LOAD
  [2] ZDEMO_WORKLIST/ZDEMO_WORKLIST:29 EVENT START-OF-SELECTION
  [1] SAPMSSY0/1000:6 PAI SCREEN 1000
`
const STEP_COMPACT = `stepOver executed.

  [3] ZDEMO_WORKLIST/ZDEMO_WORKLIST_I01:11 METHOD LOAD
  (2 frames below unchanged; GET_STACK lists them)
`
const STEP_INTO = `stepInto executed.

  [4] ZDEMO_WORKLIST/ZDEMO_WORKLIST_I01:40 METHOD CHECK
  [3] ZDEMO_WORKLIST/ZDEMO_WORKLIST_I01:11 METHOD LOAD
  [2] ZDEMO_WORKLIST/ZDEMO_WORKLIST:29 EVENT START-OF-SELECTION
  [1] SAPMSSY0/1000:6 PAI SCREEN 1000
`
const STEP_RETURN = `stepReturn executed.

  [3] ZDEMO_WORKLIST/ZDEMO_WORKLIST_I01:12 METHOD LOAD
  [2] ZDEMO_WORKLIST/ZDEMO_WORKLIST:29 EVENT START-OF-SELECTION
  [1] SAPMSSY0/1000:6 PAI SCREEN 1000
`

async function stackRun($: any, on: any) {
  const steps = [STEP_COMPACT, STEP_INTO, STEP_RETURN]
  engine(on, e => (e.target === 'LISTEN' ? DEEP_LISTEN : e.target === 'STEP' ? steps.shift() ?? '' : ''))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const call = (target: string) => $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target, params: {} })
  await call('LISTEN')
  await call('STEP')
  await call('STEP')
  await call('STEP')
}

const stackTop = async (ui: any) => (await ui.find({ type: 'Text', text: /^▸ / }))?.text as string | undefined

test('a compact STEP keeps the frames below from the stop before', async ($, on) => {
  await stackRun($, on)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'first' })
  await ui.press({ key: 'next' }) // step 2, the compact answer
  expect(await ui.find({ type: 'Text', text: /Step 2\/4/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /Call stack \(3\)/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /2 frames below unchanged/ })).toBeTruthy()
  await ui.press({ key: 'stack-toggle' })
  expect(await ui.find({ type: 'Text', text: /SAPMSSY0\/1000:6/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /ZDEMO_WORKLIST:29/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', key: 'stack-toggle' })).toMatchObject({ text: 'Compact stack' })
  await ui.unmount()
})

test('the stack line says where the step went', async ($, on) => {
  await stackRun($, on)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'first' })
  // the first stop: no marker; all three frames are new, so all show
  expect(await stackTop(ui)).toBe('▸ METHOD LOAD  line 10')
  expect(await ui.find({ type: 'Text', text: /SAPMSSY0\/1000:6/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /below/ })).toBeUndefined()
  await ui.press({ key: 'next' })
  expect(await stackTop(ui)).toBe('▸ METHOD LOAD  line 11   → same block')
  await ui.press({ key: 'next' })
  expect(await stackTop(ui)).toBe('▸ METHOD CHECK  line 40   ↓ entered')
  await ui.press({ key: 'next-bottom' })
  expect(await stackTop(ui)).toBe('▸ METHOD LOAD  line 12   ↑ returned')
  await ui.unmount()
})

test('the step controls are drawn above and below the variables', async ($, on) => {
  await stackRun($, on)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.findAll({ type: 'Text', text: /^Step \d+\/\d+$/ })).toHaveLength(2)
  for (const k of ['first', 'prev', 'next', 'last', 'play']) {
    expect(await ui.find({ type: 'Button', key: k })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: k + '-bottom' })).toBeTruthy()
  }
  await ui.press({ key: 'prev-bottom' })
  expect(await ui.findAll({ type: 'Text', text: 'Step 3/4' })).toHaveLength(2)
  await ui.unmount()
})

const manyVars = (changed: string) =>
  'Locals of the stopped frame:\n\n' +
  Array.from({ length: 15 }, (_, k) => {
    const name = 'V' + String(k + 1).padStart(2, '0')
    return `${name.padEnd(31)}STRING                  ${name === 'V15' ? changed : 'x' + k}`
  }).join('\n')

test('twelve variables show, changed first, and the rest on request', async ($, on) => {
  let reads = 0
  engine(on, e => {
    if (e.target === 'LISTEN') return LISTEN
    if (e.target === 'STEP') return STEP
    if (e.target === 'GET_VARIABLES') return manyVars(++reads === 1 ? 'old' : 'new')
    return ''
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const call = (target: string) => $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target, params: {} })
  await call('LISTEN')
  await call('GET_VARIABLES')
  await call('STEP')
  await call('GET_VARIABLES')

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const rows = async () => ui.findAll({ type: 'Text', text: /^. V\d\d = / })
  expect(await rows()).toHaveLength(12)
  expect((await rows())[0]?.text).toBe('● V15 = new')
  expect(await ui.find({ type: 'Button', key: 'vars-toggle' })).toMatchObject({ text: 'Show all 15 variables' })
  await ui.press({ key: 'vars-toggle' })
  expect(await rows()).toHaveLength(15)
  expect(await ui.find({ type: 'Button', key: 'vars-toggle' })).toMatchObject({ text: 'Show fewer' })
  await ui.press({ key: 'vars-toggle' })
  expect(await rows()).toHaveLength(12)
  await ui.unmount()
})

// vsp's frame format since the namespace fix: INCL:LINE (PROG), or PROG:LINE in
// the program's own source; the cursor frame starts with "→".
const NEW_NS_LISTEN = `Attached to 8B95F36A4F27 (TESTUSER) over https.

Stopped in FUGR/I /1BCDWB/LSF00000417F01 at /1BCDWB/LSF00000417F01:918 (/1BCDWB/SAPLSF00000417)

→ [3] /1BCDWB/LSF00000417F01:918 (/1BCDWB/SAPLSF00000417) FORM %WINDOW1
  [2] /1BCDWB/LSF00000417U01:423 (/1BCDWB/SAPLSF00000417) FUNCTION /1BCDWB/SF00000417
  [1] SAPMSSY0:6 MODULE %_IMODE
`

test('the new frame format names program and include apart, namespaces too', async ($, on) => {
  engine(on, e => (e.target === 'LISTEN' ? NEW_NS_LISTEN : ''))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'LISTEN', params: {} })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /📍/ }))?.text).toBe('📍 Line 918')
  expect((await ui.find({ type: 'Text', text: /^Program/ }))?.text).toBe('Program  /1BCDWB/SAPLSF00000417')
  expect((await ui.find({ type: 'Text', text: /^Include/ }))?.text).toBe('Include  /1BCDWB/LSF00000417F01')
  expect((await ui.find({ type: 'Text', text: /^Block/ }))?.text).toBe('Block    FORM %WINDOW1')
  expect(await stackTop(ui)).toBe('▸ FORM %WINDOW1  line 918')
  await ui.unmount()
})

// A call and a return in the compact form: only the frames above the
// unchanged bottom, which come from the stop before.
const NEW_DEEP_LISTEN = `Attached to 8B95F36A4F27 (TESTUSER) over https.

→ [3] ZDEMO_WORKLIST_I01:10 (ZDEMO_WORKLIST) METHOD LOAD
  [2] ZDEMO_WORKLIST:29 EVENT START-OF-SELECTION
  [1] 1000:6 (SAPMSSY0) PAI SCREEN 1000
`
const NEW_STEP_INTO = `stepInto executed (entered).

→ [4] ZDEMO_WORKLIST_I01:40 (ZDEMO_WORKLIST) METHOD CHECK
  (3 frames below unchanged; GET_STACK lists them)
`
const NEW_STEP_RETURN = `stepReturn executed (returned).

→ [3] ZDEMO_WORKLIST_I01:11 (ZDEMO_WORKLIST) METHOD LOAD
  (2 frames below unchanged; GET_STACK lists them)
`

test('a compact call and return rebuild the whole stack', async ($, on) => {
  const steps = [NEW_STEP_INTO, NEW_STEP_RETURN]
  engine(on, e => (e.target === 'LISTEN' ? NEW_DEEP_LISTEN : e.target === 'STEP' ? steps.shift() ?? '' : ''))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const call = (target: string) => $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target, params: {} })
  await call('LISTEN')
  await call('STEP')
  await call('STEP')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'first' })
  expect(await stackTop(ui)).toBe('▸ METHOD LOAD  line 10')
  await ui.press({ key: 'next' })
  expect(await stackTop(ui)).toBe('▸ METHOD CHECK  line 40   ↓ entered')
  expect(await ui.find({ type: 'Text', text: /Call stack \(4\)/ })).toBeTruthy()
  await ui.press({ key: 'stack-toggle' })
  expect(await ui.find({ type: 'Text', text: /ZDEMO_WORKLIST_I01:10 \(ZDEMO_WORKLIST\)  METHOD LOAD/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /1000:6 \(SAPMSSY0\)  PAI SCREEN 1000/ })).toBeTruthy()
  await ui.press({ key: 'next' })
  expect(await stackTop(ui)).toBe('▸ METHOD LOAD  line 11   ↑ returned')
  expect(await ui.find({ type: 'Text', text: /Call stack \(3\)/ })).toBeTruthy()
  await ui.unmount()
})

const STRUCT_VARS = `CUSTOMER  SCUSTOM  {…}
  ID    N  00000001
  NAME  C  Demo Corp
  … 7 more components; name one (CUSTOMER-…) to read it.
LV_COUNT  I        3`

test('the components listed under a structure are recorded under its name', async ($, on) => {
  engine(on, e => (e.target === 'LISTEN' ? LISTEN : e.target === 'GET_VARIABLES' ? STRUCT_VARS : ''))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'LISTEN', params: {} })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'debug', target: 'GET_VARIABLES', params: { variable_ids: ['CUSTOMER', 'LV_COUNT'] } })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /CUSTOMER-NAME = Demo Corp/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /CUSTOMER-ID = 00000001/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /LV_COUNT = 3/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^. NAME = / })).toBeUndefined()
  await ui.unmount()
})

// --- code, variable history, filter, export ----------------------------------

const SOURCE = Array.from({ length: 40 }, (_, k) => `* line ${k + 1}`).join('\n')
const RANGE = `* lines 28–31 of 40
28  START-OF-SELECTION.
29    PERFORM load.
30    PERFORM show.
31  END-OF-SELECTION.
`

function full(on: any, sources: Record<string, string>) {
  let reads = 0
  engine(on, e => {
    if ((e as any).action === 'read') return (e.params as any)?.start_line ? RANGE : sources[String(e.target)] ?? ''
    if (e.target === 'GET_VARIABLES') {
      if (e.params?.variable_ids) return ROW
      reads++
      return reads === 1 ? VARS_BEFORE : VARS_AFTER
    }
    const map: Record<string, string> = { LISTEN, STEP, DETACH: 'Debuggee released and the debug session closed.' }
    return map[String(e.target)] ?? ''
  })
}

test('the code around the stop shows once Claude read the program, a range over the whole read', async ($, on) => {
  full(on, { 'PROG ZDEMO_WORKLIST': SOURCE })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'read', target: 'PROG ZDEMO_WORKLIST', params: {} })
  await debugRun($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /▶ +30  \* line 30/ }))).toBeTruthy()
  expect((await ui.find({ type: 'Text', text: /24  \* line 24/ }))).toBeTruthy()
  await ui.unmount()

  // a later range read replaces those lines and keeps the rest
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'read', target: 'PROG ZDEMO_WORKLIST', params: { start_line: 28, end_line: 31 } })
  const ui2 = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui2.find({ type: 'Text', text: /▶ +30 {4}PERFORM show\./ }))).toBeTruthy()
  expect((await ui2.find({ type: 'Text', text: /24  \* line 24/ }))).toBeTruthy()
  await ui2.unmount()
})

test('without the source the pane says what to read; a class read is not taken for it', async ($, on) => {
  full(on, { 'CLAS ZCL_DEMO': SOURCE })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'read', target: 'CLAS ZCL_DEMO', params: {} })
  await debugRun($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /ask Claude to read PROG ZDEMO_WORKLIST/ }))).toBeTruthy()
  await ui.unmount()
})

test('a filter leaving one variable shows its history, and a step in it is pressed to go there', async ($, on) => {
  full(on, {})
  await debugRun($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.input({ key: 'var-filter', text: 'gt_rows', kind: 'change' })
  // GT_ROWS and GT_ROWS[1]-STATUS match: the exact name wins
  expect((await ui.find({ type: 'Text', text: /History of GT_ROWS/ }))).toBeTruthy()
  expect((await ui.find({ type: 'Button', key: 'hist-0' }))?.text).toContain('step 1: [0 lines]')
  expect((await ui.find({ type: 'Button', key: 'hist-1' }))?.text).toContain('● step 2: [2 lines]')
  expect((await ui.find({ type: 'Text', text: /P_AUART =/ }))).toBeUndefined()
  await ui.press({ key: 'hist-0' })
  expect((await ui.find({ type: 'Text', text: /📍/ }))?.text).toBe('📍 Line 29')
  await ui.press({ key: 'filter-clear' })
  expect((await ui.find({ type: 'Text', text: /P_AUART =/ }))).toBeTruthy()
  await ui.unmount()
})

test('changed here only keeps the variables that changed at this step', async ($, on) => {
  full(on, {})
  await debugRun($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'only-changed' })
  expect((await ui.find({ type: 'Text', text: /GT_ROWS = \[2 lines\]/ }))).toBeTruthy()
  expect((await ui.find({ type: 'Text', text: /P_AUART =/ }))).toBeUndefined()
  await ui.unmount()
})

test('export writes the recording as Markdown into debug-replays of the project', async ($, on) => {
  full(on, { 'PROG ZDEMO_WORKLIST': SOURCE })
  const written: { path: string; text: string }[] = []
  on('session.root', () => ({ value: '/work/proj' }))
  on('fs.write', (_: unknown, e: { path: string; text: string }) => {
    written.push({ path: e.path, text: e.text })
    return { value: undefined }
  })
  await $.session.start({ cwd: '/work/proj', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: TOOL, system: 'dev', action: 'read', target: 'PROG ZDEMO_WORKLIST', params: {} })
  await debugRun($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'export' })
  expect(written).toHaveLength(1)
  expect(written[0]!.path).toMatch(/[\\/]work[\\/]proj[\\/]debug-replays[\\/]ZDEMO_WORKLIST-\d{8}-\d{6}\.md$/)
  const text = written[0]!.text
  expect(text).toContain('# SAP debug replay: ZDEMO_WORKLIST')
  expect(text).toContain('## Step 2: line 30 (stepOver)')
  expect(text).toContain('>    30  * line 30')
  expect(text).toContain('| `GT_ROWS` | TT_ROW | [2 lines] → GT_ROWS | changed |')
  expect((await ui.find({ type: 'Text', text: /Exported: .*debug-replays/ }))).toBeTruthy()
  await ui.unmount()
})
