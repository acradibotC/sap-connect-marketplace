import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Beside, Preview, Run, Sample, Shot } from '../types'

const PANE = 'sap-smartform-preview'
const TITLE = 'SAP Smart Form'
const STORE_KEY = 'kept-1'
const MAX_RUNS = 12

const empty: Preview = { runs: [], sel: 0, page: 1, samplePage: 1, zoom: 1, x: 0, y: 0, beside: 'none', samples: {}, shots: {} }
const preview = atom({ plugin: 'sap-smartform-preview', key: 'preview' } as const, empty, { shape: 'preview-1' })

type Api = EngineInterface

// --- what a tool call says --------------------------------------------------

const RAN = /Ran: (\d+) page\(s\), PDF \d+ bytes written to (.+)\.\s*$/m

/** What a debugged Smart Form's run adds to the answer of DETACH, STEP, RUN or RUN_RESULT. */
const DEBUGGED = /^Smart Form (\S+) ran under the debugger\.\s*$/m

type Seen = { ran?: { form: string; system: string; pages: number; pdf: string; xml?: string; debug?: boolean }; again?: boolean; problem?: string }

/** Reads an answer of the SAP tool's smartform command, or of a debug session that ran a Smart Form; undefined for any other call. */
export function readCall(tool: string, args: Record<string, unknown>, text: string, isError: boolean): Seen | undefined {
  if (!tool.endsWith('__SAP')) return undefined
  const action = String(args.action ?? '').toLowerCase()
  if (action === 'debug') {
    const form = DEBUGGED.exec(text)?.[1]
    const ran = RAN.exec(text)
    if (!form || !ran) return undefined
    return {
      ran: { form: form.toUpperCase(), system: String(args.system ?? ''), pages: Number(ran[1]), pdf: ran[2]!.trim(), debug: true },
      // RUN_RESULT tells again what DETACH may have told.
      again: String(args.target ?? '').toUpperCase() === 'RUN_RESULT',
    }
  }
  if (action !== 'system') return undefined
  let p = args.params as Record<string, unknown> | string | undefined
  if (typeof p === 'string') {
    try {
      p = JSON.parse(p) as Record<string, unknown>
    } catch {
      return undefined
    }
  }
  if (String(p?.type ?? args.target ?? '').toLowerCase() !== 'smartform' || p?.delete === true || p?.export_file) return undefined
  const form = String(p?.form ?? '').trim().toUpperCase()
  const m = RAN.exec(text)
  const out: Seen = {}
  if (m) out.ran = { form, system: String(args.system ?? ''), pages: Number(m[1]), pdf: m[2]!.trim(), xml: p?.xml_file ? String(p.xml_file) : undefined }
  if (isError) out.problem = `${form || 'Smart Form'}: ${text.trim().slice(0, 600) || 'the run failed'}`
  return out.ran || out.problem ? out : undefined
}

// --- the state --------------------------------------------------------------

/** Adds a run and shows it. The page and the zoom stay when it is the same form, so a change is seen where the person was looking. */
export function addRun(s: Preview, run: Run): Preview {
  const before = s.runs[s.sel]
  const same = before?.form === run.form
  const runs = [...s.runs, run].slice(-MAX_RUNS)
  const page = same ? Math.min(s.page, Math.max(1, run.pages)) : 1
  const beside: Beside = same ? s.beside : s.samples[run.form] ? 'sample' : 'none'
  return { ...s, runs, sel: runs.length - 1, page, beside, problem: undefined, confirmClear: false, ...(same ? {} : { zoom: 1, x: 0, y: 0, samplePage: 1 }) }
}

