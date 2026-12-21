/** One run of a Smart Form that wrote a PDF. */
export type Run = {
  id: string // names its files in the plugin's data folder
  form: string // "ZSF_X", or a file name for a PDF opened by hand
  system: string // "" for a PDF opened by hand
  at: string // ISO time
  pages: number
  pdf: string // the plugin's own copy, so a later run cannot replace it
  source: string // where the run wrote it
  xml?: string // the form's XML file, when the run uploaded one
  debug?: boolean // it ran under the debugger
}

/** One picture drawn of a page: its file, and the sizes that place it. */
export type Shot = { file: string; pages: number; width: number; height: number; error?: string }

export type Sample = { path: string; id: string }

export type Beside = 'none' | 'sample' | 'previous'

export type Preview = {
  runs: Run[] // newest last
  sel: number // index into runs
  page: number // from 1
  samplePage: number
  zoom: number // 1 whole page, 2, 3
  x: number // 0..1, the part shown when zoomed
  y: number
  beside: Beside
  samples: Record<string, Sample> // by form name
  shots: Record<string, Shot> // by shot key
  problem?: string // what the last run that failed said
  confirmClear?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'sap-smartform-preview': { preview: Shaped<Preview> }
  }
}
