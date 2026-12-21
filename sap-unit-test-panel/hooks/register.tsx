import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Board, Case, Method, Plan, Run } from '../types'

const PANE = 'sap-unit-test-panel'
const TITLE = 'ABAP Unit'
const STORE_KEY = 'kept-1'
const MAX_RUNS = 20
/** Where the list of planned test cases of a class is kept in a project. */
export const planFile = (object: string) => `.sap/unit-tests/${object}.json`

const empty: Board = { runs: [], sel: 0, plans: {}, known: {} }
const board = atom({ plugin: 'sap-unit-test-panel', key: 'board' } as const, empty, { shape: 'board-1' })

type Api = EngineInterface

// --- what a tool call says --------------------------------------------------

const key = (cls: string, name: string) => `${cls}=>${name}`.toUpperCase()

/** Reads the answer of the SAP tool's unit test run; undefined for any other call, ATC included. */
export function readCall(tool: string, args: Record<string, unknown>, text: string): Omit<Run, 'id' | 'at'> | undefined {
  if (!tool.endsWith('__SAP') || String(args.action ?? '').toLowerCase() !== 'test') return undefined
  let p = args.params as Record<string, unknown> | string | undefined
  if (typeof p === 'string') {
    try {
      p = JSON.parse(p) as Record<string, unknown>
    } catch {
      return undefined
    }
  }
  const target = String(args.target ?? '').trim()
  if (/^atc/i.test(String(p?.type ?? '')) || /^atc$/i.test(target)) return undefined
  let j: any
  try {
    j = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!j || typeof j !== 'object' || !j.counts || typeof j.ok !== 'boolean') return undefined
  const url = String(p?.object_url ?? '')
  const object = (target.split(/\s+/)[1] ?? url.split('/').pop() ?? '').toUpperCase() || String(j.classes?.[0]?.parentName ?? '').toUpperCase()
  if (!object) return undefined
  const methods: Method[] = []
  const notes: string[] = []
  for (const c of Array.isArray(j.classes) ? j.classes : []) {
    const cls = String(c?.name ?? '').toUpperCase()
    for (const a of Array.isArray(c?.alerts) ? c.alerts : []) notes.push(`${cls}: ${String(a?.title ?? a?.kind ?? 'alert')}`)
    for (const m of Array.isArray(c?.testMethods) ? c.testMethods : []) {
      const alert = Array.isArray(m?.alerts) ? m.alerts[0] : undefined
      methods.push({
        cls,
        name: String(m?.name ?? '').toUpperCase(),
        failed: alert !== undefined,
        title: alert ? String(alert.title ?? alert.kind ?? '') : undefined,
        at: alert?.at ? String(alert.at) : undefined,
        seconds: typeof m?.executionTime === 'number' ? m.executionTime : undefined,
      })
    }
  }
  if (j.note) notes.unshift(String(j.note))
  if (Array.isArray(j.notRunClasses) && j.notRunClasses.length) notes.push('Not run: ' + j.notRunClasses.join(', '))
  const n = (v: unknown) => (typeof v === 'number' ? v : 0)
  return {
    object,
    system: String(args.system ?? ''),
    ok: j.ok,
    counts: { classes: n(j.counts.classes), methods: n(j.counts.methods), passed: n(j.counts.passed), failed: n(j.counts.failed), notRun: n(j.counts.notRun) },
    failuresOnly: j.onlyFailures === true,
    methods,
    note: notes.length ? notes.join('; ').slice(0, 600) : undefined,
  }
}

/** Reads a project's list of test cases; what cannot be read is said, not guessed. */
export function readPlan(file: string, text: string): Plan {
  try {
    const j = JSON.parse(text)
    const list: unknown[] = Array.isArray(j) ? j : Array.isArray(j?.cases) ? j.cases : []
    const cases: Case[] = []
    for (const c of list as Record<string, unknown>[]) {
      if (!c || typeof c !== 'object' || !c.case) continue
      const s = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : String(v))
      cases.push({ no: String(c.no ?? cases.length + 1), method: s(c.method), case: String(c.case), given: s(c.given), expected: s(c.expected), from: s(c.from), test: s(c.test)?.toUpperCase().replace(/\s+/g, '').replace('->', '=>') })
    }
    return cases.length ? { file, cases } : { file, cases, problem: 'no test case in it (expected {"cases": [{"no", "case", "test"}]})' }
  } catch (err) {
    return { file, cases: [], problem: 'not JSON: ' + (err instanceof Error ? err.message : String(err)).slice(0, 120) }
  }
}

// --- the state --------------------------------------------------------------

export function addRun(s: Board, run: Run): Board {
  const runs = [...s.runs, run].slice(-MAX_RUNS)
  const known = { ...s.known }
  if (!run.failuresOnly && run.methods.length) known[run.object] = run.methods.map(m => key(m.cls, m.name))
  return { ...s, runs, sel: runs.length - 1, known, confirmClear: undefined }
}

export type Status = 'passed' | 'failed' | 'no test' | 'not found' | 'no detail'

