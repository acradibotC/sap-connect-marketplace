import { expect, test } from 'claude-code/testing'

import { addRun, askExport, planFile, previousOf, readCall, readPlan, statusOf, unplanned } from './register'
import type { Board, Run } from '../types'

const PANE = {
  plugin: 'sap-unit-test-panel',
  component: 'Pane',
  requestId: 'sap-unit-test-panel',
  props: { title: 'ABAP Unit', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const
const TOOL = 'mcp__plugin_sap-connect_sap__SAP'
const ARGS = { system: 'dev', action: 'test', target: 'CLAS ZCL_DEMO', params: { object_url: '/sap/bc/adt/oo/classes/zcl_demo' } }
const method = (name: string, alert?: object) => ({ name, executionTime: 0.01, ...(alert ? { alerts: [alert] } : {}) })
const FULL = JSON.stringify({
  ok: true,
  counts: { classes: 1, methods: 2, passed: 2, failed: 0, notRun: 0 },
  classes: [{ name: 'LTCL_RATE', testMethods: [method('ZERO_FOR_EMPTY'), method('FIVE_FROM_100')] }],
})
const FAILED = JSON.stringify({
  ok: false,
  counts: { classes: 1, methods: 2, passed: 1, failed: 1, notRun: 0 },
  onlyFailures: true,
  classes: [{ name: 'LTCL_RATE', testMethods: [method('FIVE_FROM_100', { kind: 'failedAssertion', title: "Critical Assertion Error: 'at 100'", at: 'Include: <ZCL_DEMO==CCAU> Line: <24>' })] }],
})
const PLAN = JSON.stringify({
  cases: [
    { no: 1, method: 'rate', case: 'empty cart gives 0', from: 'DD sheet Class, row 12', test: 'ltcl_rate=>zero_for_empty' },
    { no: 2, method: 'rate', case: '5 percent from 100', test: 'LTCL_RATE->FIVE_FROM_100' },
    { no: 3, method: 'rate', case: 'negative amount is refused' },
  ],
})
const none: Board = { runs: [], sel: 0, plans: {}, known: {} }
const asRun = (text: string, id: string): Run => ({ ...readCall(TOOL, ARGS, text)!, id, at: '2026-01-01T10:00:00Z' })

test('only an ABAP Unit run of the SAP tool is read', () => {
  const run = readCall(TOOL, ARGS, FULL)!
  expect([run.object, run.system, run.ok, run.failuresOnly, run.methods.length]).toEqual(['ZCL_DEMO', 'dev', true, false, 2])
  expect(run.methods[0]).toEqual({ cls: 'LTCL_RATE', name: 'ZERO_FOR_EMPTY', failed: false, title: undefined, at: undefined, seconds: 0.01 })
  expect(readCall(TOOL, { ...ARGS, target: '', params: JSON.stringify(ARGS.params) }, FULL)?.object).toBe('ZCL_DEMO')
  const failed = readCall(TOOL, ARGS, FAILED)!
  expect([failed.ok, failed.failuresOnly, failed.methods[0]!.failed, failed.methods[0]!.title]).toEqual([false, true, true, "Critical Assertion Error: 'at 100'"])
  expect(readCall(TOOL, { ...ARGS, params: { type: 'atc', object_url: 'x' } }, FULL)).toBe(undefined)
  expect(readCall(TOOL, { ...ARGS, target: 'ATC' }, FULL)).toBe(undefined)
  expect(readCall(TOOL, { ...ARGS, action: 'read' }, FULL)).toBe(undefined)
  expect(readCall(TOOL, ARGS, 'Object not found')).toBe(undefined)
  expect(readCall('Bash', ARGS, FULL)).toBe(undefined)
  const nothing = readCall(TOOL, ARGS, JSON.stringify({ ok: false, counts: { classes: 0, methods: 0, passed: 0, failed: 0, notRun: 0 }, note: 'no test class', classes: [] }))!
  expect([nothing.ok, nothing.note]).toEqual([false, 'no test class'])
})

test('a list of cases is read, and one that cannot be read says so', () => {
  const plan = readPlan(planFile('ZCL_DEMO'), PLAN)
  expect(plan.file).toBe('.sap/unit-tests/ZCL_DEMO.json')
  expect(plan.cases.map(c => c.test)).toEqual(['LTCL_RATE=>ZERO_FOR_EMPTY', 'LTCL_RATE=>FIVE_FROM_100', undefined])
  expect(plan.cases[0]!.from).toBe('DD sheet Class, row 12')
  expect(readPlan('f', '{').problem?.startsWith('not JSON')).toBe(true)
  expect(readPlan('f', '{"cases": []}').problem?.includes('no test case')).toBe(true)
})

test('a case is passed only when a run says so', () => {
  const plan = readPlan('f', PLAN)
  const full = asRun(FULL, 'r1')
  let s = addRun({ ...none, plans: { ZCL_DEMO: plan } }, full)
  expect(plan.cases.map(c => statusOf(s, full, c.test).status)).toEqual(['passed', 'passed', 'no test'])
  expect(statusOf(s, full, 'LTCL_RATE=>GONE').status).toBe('not found')

  // A later run names its failure only: the other test is known from the full run.
  const failed = asRun(FAILED, 'r2')
  s = addRun(s, failed)
  expect(plan.cases.map(c => statusOf(s, failed, c.test).status)).toEqual(['passed', 'failed', 'no test'])
  expect(previousOf(s)?.id).toBe('r1')
  expect(unplanned(failed, plan)).toEqual([])
  expect(unplanned(full, undefined).length).toBe(2)

  // Without a full run before it, a test that is not named is not called passed.
  const alone = addRun({ ...none, plans: { ZCL_DEMO: plan } }, failed)
  expect(statusOf(alone, failed, 'LTCL_RATE=>ZERO_FOR_EMPTY').status).toBe('no detail')
  for (let k = 0; k < 30; k++) s = addRun(s, asRun(FULL, 'q' + k))
  expect([s.runs.length, s.sel]).toEqual([20, 19])
  expect(askExport(failed, plan).includes('run the tests again in full first')).toBe(true)
  expect(askExport(full, undefined).includes('no list of planned cases')).toBe(true)
})

function engine(on: any, answer: () => { text: string; isError?: boolean }, plan?: string) {
  const seen = { prompts: [] as any[], stored: [] as any[] }
  on('command.register', () => ({ value: { command: 'sap-unit' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', (_: unknown, e: any) => { seen.stored.push(e); return { value: { isSet: true, version: 1 } } })
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('fs.exists', () => ({ value: plan !== undefined }))
  on('fs.read', () => ({ value: plan ?? '' }))
  on('prompt.submit', (_: unknown, e: any) => { seen.prompts.push(e); return { text: e.text } })
  on('tool.call', () => ({ result: {}, ...answer() }))
  return seen
}

declare const setTimeout: (fn: () => void, ms: number) => unknown
const settle = () => new Promise<void>(r => { setTimeout(r, 30) })
const CALL = { tool: TOOL, ...ARGS }

test('a run is drawn beside its planned cases, and the report is asked of Claude', async ($, on) => {
  let text = FULL
  const seen = engine(on, () => ({ text }), PLAN)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const answer: any = await ($ as any).tool.call(CALL)
  expect(answer.text).toBe(FULL)
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /2 of 2 test method\(s\) passed/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: /Planned cases: 3; passed 2, failed 0, without a test 1/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: /from DD sheet Class, row 12/ })) !== undefined).toBe(true)

  text = FAILED
  await ($ as any).tool.call(CALL)
  await settle()
  expect((await ui.find({ type: 'Text', text: /Planned cases: 3; passed 1, failed 1, without a test 1/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: /'at 100'/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: /Run 2\/2/ })) !== undefined).toBe(true)

  await ui.press({ key: 'prev' })
  await settle()
  expect((await ui.find({ type: 'Text', text: /Run 1\/2/ })) !== undefined).toBe(true)
  await ui.press({ key: 'export' })
  expect(seen.prompts[0].text.startsWith('Write the unit test report of ZCL_DEMO on dev')).toBe(true)
  expect(seen.stored.length > 0).toBe(true)
  await ui.unmount()
})

test('another call, or a failed one, changes nothing and goes back untouched', async ($, on) => {
  engine(on, () => ({ text: 'Object ZCL_DEMO does not exist', isError: true }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const answer: any = await ($ as any).tool.call(CALL)
  expect(answer.text).toBe('Object ZCL_DEMO does not exist')
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /No ABAP Unit run yet/ })) !== undefined).toBe(true)
  await ui.unmount()
})
