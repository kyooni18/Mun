import { Button, Element, ForEach, State } from "@mun-ui/core"
import { initialModel, operations, type Model } from "./ops.js"

let count = 1000
export function configure(next: number) { count = next }

export struct CompareApp: View {
  @State var model: any = initialModel(count)

  var body: some View { Element("main", null,
    Element("div", null,
      Button("single") { model.value = operations.single(model.value) },
      Button("tenth") { model.value = operations.tenth(model.value) },
      Button("full") { model.value = operations.full(model.value) },
      Button("select") { model.value = operations.select(model.value) },
      Button("append") { model.value = operations.append(model.value) },
      Button("prepend") { model.value = operations.prepend(model.value) },
      Button("remove") { model.value = operations.remove(model.value) },
      Button("swap") { model.value = operations.swap(model.value) },
      Button("reverse") { model.value = operations.reverse(model.value) },
      Button("clear") { model.value = operations.clear(model.value) },
    ),
    Element("ul", null,
      ForEach(model.value.rows, row => row.id, row => Element("li", { className: row.id === model.value.selected ? "on" : "" },
        Element("span", null, row.id),
        Element("span", null, row.label),
        Element("button", { onClick: () => { model.value = { rows: model.value.rows.filter(r => r.id !== row.id), selected: model.value.selected } } }, "x"),
      )),
    ),
  ) }
}
