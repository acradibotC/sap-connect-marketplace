import { expect, test } from 'claude-code/testing'

import { addRun, askText, boxOf, previousOf, readCall, wanted } from './register'
import type { Preview, Run } from '../types'

const PANE = {
  plugin: 'sap-smartform-preview',
  component: 'Pane',
  requestId: 'sap-smartform-preview',
  props: { title: 'SAP Smart Form', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const
const TOOL = 'mcp__plugin_sap-connect_sap__SAP'
const OK = 'Smart Form ZSF_X stored and generated: /1BCDWB/SF00000001.\nRan: 2 page(s), PDF 9000 bytes written to C:/work/x.pdf.'
const run = (id: string, form: string, pages: number): Run => ({ id, form, system: 'dev', at: '2026-01-01T10:00:00Z', pages, pdf: `/d/${id}.pdf`, source: `C:/${id}.pdf` })
const none: Preview = { runs: [], sel: 0, page: 1, samplePage: 1, zoom: 1, x: 0, y: 0, beside: 'none', samples: {}, shots: {} }

test('only the smartform command of the SAP tool is read', () => {
  const args = { system: 'dev', action: 'system', params: { type: 'smartform', form: 'zsf_x', xml_file: 'C:/work/x.xml', pdf_file: 'C:/work/x.pdf' } }
  expect(readCall(TOOL, args, OK, false)?.ran).toEqual({ form: 'ZSF_X', system: 'dev', pages: 2, pdf: 'C:/work/x.pdf', xml: 'C:/work/x.xml' })
  expect(readCall(TOOL, { ...args, params: JSON.stringify(args.params) }, OK, false)?.ran?.pages).toBe(2)
  expect(readCall(TOOL, args, 'Generation failed: window MAIN', true)).toEqual({ problem: 'ZSF_X: Generation failed: window MAIN' })
  expect(readCall(TOOL, { ...args, params: { ...args.params, delete: true } }, 'gone', false)).toBe(undefined)
  expect(readCall(TOOL, { ...args, params: { type: 'info' } }, OK, false)).toBe(undefined)
  expect(readCall('Bash', args, OK, false)).toBe(undefined)
})

test('a debugged Smart Form is recognized by its answer', () => {
  const args = { system: 'dev', action: 'debug', target: 'DETACH', params: {} }
  const text = 'Debuggee released and the debug session closed.\nThe program RUN started: it finished. Output:\nSmart Form ZSF_X ran under the debugger.\nRan: 1 page(s), PDF 104099 bytes written to C:/work/d.pdf.'
  expect(readCall(TOOL, args, text, false)).toEqual({ ran: { form: 'ZSF_X', system: 'dev', pages: 1, pdf: 'C:/work/d.pdf', debug: true }, again: false })
  expect(readCall(TOOL, { ...args, target: 'RUN_RESULT' }, text, false)?.again).toBe(true)
  expect(readCall(TOOL, args, 'Debuggee released and the debug session closed.', false)).toBe(undefined)
})

test('a new run of the same form keeps the place looked at; another form starts over', () => {
  let s = addRun(none, run('r1', 'ZSF_X', 3))
  s = { ...s, page: 3, zoom: 2, x: 1, y: 0.5 }
  s = addRun(s, run('r2', 'ZSF_X', 2))
  expect([s.sel, s.page, s.zoom, s.x]).toEqual([1, 2, 2, 1])
  expect(previousOf(s)?.id).toBe('r1')
  expect(wanted({ ...s, beside: 'previous' }).side?.key).toBe('r1-p2-z2-100-50')
  s = addRun({ ...s, samples: { ZSF_Y: { path: 'C:/y.png', id: 's1' } } }, run('r3', 'ZSF_Y', 1))
  expect([s.page, s.zoom, s.beside]).toEqual([1, 1, 'sample'])
  expect(wanted(s).side?.from).toBe('C:/y.png')
  for (let k = 0; k < 20; k++) s = addRun(s, run('q' + k, 'ZSF_Y', 1))
  expect([s.runs.length, s.sel]).toEqual([12, 11])
})

test('a page keeps its proportions, and the request names what is seen', () => {
  expect(boxOf({ width: 1000, height: 1414 }, 60)).toEqual({ columns: 60, rows: 42 })
  expect(boxOf({ width: 10, height: 9000 }, 60).rows).toBe(255)
  const s = addRun(none, { ...run('r1', 'ZSF_X', 2), xml: 'C:/x.xml' })
  const text = askText(s, ' wider column ', { file: '/d/a.png', pages: 2, width: 1, height: 1 })
  for (const part of ['wider column\n\n(Smart Form ZSF_X on dev; page 1 of 2', 'C:/r1.pdf', 'C:/x.xml', '/d/a.png', 'run it again with pdf_file']) expect(text.includes(part)).toBe(true)
  expect(askText(addRun(none, { ...run('r1', 'a.pdf', 1), system: '' }), 'why?').includes('run it again')).toBe(false)
})

function engine(on: any, answer: () => { text: string; isError?: boolean }) {
  const seen = { runs: [] as string[][], prompts: [] as any[], stored: [] as any[], dialog: Promise.resolve() as Promise<void> }
  on('command.register', () => ({ value: { command: 'sap-form' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', (_: unknown, e: any) => { seen.stored.push(e); return { value: { isSet: true, version: 1 } } })
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: 'C:\\data' } }))
  on('fs.copy', () => ({ value: undefined }))
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: { base64: 'iVBORw0KGgo=' } }))
  on('fs.write', () => ({ value: undefined }))
  on('process.run', async (_: unknown, e: any) => {
    seen.runs.push([...e.argv])
    const pick = e.argv.includes('-Pick')
    if (pick) await seen.dialog
    return { value: { exitCode: 0, stdout: pick ? '{"path":"C:\\\\s\\\\sample.png"}\r\n' : '{"pages":2,"page":1,"width":1000,"height":1414,"bytes":9}\r\n', stderr: '' } }
  })
  on('prompt.submit', (_: unknown, e: any) => { seen.prompts.push(e); return { text: e.text } })
  on('tool.call', () => ({ result: {}, ...answer() }))
  return seen
}