/**
 * What a run says about one test. A run that lists failures only does not name
 * the tests that passed: one is taken as passed only when an earlier full run
 * of the class had it, and nothing was left out of this one.
 */
export function statusOf(s: Board, run: Run, test: string | undefined): { status: Status; m?: Method } {
  if (!test) return { status: 'no test' }
  const m = run.methods.find(x => key(x.cls, x.name) === test)
  if (m) return { status: m.failed ? 'failed' : 'passed', m }
  if (!run.failuresOnly) return { status: 'not found' }
  if (run.counts.methods === 0 || run.counts.notRun > 0) return { status: 'no detail' }
  return { status: s.known[run.object]?.includes(test) ? 'passed' : 'no detail' }
}

/** The run of the same class before the one shown. */
export function previousOf(s: Board): Run | undefined {
  const run = s.runs[s.sel]
  for (let k = s.sel - 1; run && k >= 0; k--) if (s.runs[k]!.object === run.object && s.runs[k]!.system === run.system) return s.runs[k]
  return undefined
}

/** The tests of a run that no planned case names. */
export function unplanned(run: Run, plan: Plan | undefined): Method[] {
  const named = new Set((plan?.cases ?? []).map(c => c.test))
  return run.methods.filter(m => !named.has(key(m.cls, m.name)))
}

export function askExport(run: Run, plan: Plan | undefined): string {
  return [
    `Write the unit test report of ${run.object} on ${run.system || 'the system'} as an Excel file in the project's format (skills sap-unit-test and excel-spec-writer).`,
    '',
    `(Run of ${run.at}: ${run.counts.methods} test method(s), ${run.counts.passed} passed, ${run.counts.failed} failed, ${run.counts.notRun} not run.` +
      (plan?.cases.length ? ` The planned cases are in ${plan.file}.` : ' There is no list of planned cases for this class yet.') +
      (run.failuresOnly ? ' That run listed failures only: run the tests again in full first, so every case has its own result.' : '') +
      ')',
  ].join('\n')
}

const newId = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

async function keep($: Api) {
  const s = await read($, board)
  await $.store.set(STORE_KEY, { runs: s.runs, known: s.known })
}

async function loadPlan($: Api, object: string) {
  const file = planFile(object)
  let plan: Plan | undefined
  try {
    if (await $.fs.exists(file)) plan = readPlan(file, String(await $.fs.read(file)))
  } catch (err) {
    plan = { file, cases: [], problem: String(err).slice(0, 160) }
  }
  await update($, board, s => {
    const plans = { ...s.plans }
    if (plan) plans[object] = plan
    else delete plans[object]
    return { ...s, plans }
  })
}

const hhmm = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return isNaN(+d) ? '' : `${p(d.getHours())}:${p(d.getMinutes())}`
}

