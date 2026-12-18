/** Hand-written DOM: the floor any framework is compared against. */
import { initialModel, operationNames, operations, type Model, type Row } from "./ops.ts"
import { expose } from "./harness.ts"

expose({
  mount(target, count) {
    let model = initialModel(count)
    const nodes = new Map<number, HTMLLIElement>()
    const main = document.createElement("main")
    const bar = main.appendChild(document.createElement("div"))
    const list = main.appendChild(document.createElement("ul"))
    const create = (row: Row) => {
      const li = document.createElement("li"); li.className = ""
      li.appendChild(document.createElement("span")).textContent = String(row.id)
      li.appendChild(document.createElement("span")).textContent = row.label
      const button = li.appendChild(document.createElement("button")); button.textContent = "x"
      button.onclick = () => apply({ rows: model.rows.filter(r => r.id !== row.id), selected: model.selected })
      nodes.set(row.id, li)
      return li
    }
    const apply = (next: Model) => {
      const previous = new Map(model.rows.map(r => [r.id, r]))
      const keep = new Set(next.rows.map(r => r.id))
      for (const row of model.rows) if (!keep.has(row.id)) { nodes.get(row.id)!.remove(); nodes.delete(row.id) }
      let cursor = list.firstChild
      for (const row of next.rows) {
        let li = nodes.get(row.id)
        if (!li) li = create(row)
        else if (previous.get(row.id) !== row) (li.childNodes[1] as HTMLElement).textContent = row.label
        const on = row.id === next.selected ? "on" : ""
        if (li.className !== on) li.className = on
        if (li === cursor) cursor = li.nextSibling
        else list.insertBefore(li, cursor)
      }
      model = next
    }
    for (const name of operationNames) {
      const button = bar.appendChild(document.createElement("button")); button.type = "button"; button.textContent = name
      button.onclick = () => apply(operations[name](model))
    }
    for (const row of model.rows) list.appendChild(create(row))
    target.appendChild(main)
    return () => main.remove()
  },
})