/** The run of the same form before the selected one. */
export function previousOf(s: Preview): Run | undefined {
  const now = s.runs[s.sel]
  return now && s.runs.slice(0, s.sel).reverse().find(r => r.form === now.form)
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

type Want = { key: string; from: string; page: number; zoom: number; x: number; y: number }

const want = (id: string, from: string, page: number, s: Preview): Want => {
  const [x, y] = s.zoom > 1 ? [s.x, s.y] : [0, 0]
  return { key: `${id}-p${page}-z${s.zoom}-${Math.round(x * 100)}-${Math.round(y * 100)}`, from, page, zoom: s.zoom, x, y }
}

/** The pictures the pane shows for a state: the run, and what stands beside it. */
export function wanted(s: Preview): { main?: Want; side?: Want } {
  const run = s.runs[s.sel]
  if (!run) return {}
  const main = want(run.id, run.pdf, s.page, s)
  if (s.beside === 'previous') {
    const p = previousOf(s)
    return { main, side: p && want(p.id, p.pdf, Math.min(s.page, Math.max(1, p.pages)), s) }
  }
  const sample = s.beside === 'sample' ? s.samples[run.form] : undefined
  return { main, side: sample && want(sample.id, sample.path, s.samplePage, s) }
}

/** The box of a picture, in cells about twice as tall as wide. */
export function boxOf(shot: { width: number; height: number }, columns: number): { columns: number; rows: number } {
  const c = clamp(Math.floor(columns), 10, 255)
  return { columns: c, rows: clamp(Math.round((c * shot.height) / shot.width / 2), 4, 255) }
}

export function askText(s: Preview, wish: string, shot?: Shot): string {
  const run = s.runs[s.sel]
  if (!run) return wish
  const sample = s.samples[run.form]
  const facts = [
    run.system ? `Smart Form ${run.form} on ${run.system}` : run.form,
    `page ${s.page} of ${run.pages}`,
    `PDF ${run.source}`,
    run.xml ? `form XML ${run.xml}` : '',
    shot && !shot.error ? `picture of the part I am looking at ${shot.file}` : '',
    sample ? `sample it should look like ${sample.path}` : '',
  ].filter(Boolean)
  return `${wish.trim()}\n\n(${facts.join('; ')}. ${run.system ? 'Change the form, run it again with pdf_file, and check the result.' : ''})`.replace(/ \)$/, ')')
}

// --- files and processes ----------------------------------------------------

let dataDir: string | undefined
const pictures = new Map<string, string>() // file → base64, the few last drawn
const drawing = new Map<string, Promise<void>>()
let choosing = false

async function data($: Api): Promise<string> {
  if (!dataDir) dataDir = String((await $.process.hookEnv()).CLAUDE_PLUGIN_DATA).replace(/\\/g, '/').replace(/\/+$/, '')
  return dataDir
}

async function script($: Api, args: string[], timeoutMs: number): Promise<Record<string, any>> {
  const argv = ['powershell.exe', '-NoProfile', ...(args[0] === '-Pick' ? ['-STA'] : ['-NonInteractive']), '-ExecutionPolicy', 'Bypass', '-File', `${$.plugin.root}/scripts/render.ps1`, ...args]
  const { stdout, stderr } = await $.process.run(argv, { timeoutMs })
  const line = String(stdout).trim().split(/\r?\n/).pop() ?? ''
  try {
    return JSON.parse(line)
  } catch {
    return { error: String(stderr).trim().slice(0, 300) || 'the page could not be drawn' }
  }
}