declare const setTimeout: (fn: () => void, ms: number) => unknown
const settle = () => new Promise<void>(r => { setTimeout(r, 30) })
const CALL = { tool: TOOL, system: 'dev', action: 'system', params: { type: 'smartform', form: 'ZSF_X', pdf_file: 'C:/work/x.pdf' } }

test('a run is drawn, pages turn, a sample stands beside, and a wish goes to Claude', async ($, on) => {
  const seen = engine(on, () => ({ text: OK }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const answer: any = await ($ as any).tool.call(CALL)
  expect(answer.text).toBe(OK)
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Page 1\/2/ }))?.text).toBe('Page 1/2')
  expect((await ui.find({ type: 'Image' })) !== undefined).toBe(true)

  await ui.press({ key: 'next' })
  await settle()
  expect((await ui.find({ type: 'Text', text: /Page 2\/2/ }))?.text).toBe('Page 2/2')
  expect(seen.runs.at(-1)!.join(' ').includes('-Page 2')).toBe(true)
  await ui.press({ key: 'zoom-in' })
  await settle()
  await ui.press({ key: 'down' })
  await settle()
  expect(seen.runs.at(-1)!.join(' ').includes('-Zoom 2 -X 0 -Y 0.5')).toBe(true)

  // The dialog is still open when the press has been answered.
  let close = () => {}
  seen.dialog = new Promise<void>(r => { close = r })
  await ui.press({ key: 'choose' })
  await ui.press({ key: 'choose' })
  expect(seen.runs.filter(r => r.includes('-Pick')).length).toBe(1)
  expect((await ui.find({ type: 'Text', text: /Sample: sample\.png/ })) !== undefined).toBe(false)
  close()
  await settle()
  expect((await ui.find({ type: 'Text', text: /Sample: sample\.png/ })) !== undefined).toBe(true)

  await ui.input({ key: 'ask', text: 'wider', kind: 'submit' })
  expect(seen.prompts[0].text.startsWith('wider\n\n(Smart Form ZSF_X on dev; page 2 of 2; PDF C:/work/x.pdf')).toBe(true)
  await ui.unmount()
})

test('a failed run shows its error and leaves the answer alone', async ($, on) => {
  engine(on, () => ({ text: 'Generation failed: window MAIN', isError: true }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const answer: any = await ($ as any).tool.call(CALL)
  expect(answer.text).toBe('Generation failed: window MAIN')
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /window MAIN/ })) !== undefined).toBe(true)
    await ui.unmount()
  }
})
