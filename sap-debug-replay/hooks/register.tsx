import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Frame, Recording, Replay, Var } from '../types'

// A "replay theater" for SAP debugging. Every debug call the model makes
// through the sap-connect SAP tool (action "debug") is watched, never changed:
// the place it stopped, the stack and the variables it read become frames,
// and the pane plays them back one step at a time. Nothing is sent to SAP.

const PANE = 'sap-debug-replay'
const TITLE = 'SAP debug replay'
const KEEP = 20 // recordings kept, here and in the store
const MAX_FRAMES = 300
const STORE_KEY = 'recordings-1'

const empty: Replay = { recordings: [], sel: 0, frame: 0, playing: false }
const replay = atom({ plugin: 'sap-debug-replay', key: 'replay' } as const, empty, { shape: 'replay-1' })

type Api = EngineInterface
let timer: { cancel: () => void } | undefined

// --- reading the SAP tool's answers -------------------------------------

/**
 * A frame line, in either of vsp's formats; the number is not relied on, and
 * the frame the debugger's cursor is on starts with "→":
 *   "  [16] INCL:29 (PROG) EVENT START-OF-SELECTION"  include of a program
 *   "  [16] PROG:29 EVENT START-OF-SELECTION"         the program's own source
 *   "  [16] PROG/INCL:29 EVENT START-OF-SELECTION"    older vsp
 */
const STACK_LINE = /^\s*(?:→\s*)?\[\d+\]\s+(\S+:\d+)(?:\s+\(([^()\s]+)\))?\s*(.*)$/
/** vsp's compact STEP answer: "  (15 frames below unchanged; GET_STACK lists them)" */
const BELOW_LINE = /^\s*\(\s*(\d+)\s+frames?\s+below\s+unchanged\b/i

export function parseStack(text: string): { where: string; what: string; stack: string[]; below?: number } {
  const stack: string[] = []
  let where = ''
  let what = ''
  let below: number | undefined
  for (const line of text.split(/\r?\n/)) {
    const b = BELOW_LINE.exec(line)
    if (b) {
      below = Number(b[1])
      continue
    }
    const m = STACK_LINE.exec(line)
    if (!m) continue
    const place = m[2] ? `${m[1]} (${m[2]})` : m[1]!
    const event = m[3]!.trim()
    if (!where) {
      where = place
      what = event
    }
    stack.push(`${place}${event ? '  ' + event : ''}`)
  }
  return below === undefined ? { where, what, stack } : { where, what, stack, below }
}

/**
 * The variable table: name, type and value, two or more spaces apart. The
 * components vsp lists under a structure are indented; they are recorded under
 * the structure's name, "CUSTOMER-NAME", not as variables of their own.
 */
export function parseVars(text: string): Var[] {
  const out: Var[] = []
  let parent = ''
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /:\s*$/.test(line) || /^\S.*\s(reads|moves|releases)\b/.test(line)) {
      parent = ''
      continue
    }
    const indented = /^\s/.test(line)
    const cols = line.trim().split(/\s{2,}/)
    if (cols.length < 2) continue
    const [name, type, ...rest] = cols
    if (!/^[A-Z0-9_\-[\]{}:*\\<>~%/]+$/i.test(name!)) continue
    if (!indented) {
      parent = name!
      out.push({ name: name!, type: type!, value: rest.join('  ') })
      continue
    }
    if (!parent) continue
    const full = name!.toUpperCase().startsWith(parent.toUpperCase() + '-') ? name! : `${parent}-${name}`
    out.push({ name: full, type: type!, value: rest.join('  ') })
  }
  return out
}

const now = () => new Date().toISOString()

function current(r: Replay): Recording | undefined {
  const last = r.recordings[r.recordings.length - 1]
  return last && !last.ended ? last : undefined
}

function withCurrent(r: Replay, system: string, fn: (rec: Recording) => Recording): Replay {
  let recs = r.recordings
  let rec = current(r)
  if (!rec) {
    rec = { id: 'unknown', system, user: '', startedAt: now(), ended: false, frames: [] }
    recs = [...recs, rec]
  }
  const changed = fn(rec)
  recs = recs.map(x => (x === rec ? changed : x)).slice(-KEEP)
  const sel = recs.length - 1
  return { ...r, recordings: recs, sel, frame: Math.max(0, changed.frames.length - 1) }
}

function addFrame(rec: Recording, f: Frame): Recording {
  return { ...rec, frames: [...rec.frames, f].slice(-MAX_FRAMES) }
}

