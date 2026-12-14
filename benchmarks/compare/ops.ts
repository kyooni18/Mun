/** State transitions shared by every implementation, so they all do the same work. */
export interface Row { readonly id: number; readonly label: string }
export interface Model { readonly rows: readonly Row[]; readonly selected: number }

export const makeRows = (count: number, from = 0): Row[] =>
  Array.from({ length: count }, (_, i) => ({ id: from + i, label: `Item ${from + i}` }))
export const initialModel = (count: number): Model => ({ rows: makeRows(count), selected: -1 })

const relabel = (row: Row): Row => ({ id: row.id, label: `${row.label} !` })
const withRows = (model: Model, rows: readonly Row[]): Model => ({ rows, selected: model.selected })

export const operations = {
  single: (m: Model) => { const at = m.rows.length >> 1; return withRows(m, m.rows.map((r, i) => i === at ? relabel(r) : r)) },
  tenth: (m: Model) => withRows(m, m.rows.map((r, i) => i % 10 === 0 ? relabel(r) : r)),
  full: (m: Model) => withRows(m, m.rows.map(relabel)),
  select: (m: Model): Model => ({ rows: m.rows, selected: m.rows[m.rows.length >> 1].id }),
  append: (m: Model) => withRows(m, [...m.rows, ...makeRows(100, m.rows.length)]),
  prepend: (m: Model) => withRows(m, [...makeRows(1, m.rows.length), ...m.rows]),
  remove: (m: Model) => { const at = m.rows.length >> 1; return withRows(m, m.rows.filter((_, i) => i !== at)) },
  swap: (m: Model) => {
    const next = m.rows.slice(); const last = next.length - 2
    ;[next[1], next[last]] = [next[last], next[1]]
    return withRows(m, next)
  },
  reverse: (m: Model) => withRows(m, m.rows.slice().reverse()),
  clear: (m: Model) => withRows(m, []),
} satisfies Record<string, (m: Model) => Model>

export type Operation = keyof typeof operations
export const operationNames = Object.keys(operations) as Operation[]