async function draw($: Api, w: Want): Promise<Shot> {
  const file = `${await data($)}/${w.key}.png`
  const none = { file, pages: 0, width: 1, height: 1 }
  try {
    const r = await script($, ['-In', w.from, '-Out', file, '-Page', String(w.page), '-Zoom', String(w.zoom), '-X', String(w.x), '-Y', String(w.y)], 60_000)
    if (r.error) return { ...none, error: String(r.error) }
    pictures.delete(file)
    return { file, pages: Number(r.pages), width: Number(r.width), height: Number(r.height) }
  } catch (err) {
    return { ...none, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Draws whatever the pane now wants and does not have. */
async function ensure($: Api): Promise<void> {
  const w = wanted(await read($, preview))
  const have = (await read($, preview)).shots
  await Promise.all(
    [w.main, w.side].map(async one => {
      if (!one || (have[one.key] && !have[one.key]!.error)) return
      let work = drawing.get(one.key)
      if (!work) {
        work = (async () => {
          const shot = await draw($, one)
          await update($, preview, s => ({ ...s, shots: { ...s.shots, [one.key]: shot } }))
        })().finally(() => drawing.delete(one.key))
        drawing.set(one.key, work)
      }
      await work
    }),
  )
}

async function picture($: Api, file: string): Promise<string | undefined> {
  const kept = pictures.get(file)
  if (kept) return kept
  try {
    const { base64 } = await $.fs.read(file, { as: 'bytes' })
    pictures.set(file, base64)
    while (pictures.size > 6) pictures.delete(pictures.keys().next().value!)
    return base64
  } catch {
    return undefined
  }
}

async function keep($: Api): Promise<void> {
  const { runs, samples } = await read($, preview)
  try {
    await $.store.set(STORE_KEY, { runs, samples })
  } catch {}
}

/** Changes the state; the pictures it needs are drawn after it, since a press must be answered within ten seconds. */
async function change($: Api, fn: (s: Preview) => Preview): Promise<void> {
  const before = await read($, preview)
  await update($, preview, fn)
  const after = await read($, preview)
  if (before.runs !== after.runs || before.samples !== after.samples) {
    await keep($)
    await sweep($, before, after)
  }
  void ensure($).catch(() => undefined)
}

/** Removes the copies and pictures of runs that are no longer kept. */
async function sweep($: Api, before: Preview, after: Preview): Promise<void> {
  const left = new Set(after.runs.map(r => r.id))
  const gone = before.runs.filter(r => !left.has(r.id)).map(r => r.id)
  if (gone.length === 0) return
  try {
    const dir = await data($)
    for (const f of await $.fs.list(dir)) {
      if (f.kind === 'file' && gone.some(id => f.name === `${id}.pdf` || f.name.startsWith(`${id}-p`))) await $.fs.remove(`${dir}/${f.name}`).catch(() => undefined)
    }
  } catch {}
}

const newId = (letter: string) => `${letter}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p

async function take($: Api, r: NonNullable<Seen['ran']>): Promise<void> {
  const id = newId('r')
  const pdf = `${await data($)}/${id}.pdf`
  await $.fs.copy(r.pdf, pdf)
  await change($, s => addRun(s, { id, form: r.form, system: r.system, at: new Date().toISOString(), pages: r.pages, pdf, source: r.pdf, xml: r.xml, ...(r.debug ? { debug: true } : {}) }))
}

async function setSample($: Api, form: string, path: string): Promise<void> {
  const p = path.trim().replace(/^["']|["']$/g, '')
  if (!p) return
  if (!(await $.fs.exists(p).catch(() => false))) {
    $.ui.toast('No such file: ' + p)
    return
  }
  const sample: Sample = { path: p, id: newId('s') }
  await change($, s => ({
    ...s,
    samples: { ...s.samples, [form]: sample },
    // The person may have turned to another form while the dialog was open.
    ...(s.runs[s.sel]?.form === form ? { beside: 'sample' as const, samplePage: 1 } : {}),
  }))
}

const hhmm = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return isNaN(+d) ? '' : `${p(d.getHours())}:${p(d.getMinutes())}`
}

// --- hooks ------------------------------------------------------------------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'sap-form', description: 'Show the Smart Form Claude last ran, or a PDF: /sap-form [file.pdf]' })
    if ((await read($, preview)).runs.length === 0) {
      try {
        const kept = (await $.store.get(STORE_KEY)) as { runs?: Run[]; samples?: Record<string, Sample> } | undefined
        if (Array.isArray(kept?.runs) && kept.runs.length > 0) {
          await update($, preview, () => ({ ...empty, runs: kept.runs!, samples: kept.samples ?? {}, sel: kept.runs!.length - 1 }))
        }
      } catch {}
    }
    return next(e)
  })

  on('command.run', { command: 'sap-form' }, async ($, e) => {
    const file = e.args.trim().replace(/^["']|["']$/g, '')
    if (file) {
      if (!/\.pdf$/i.test(file) || !(await $.fs.exists(file).catch(() => false))) return { text: `SAP Smart Form: ${file} is not a PDF that can be read.` }
      await take($, { form: baseName(file), system: '', pages: 0, pdf: file })
      await ensure($)
      const s = await read($, preview)
      const pages = s.shots[wanted(s).main?.key ?? '']?.pages ?? 0
      await update($, preview, y => ({ ...y, runs: y.runs.map((r, k) => (k === y.sel ? { ...r, pages } : r)) }))
      await keep($)
    } else {
      void ensure($)
    }
    await $.ui.open({ id: PANE, title: TITLE })
    const s = await read($, preview)
    const run = s.runs[s.sel]
    return { text: run ? `SAP Smart Form: ${run.form}, ${s.runs.length} run(s) kept.` : 'SAP Smart Form opened; no form has been run yet.' }
  })

  // Watches the smartform command of any vsp server (mcp__<server>__SAP).
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    try {
      const seen = readCall(String(e.tool), e as unknown as Record<string, unknown>, typeof ran.text === 'string' ? ran.text : '', ran.isError === true)
      const last = seen?.again ? (await read($, preview)).runs.at(-1) : undefined
      if (seen?.ran && last && last.source === seen.ran.pdf) return ran
      if (seen?.ran) {
        // The tool's answer does not wait for the pictures.
        void $.ui.open({ id: PANE, title: TITLE })
        $.ui.toast(`${seen.ran.form}: ${seen.ran.pages} page${seen.ran.pages === 1 ? '' : 's'}, /sap-form shows it`)
        void take($, seen.ran)
          .then(() => (seen.problem ? update($, preview, s => ({ ...s, problem: seen.problem })) : undefined))
          .catch((err: unknown) => $.ui.log('sap-smartform-preview: ' + String(err), { to: 'debug' }))
      } else if (seen?.problem) {
        await update($, preview, s => ({ ...s, problem: seen.problem }))
      }
    } catch {
      // a bystander: the tool's answer goes back untouched
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Image } = $.ui.resolve(e)
    const s = await read($, preview)
    const run = s.runs[s.sel]
    const problem = s.problem && (
      <Box flexDirection="column" borderStyle="round" borderColor="error" paddingX={1}>
        <Text color="error" bold>The last run failed</Text>
        <Text>{s.problem}</Text>
        <Button key="problem-ok" label="Dismiss" variant="secondary" onPress={() => update($, preview, y => ({ ...y, problem: undefined }))} />
      </Box>
    )

    if (!run) {
      return (
        <Box flexDirection="column" gap={1}>
          {problem}
          <Text dimColor>No Smart Form has been run yet.</Text>
          <Text dimColor>Ask Claude to build or run one with a PDF: each run shows here. /sap-form file.pdf opens a PDF you have.</Text>
        </Box>
      )
    }

    const w = wanted(s)
    const main = w.main && s.shots[w.main.key]
    const side = w.side && s.shots[w.side.key]
    const pages = Math.max(run.pages, main?.pages ?? 0, 1)
    const before = previousOf(s)
    const sample = s.samples[run.form]
    const total = Math.max(24, (e.props.bodyColumns ?? 60) - 2)
    const row = s.beside !== 'none' && total >= 90
    const columns = row ? Math.floor((total - 2) / 2) : total
    const step = s.zoom > 1 ? 0.5 / (s.zoom - 1) : 0
    const move = (dx: number, dy: number) => change($, y => ({ ...y, x: clamp(y.x + dx * step, 0, 1), y: clamp(y.y + dy * step, 0, 1) }))

    const leaf = async (key: string, title: string, shot: Shot | undefined) => {
      const png = shot && !shot.error ? await picture($, shot.file) : undefined
      return (
        <Box key={key} flexDirection="column">
          <Text dimColor>{title}</Text>
          {!shot && <Text dimColor>Drawing the page…</Text>}
          {shot?.error && <Text color="error">{'The page could not be drawn: ' + shot.error}</Text>}
          {shot && !shot.error && (png
            ? <Box borderStyle="round" borderColor="promptBorder"><Image key={key + '-image'} source={{ png }} {...boxOf(shot, columns - 2)} alt={title} /></Box>
            : <Button key={key + '-again'} label="Draw again" onPress={() => change($, y => ({ ...y, shots: {} }))} />)}
        </Box>
      )
    }

    const sideTitle = s.beside === 'sample'
      ? `Sample: ${sample ? baseName(sample.path) : ''}${side && side.pages > 1 ? `, page ${s.samplePage}/${side.pages}` : ''}`
      : before ? `Run before, ${hhmm(before.at)}` : ''
    const mainLeaf = await leaf('main', `${run.form}, ${hhmm(run.at)}${run.debug ? ', the debugged run' : ''}`, main)
    const sideLeaf = w.side ? await leaf('side', sideTitle, side) : undefined
    const pick = (b: Beside) => change($, y => ({ ...y, beside: y.beside === b ? 'none' : b }))
    // The dialog stays open as long as the person needs, so the press does not wait for it.
    const choose = () => {
      if (choosing) return
      choosing = true
      void script($, ['-Pick', '-Title', `Sample for ${run.form}`], 600_000)
        .then(async r => {
          if (r.error) $.ui.toast('Sample: ' + r.error)
          else if (r.path) await setSample($, run.form, String(r.path))
        })
        .catch(() => $.ui.toast('Sample: the file dialog was closed without an answer'))
        .finally(() => { choosing = false })
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
          <Text bold>{run.form}</Text>
          <Text dimColor>{[run.system, `${pages} page${pages === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</Text>
          {run.debug && <Text dimColor>· printed by the debugged run; /sap-replay has its steps</Text>}
        </Box>
        {problem}
        {before && before.pages > 0 && run.pages > 0 && before.pages !== run.pages && (
          <Text color="warning">{`${run.pages} page${run.pages === 1 ? '' : 's'} now, ${before.pages} in the run before.${run.pages > before.pages ? ' The main window may overflow.' : ''}`}</Text>
        )}

        <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
          <Button key="prev" label="◀" variant="secondary" onPress={() => change($, y => ({ ...y, page: clamp(y.page - 1, 1, pages) }))} />
          <Text>{`Page ${s.page}/${pages}`}</Text>
          <Button key="next" label="▶" variant="secondary" onPress={() => change($, y => ({ ...y, page: clamp(y.page + 1, 1, pages) }))} />
          <Button key="zoom-out" label="−" variant="secondary" onPress={() => change($, y => ({ ...y, zoom: clamp(y.zoom - 1, 1, 3) }))} />
          <Text>{s.zoom === 1 ? 'Whole page' : `${s.zoom}×`}</Text>
          <Button key="zoom-in" label="+" variant="secondary" onPress={() => change($, y => ({ ...y, zoom: clamp(y.zoom + 1, 1, 3) }))} />
          {s.zoom > 1 && <Button key="left" label="←" variant="secondary" onPress={() => move(-1, 0)} />}
          {s.zoom > 1 && <Button key="right" label="→" variant="secondary" onPress={() => move(1, 0)} />}
          {s.zoom > 1 && <Button key="up" label="↑" variant="secondary" onPress={() => move(0, -1)} />}
          {s.zoom > 1 && <Button key="down" label="↓" variant="secondary" onPress={() => move(0, 1)} />}
        </Box>

        <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
          {sample && <Button key="beside-sample" label={s.beside === 'sample' ? 'Hide the sample' : 'Show the sample'} variant="secondary" onPress={() => pick('sample')} />}
          {before && <Button key="beside-previous" label={s.beside === 'previous' ? 'Hide the run before' : 'Show the run before'} variant="secondary" onPress={() => pick('previous')} />}
          <Button key="choose" label={sample ? 'Change the sample…' : 'Choose a sample…'} variant="secondary" onPress={choose} />
          {s.beside === 'sample' && (side?.pages ?? 1) > 1 && <Button key="sample-prev" label="◀ sample" variant="secondary" onPress={() => change($, y => ({ ...y, samplePage: clamp(y.samplePage - 1, 1, side!.pages) }))} />}
          {s.beside === 'sample' && (side?.pages ?? 1) > 1 && <Button key="sample-next" label="sample ▶" variant="secondary" onPress={() => change($, y => ({ ...y, samplePage: clamp(y.samplePage + 1, 1, side!.pages) }))} />}
        </Box>

        <Box flexDirection={row ? 'row' : 'column'} gap={1}>
          {mainLeaf}
          {sideLeaf}
        </Box>

        <Input key="ask" label="Change" placeholder="for example: make the quantity column wider" rows={2} submitLabel="send to Claude" value=""
          onSubmit={async (text: string) => {
            if (!text.trim()) return
            const now = await read($, preview)
            const key = wanted(now).main?.key
            // Resolves only once Claude is free, which can take long.
            void $.prompt.submit({ text: askText(now, text, key ? now.shots[key] : undefined), asUser: true, consent: 'Sent a change request from the Smart Form pane' })
              .catch((err: unknown) => $.ui.toast('Not sent: ' + (err instanceof Error ? err.message : String(err))))
            $.ui.toast('Sent to Claude')
          }} />

        <Box flexDirection="column">
          <Text bold>Runs</Text>
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            {s.runs.map((r, k) => (
              <Button key={'run-' + r.id} label={`${k === s.sel ? '● ' : ''}${r.form} ${hhmm(r.at)}${r.debug ? ' debug' : ''}`} variant="secondary"
                onPress={() => change($, y => ({ ...y, sel: k, page: r.form === y.runs[y.sel]?.form ? Math.min(y.page, Math.max(1, r.pages)) : 1, beside: r.form === y.runs[y.sel]?.form ? y.beside : 'none' }))} />
            ))}
          </Box>
          <Box flexDirection="row" gap={1}>
            {s.confirmClear
              ? <Button key="clear-yes" label={`Yes, delete ${s.runs.length} kept run${s.runs.length === 1 ? '' : 's'}`} onPress={() => change($, y => ({ ...empty, samples: y.samples }))} />
              : <Button key="clear" label="Clear runs" variant="secondary" onPress={() => change($, y => ({ ...y, confirmClear: true }))} />}
            {s.confirmClear && <Button key="clear-no" label="Cancel" variant="secondary" onPress={() => change($, y => ({ ...y, confirmClear: false }))} />}
          </Box>
        </Box>
      </Box>
    )
  })
}