/** Folds one debug call and its answer into the replay. */
export function record(r: Replay, system: string, target: string, stepType: string, text: string, isError: boolean): Replay {
  if (isError || !text) return r
  switch (target) {
    case 'LISTEN':
    case 'RUN':
    case 'ATTACH': {
      const m = /attached to (\S+) \(([^)]*)\)/i.exec(text)
      if (!m) return r // nobody stopped
      const s = parseStack(text)
      const rec: Recording = {
        id: m[1]!, system, user: m[2]!, startedAt: now(), ended: false,
        frames: [{ at: now(), kind: 'stop', where: s.where, what: s.what, stack: s.stack, vars: [] }],
      }
      const recs = [...r.recordings.map(x => (x.ended ? x : { ...x, ended: true })), rec].slice(-KEEP)
      return { ...r, recordings: recs, sel: recs.length - 1, frame: 0, playing: false }
    }
    case 'STEP': {
      const s = parseStack(text)
      if (!s.where) return r
      return withCurrent(r, system, rec => {
        // A compact answer names only the frames above the part of the stack
        // the step did not touch: the `below` frames under them are the
        // previous stop's bottom ones.
        const prev = rec.frames[rec.frames.length - 1]
        const stack = s.below !== undefined && prev
          ? [...s.stack, ...prev.stack.slice(Math.max(0, prev.stack.length - s.below))]
          : s.stack
        return addFrame(rec, { at: now(), kind: stepType || 'step', where: s.where, what: s.what, stack, vars: [] })
      })
    }
    case 'GET_STACK': {
      const s = parseStack(text)
      if (!s.where) return r
      return withCurrent(r, system, rec => {
        const last = rec.frames[rec.frames.length - 1]
        if (last && last.where === s.where) {
          return { ...rec, frames: [...rec.frames.slice(0, -1), { ...last, stack: s.stack, what: s.what || last.what }] }
        }
        return addFrame(rec, { at: now(), kind: 'stack', where: s.where, what: s.what, stack: s.stack, vars: [] })
      })
    }
    case 'GET_VARIABLES': {
      const vars = parseVars(text)
      // Values with no stop to belong to (no session open) would show at an
      // unknown line: they are left out.
      if (vars.length === 0 || !current(r)) return r
      return withCurrent(r, system, rec => {
        const last = rec.frames[rec.frames.length - 1]
        const base: Frame = last ?? { at: now(), kind: 'stop', where: '', what: '', stack: [], vars: [] }
        const merged = [...base.vars]
        for (const v of vars) {
          const i = merged.findIndex(x => x.name === v.name)
          if (i >= 0) merged[i] = v
          else merged.push(v)
        }
        const f = { ...base, vars: merged }
        return { ...rec, frames: last ? [...rec.frames.slice(0, -1), f] : [f] }
      })
    }
    case 'DETACH': {
      const rec = current(r)
      if (!rec) return r
      return { ...r, recordings: r.recordings.map(x => (x === rec ? { ...x, ended: true } : x)) }
    }
  }
  return r
}

/** What is known at frame i: each variable's latest value up to there. */
export function varsAt(rec: Recording, i: number): { v: Var; fresh: boolean; changed: boolean; from: number }[] {
  const seen = new Map<string, { v: Var; from: number; prev?: string }>()
  for (let k = 0; k <= i && k < rec.frames.length; k++) {
    for (const v of rec.frames[k]!.vars) {
      const old = seen.get(v.name)
      seen.set(v.name, { v, from: k, prev: old?.v.value })
    }
  }
  return [...seen.values()].map(s => ({
    v: s.v,
    from: s.from,
    fresh: s.from === i,
    changed: s.from === i && s.prev !== undefined && s.prev !== s.v.value,
  }))
}

/** Variables in reading order: changed at this step, read at this step, older ones. */
export function orderVars<T extends { fresh: boolean; changed: boolean }>(vars: T[]): T[] {
  const rank = (x: T) => (x.changed ? 0 : x.fresh ? 1 : 2)
  return vars.map((x, k) => ({ x, k })).sort((a, b) => rank(a.x) - rank(b.x) || a.k - b.k).map(y => y.x)
}

export const VARS_SHOWN = 12

/** The block a stack line stands in: "METHOD LOAD", or its place without the line. */
function blockOf(line: string | undefined, fallback = ''): string {
  if (!line) return fallback
  const m = /^(\S+):\d+(?:\s+\([^()\s]+\))?(?:\s+(.*))?$/.exec(line.trim())
  if (!m) return fallback || line
  return (m[2] ?? '').trim() ? `${m[1]}  ${m[2]!.trim()}` : m[1]!
}