// --- hooks ------------------------------------------------------------------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'sap-unit', description: 'Show the ABAP Unit runs Claude made, with the planned test cases' })
    if ((await read($, board)).runs.length === 0) {
      try {
        const kept = (await $.store.get(STORE_KEY)) as { runs?: Run[]; known?: Record<string, string[]> } | undefined
        if (Array.isArray(kept?.runs) && kept.runs.length > 0) await update($, board, () => ({ ...empty, runs: kept.runs!, known: kept.known ?? {}, sel: kept.runs!.length - 1 }))
      } catch {}
    }
    return next(e)
  })

  on('command.run', { command: 'sap-unit' }, async $ => {
    const s = await read($, board)
    const run = s.runs[s.sel]
    if (run) await loadPlan($, run.object)
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: run ? `ABAP Unit: ${run.object}, ${s.runs.length} run(s) kept.` : 'ABAP Unit opened; no test has been run yet.' }
  })

  // Watches the test action of any server whose tool is named SAP (mcp__<server>__SAP).
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    try {
      const seen = ran.isError === true ? undefined : readCall(String(e.tool), e as unknown as Record<string, unknown>, typeof ran.text === 'string' ? ran.text : '')
      if (seen) {
        await update($, board, s => addRun(s, { ...seen, id: newId(), at: new Date().toISOString() }))
        await loadPlan($, seen.object)
        void keep($).catch(() => {})
        void $.ui.open({ id: PANE, title: TITLE })
        $.ui.toast(`${seen.object}: ${seen.counts.passed}/${seen.counts.methods} passed` + (seen.counts.failed ? `, ${seen.counts.failed} failed` : ''))
      }
    } catch {
      // a bystander: the tool's answer goes back untouched
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const s = await read($, board)
    const run = s.runs[s.sel]
    if (!run) {
      return (
        <Box flexDirection="column" gap={1}>
          <Text dimColor>No ABAP Unit run yet.</Text>
          <Text dimColor>Ask Claude to run the unit tests of a class: each run shows here, beside the planned test cases when the project has a list for the class ({planFile('<CLASS>')}).</Text>
        </Box>
      )
    }
    const plan = s.plans[run.object]
    const before = previousOf(s)
    const mark = (st: string) => (st === 'passed' ? '✓' : st === 'failed' ? '✗' : st === 'no test' ? '○' : '?')
    const tone = (st: string) => (st === 'passed' ? 'success' : st === 'failed' ? 'error' : 'warning')
    const cases = plan?.cases ?? []
    const rows = cases.map(c => ({ c, ...statusOf(s, run, c.test) }))
    const was = (test: string | undefined) => (before && test ? statusOf(s, before, test).status : undefined)
    const extra = unplanned(run, plan)
    const count = (st: string) => rows.filter(r => r.status === st).length

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold>{run.object}{run.system ? ` on ${run.system}` : ''}</Text>
          <Text color={run.ok ? 'success' : 'error'}>
            {run.ok ? 'All passed' : run.counts.methods === 0 ? 'Nothing ran' : 'Not all passed'}: {run.counts.passed} of {run.counts.methods} test method(s) passed, {run.counts.failed} failed, {run.counts.notRun} not run
          </Text>
          <Text dimColor>Run {s.sel + 1}/{s.runs.length} at {hhmm(run.at)}{run.failuresOnly ? '; the answer listed failures only' : ''}</Text>
          {run.note && <Text color="warning">{run.note}</Text>}
        </Box>

        <Box flexDirection="row" gap={1}>
          <Button key="prev" label="‹ Earlier" variant="secondary" disabled={s.sel === 0} onPress={() => update($, board, y => ({ ...y, sel: Math.max(0, y.sel - 1) }))} />
          <Button key="next" label="Later ›" variant="secondary" disabled={s.sel >= s.runs.length - 1} onPress={() => update($, board, y => ({ ...y, sel: Math.min(y.runs.length - 1, y.sel + 1) }))} />
          <Button key="reload" label="Reload cases" variant="secondary" onPress={() => loadPlan($, run.object)} />
          <Button
            key="export"
            label="Report as Excel"
            variant="secondary"
            onPress={() => {
              void $.prompt
                .submit({ text: askExport(run, plan), asUser: true, consent: 'Sent a request for the unit test report to Claude' })
                .catch((err: unknown) => $.ui.toast('Not sent: ' + (err instanceof Error ? err.message : String(err))))
              $.ui.toast('Sent to Claude')
            }}
          />
        </Box>

        {plan?.problem && <Text color="warning">{plan.file}: {plan.problem}</Text>}
        {!plan && <Text dimColor>No list of planned cases for this class ({planFile(run.object)}): the tests of the run are listed below.</Text>}

        {cases.length > 0 && (
          <Box flexDirection="column">
            <Text bold>
              Planned cases: {cases.length}; passed {count('passed')}, failed {count('failed')}, without a test {count('no test')}
              {count('not found') + count('no detail') > 0 ? `, unclear ${count('not found') + count('no detail')}` : ''}
            </Text>
            {rows.map(r => (
              <Box key={'c' + r.c.no} flexDirection="column">
                <Text>
                  <Text color={tone(r.status)}>{mark(r.status)} </Text>
                  {r.c.no}. {r.c.method ? r.c.method + ': ' : ''}{r.c.case}
                  <Text dimColor>  {r.status}{was(r.c.test) && was(r.c.test) !== r.status ? ` (was ${was(r.c.test)})` : ''}{r.c.test ? '  ' + r.c.test : ''}</Text>
                </Text>
                {r.c.from && <Text dimColor>    from {r.c.from}</Text>}
                {r.m?.failed && <Text color="error">    {r.m.title}{r.m.at ? '  ' + r.m.at : ''}</Text>}
                {r.status === 'not found' && <Text color="warning">    the run has no test of this name</Text>}
                {r.status === 'no detail' && <Text dimColor>    this run named failures only; run in full once to see each test</Text>}
              </Box>
            ))}
          </Box>
        )}

        {extra.length > 0 && (
          <Box flexDirection="column">
            <Text bold>{cases.length ? 'Tests no planned case names' : 'Tests'}: {extra.length}</Text>
            {extra.map(m => (
              <Box key={'m' + key(m.cls, m.name)} flexDirection="column">
                <Text>
                  <Text color={m.failed ? 'error' : 'success'}>{m.failed ? '✗' : '✓'} </Text>
                  {m.cls}=&gt;{m.name}
                  {m.seconds !== undefined && <Text dimColor>  {m.seconds}s</Text>}
                </Text>
                {m.failed && <Text color="error">    {m.title}{m.at ? '  ' + m.at : ''}</Text>}
              </Box>
            ))}
          </Box>
        )}

        <Box flexDirection="row" gap={1}>
          {s.confirmClear ? (
            <>
              <Text>Forget all {s.runs.length} run(s)?</Text>
              <Button key="clear-yes" label="Forget" variant="secondary" onPress={async () => { await update($, board, () => empty); await keep($) }} />
              <Button key="clear-no" label="Keep" variant="secondary" onPress={() => update($, board, y => ({ ...y, confirmClear: undefined }))} />
            </>
          ) : (
            <Button key="clear" label="Clear runs" variant="secondary" onPress={() => update($, board, y => ({ ...y, confirmClear: true }))} />
          )}
        </Box>
      </Box>
    )
  })
}
