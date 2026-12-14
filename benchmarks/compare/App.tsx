import { memo, useCallback, useState } from "react"
import { initialModel, operationNames, operations, type Row } from "./ops.ts"

const Item = memo(function Item({ row, on, remove }: { row: Row; on: boolean; remove: (id: number) => void }) {
  return <li className={on ? "on" : ""}><span>{row.id}</span><span>{row.label}</span><button onClick={() => remove(row.id)}>x</button></li>
})

export function App({ count }: { count: number }) {
  const [model, setModel] = useState(() => initialModel(count))
  const remove = useCallback((id: number) => setModel(m => ({ rows: m.rows.filter(row => row.id !== id), selected: m.selected })), [])
  return <main>
    <div>{operationNames.map(name => <button key={name} type="button" onClick={() => setModel(operations[name])}>{name}</button>)}</div>
    <ul>{model.rows.map(row => <Item key={row.id} row={row} on={row.id === model.selected} remove={remove} />)}</ul>
  </main>
}