export type Move = 'entered' | 'returned' | 'same' | 'moved'
export const MOVE_TEXT: Record<Move, string> = {
  entered: '↓ entered', returned: '↑ returned', same: '→ same block', moved: '⇄ moved',
}

/** How the stack moved from the previous stop to this one; undefined at the first. */
export function stackMove(prev: Frame | undefined, f: Frame): Move | undefined {
  if (!prev) return undefined
  const a = prev.stack.length
  const b = f.stack.length
  if (b > a) return 'entered'
  if (b < a) return 'returned'
  return blockOf(prev.stack[0], prev.what) === blockOf(f.stack[0], f.what) ? 'same' : 'moved'
}

/**
 * The compact stack: the frames below the top that differ from the previous
 * stop's (both compared from the bottom up), and how many below are the same.
 * At the first stop everything is new: the top three show, the rest counted.
 */
export function stackDiff(prev: Frame | undefined, f: Frame): { changed: string[]; below: number } {
  const s = f.stack
  if (!prev) {
    const changed = s.slice(1, 3)
    return { changed, below: Math.max(0, s.length - 1 - changed.length) }
  }
  const p = prev.stack
  let same = 0
  while (same < s.length - 1 && same < p.length && s[s.length - 1 - same] === p[p.length - 1 - same]) same++
  return { changed: s.slice(1, s.length - same), below: same }
}

// --- state --------------------------------------------------------------

async function save($: Api, r: Replay) {
  try {
    await $.store.set(STORE_KEY, r.recordings)
  } catch {
    // a full or locked store costs the next session its history, nothing more
  }
}

async function change($: Api, fn: (r: Replay) => Replay, persist = false) {
  let after = empty
  await update($, replay, r => (after = fn(r)))
  if (persist) await save($, after)
}

function stop() {
  timer?.cancel()
  timer = undefined
}

function play($: Api) {
  stop()
  timer = $.clock.every(1500, () => {
    void change($, r => {
      const rec = r.recordings[r.sel]
      if (!rec || r.frame >= rec.frames.length - 1) {
        stop()
        return { ...r, playing: false }
      }
      return { ...r, frame: r.frame + 1 }
    })
  })
}

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const hhmm = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return isNaN(+d) ? '' : `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
const programOf = (rec: Recording) => placeOf(rec.frames[0]?.where ?? '').program || rec.id.slice(0, 8)

/** Drops recording k; the view moves to its neighbour. */
export function dropRecording(r: Replay, k: number): Replay {
  const recs = r.recordings.filter((_, i) => i !== k)
  const sel = Math.max(0, Math.min(r.sel > k ? r.sel - 1 : r.sel, recs.length - 1))
  return { ...r, recordings: recs, sel, frame: 0, playing: false, confirmClear: false }
}

/**
 * "INCL:34 (PROG)", "PROG:34" or the older "PROG/INCL:34" → its parts; the
 * include is left out when it is the program.
 */
export function placeOf(where: string): { program: string; include: string; line: string } {
  const n = /^(\S+):(\d+)\s+\(([^()\s]+)\)$/.exec(where.trim())
  if (n) {
    const program = n[3]!
    return { program, include: n[1] === program ? '' : n[1]!, line: String(Number(n[2])) }
  }
  const m = /^(.*):(\d+)$/.exec(where.trim())
  if (!m) return { program: where, include: '', line: '' }
  const rest = m[1]!
  // "PROG/INCL", or with a namespace "/NS/PROG//NS/INCL": a name that starts
  // with "/" runs to the slash after its namespace's closing one.
  let cut: number
  if (rest.startsWith('/')) {
    const nsEnd = rest.indexOf('/', 1)
    cut = nsEnd < 0 ? -1 : rest.indexOf('/', nsEnd + 1)
  } else {
    cut = rest.indexOf('/')
  }
  const program = cut < 0 ? rest : rest.slice(0, cut)
  const include = cut < 0 ? '' : rest.slice(cut + 1)
  return { program, include: include === program ? '' : include, line: String(Number(m[2])) }
}

/** The lines walked so far, "29 → 30 → 34", the include named where it changes. */
export function trail(rec: Recording, upTo: number): { text: string; current: boolean }[] {
  const out: { text: string; current: boolean }[] = []
  let lastInclude = ''
  rec.frames.forEach((f, k) => {
    const p = placeOf(f.where)
    const inc = p.include || p.program
    const text = inc !== lastInclude && k > 0 ? `${inc}:${p.line}` : p.line
    lastInclude = inc
    out.push({ text: text || '?', current: k === upTo })
  })
  return out
}

// --- hooks ----------------------------------------------------------------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'sap-replay', description: 'Replay recorded SAP debug sessions step by step' })
    const r = await read($, replay)
    if (r.recordings.length === 0) {
      try {
        const kept = await $.store.get(STORE_KEY)
        if (Array.isArray(kept) && kept.length > 0) {
          const recs = (kept as Recording[]).map(x => ({ ...x, ended: true }))
          await update($, replay, () => ({ recordings: recs, sel: recs.length - 1, frame: 0, playing: false }))
        }
      } catch {}
    }
    return next(e)
  })

  on('command.run', { command: 'sap-replay' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    const r = await read($, replay)
    return { text: r.recordings.length ? `SAP debug replay: ${r.recordings.length} recording(s).` : 'SAP debug replay opened; no debug session recorded yet.' }
  })

  // Watches the SAP tool of any vsp server (mcp__<server>__SAP), debug actions only.
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    try {
      if (!String(e.tool).endsWith('__SAP')) return ran
      const args = e as unknown as Record<string, unknown>
      if (String(args.action ?? '').toLowerCase() !== 'debug') return ran
      const target = String(args.target ?? '').toUpperCase()
      if (!['LISTEN', 'RUN', 'ATTACH', 'STEP', 'GET_STACK', 'GET_VARIABLES', 'DETACH'].includes(target)) return ran
      const params = (args.params ?? {}) as Record<string, unknown>
      const text = typeof ran.text === 'string' ? ran.text : ''
      const opens = target === 'LISTEN' || target === 'ATTACH' || target === 'RUN'
      const caught = opens ? /attached to /i.test(text) : true
      await change($, r => record(r, String(args.system ?? ''), target, String(params.step_type ?? ''), text, ran.isError === true), true)
      if (opens && caught) {
        void $.ui.open({ id: PANE, title: TITLE })
        $.ui.toast('🎬 SAP debug session recorded: /sap-replay plays it back')
      }
    } catch {
      // recording is a bystander: the tool's answer goes back untouched
    }
    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const r = await read($, replay)
    const rec = r.recordings[r.sel]

    if (!rec) {
      return (
        <Box flexDirection="column" gap={1}>
          <Text weight="semibold">🎬 SAP debug replay</Text>
          <Text dimColor>No debug session recorded yet.</Text>
          <Text dimColor>Debug a program through the SAP tool (SET_BREAKPOINT, LISTEN, STEP, GET_VARIABLES): each stop is recorded here and can be played back.</Text>
        </Box>
      )
    }

    const n = rec.frames.length
    const i = Math.min(r.frame, Math.max(0, n - 1))
    const f = rec.frames[i]
    const vars = f ? orderVars(varsAt(rec, i)) : []
    const shownVars = r.showAllVars ? vars : vars.slice(0, VARS_SHOWN)
    const go = (to: number) => change($, x => ({ ...x, frame: Math.max(0, Math.min(to, n - 1)) }))
    const width = Math.max(30, (e.props.bodyColumns ?? 60) - 4)

    // The step controls, drawn above and again below the variables; `suffix`
    // keeps the keys of the two rows apart.
    const nav = (suffix: string) => (
      <Box key={'nav' + suffix} flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
        <Button key={'first' + suffix} label="⏮" variant="secondary" onPress={() => go(0)} />
        <Button key={'prev' + suffix} label="◀" variant="secondary" onPress={() => go(i - 1)} />
        <Text mono>Step {n ? i + 1 : 0}/{n}</Text>
        <Button key={'next' + suffix} label="▶" variant="secondary" onPress={() => go(i + 1)} />
        <Button key={'last' + suffix} label="⏭" variant="secondary" onPress={() => go(n - 1)} />
        {r.playing
          ? <Button key={'pause' + suffix} label="⏸ Pause" onPress={() => { stop(); return change($, y => ({ ...y, playing: false })) }} />
          : <Button key={'play' + suffix} label="▶ Play" onPress={() => {
              play($)
              return change($, y => ({ ...y, playing: true, frame: y.frame >= n - 1 ? 0 : y.frame }))
            }} />}
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
          <Text weight="semibold">🎬 SAP debug replay</Text>
          <Text dimColor>{rec.system} · {rec.user} · {hhmm(rec.startedAt)}{rec.ended ? '' : ' · live'}</Text>
        </Box>

        {r.recordings.length > 1 && (
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            {r.recordings.map((x, k) => (
              <Button key={'rec-' + k} label={`${k === r.sel ? '● ' : ''}${programOf(x)} ${hhmm(x.startedAt)}`}
                variant="secondary"
                onPress={() => { stop(); return change($, y => ({ ...y, sel: k, frame: 0, playing: false, confirmClear: false })) }} />
            ))}
          </Box>
        )}

        <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
          <Button key="delete" label="🗑 Delete this recording" variant="secondary"
            onPress={() => { stop(); return change($, y => dropRecording(y, y.sel), true) }} />
          {r.confirmClear
            ? <Button key="clear-yes" label={`Yes, delete all ${r.recordings.length}`}
                onPress={() => { stop(); return change($, () => ({ ...empty }), true) }} />
            : <Button key="clear" label="Clear all" variant="secondary"
                onPress={() => change($, y => ({ ...y, confirmClear: true }))} />}
          {r.confirmClear && <Button key="clear-no" label="Cancel" variant="secondary"
            onPress={() => change($, y => ({ ...y, confirmClear: false }))} />}
        </Box>

        {nav('')}

        {f && (
          <Box flexDirection="column" borderStyle="round" paddingX={1}>
            {(() => {
              const p = placeOf(f.where)
              return (
                <Box flexDirection="column">
                  <Text bold color="cyan">📍 Line {p.line || '?'}</Text>
                  <Text mono>Program  {p.program || '(unknown)'}</Text>
                  {p.include && <Text mono>Include  {p.include}</Text>}
                  {f.what && <Text mono>Block    {f.what}</Text>}
                </Box>
              )
            })()}
            <Text dimColor>{f.kind === 'stop' ? 'Stopped at the breakpoint' : f.kind} · {hhmm(f.at)}</Text>
          </Box>
        )}

        {n > 1 && (
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            <Text dimColor>Lines</Text>
            {trail(rec, i).map((t, k) => (
              <Text mono bold={t.current} color={t.current ? 'cyan' : undefined} dimColor={!t.current}>{k > 0 ? '→ ' : ''}{t.text}</Text>
            ))}
          </Box>
        )}

        {f && f.stack.length > 0 && (() => {
          const prev = i > 0 ? rec.frames[i - 1] : undefined
          const move = stackMove(prev, f)
          const top = placeOf(f.where)
          const block = f.what || top.include || top.program
          const moved = move !== undefined && move !== 'same'
          const diff = stackDiff(prev, f)
          return (
            <Box flexDirection="column">
              <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
                <Text weight="semibold">Call stack{f.stack.length > 1 ? ` (${f.stack.length})` : ''}</Text>
                {f.stack.length > 1 && <Button key="stack-toggle" label={r.fullStack ? 'Compact stack' : 'Full stack'} variant="secondary"
                  onPress={() => change($, y => ({ ...y, fullStack: !y.fullStack }))} />}
              </Box>
              <Text mono bold={moved} color={moved ? 'cyan' : undefined}>
                {short(`▸ ${block}  line ${top.line || '?'}${move ? `   ${MOVE_TEXT[move]}` : ''}`, width)}
              </Text>
              {r.fullStack
                ? f.stack.slice(1).map(s => <Text mono dimColor>{'  '}{short(s, width - 2)}</Text>)
                : diff.changed.map(s => <Text mono>{'  '}{short(s, width - 2)}</Text>)}
              {!r.fullStack && diff.below > 0 &&
                <Text dimColor>{`  … ${diff.below} frame${diff.below === 1 ? '' : 's'} below${prev ? ' unchanged' : ''}`}</Text>}
            </Box>
          )
        })()}

        <Box flexDirection="column" overflowY="scroll">
          <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
            <Text weight="semibold">Variables{vars.length ? ` (${vars.length})` : ''}</Text>
            {vars.length > VARS_SHOWN && <Button key="vars-toggle" variant="secondary"
              label={r.showAllVars ? 'Show fewer' : `Show all ${vars.length} variables`}
              onPress={() => change($, y => ({ ...y, showAllVars: !y.showAllVars }))} />}
          </Box>
          {vars.length === 0 && <Text dimColor>None read at this step.</Text>}
          {shownVars.map(({ v, fresh, changed, from }) => (
            <Text mono color={changed ? 'yellow' : undefined} dimColor={!fresh}>
              {changed ? '● ' : fresh ? '  ' : '· '}{short(`${v.name} = ${v.value || '(empty)'}`, width)}{fresh ? '' : `  (step ${from + 1})`}
            </Text>
          ))}
          {vars.some(x => x.changed) && <Text dimColor>● changed at this step · dim: read at an earlier step</Text>}
        </Box>

        {nav('-bottom')}
      </Box>
    )
  })
}
