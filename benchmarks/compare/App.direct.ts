import { Button, Element, ForEach, State } from "@mun-ui/core"
import { defineView, initializer } from "@mun-ui/core/compat"
import { initialModel, operationNames, operations, type Model } from "./ops.ts"

let count = 1000
export function configure(next: number) { count = next }

export const DirectApp = defineView("DirectApp", {
  fields: [{ name: "model", kind: "state", type: "Model", defaultValue: "initialModel(count)" }],
  legacyHost: { initializers: [{ index: 0, parameters: [] }] },
  initializers: [initializer("DirectApp()", args => args.length === 0, () => ({ model: undefined }), [])],
  state: () => ({ model: State<Model>(initialModel(count)) }),
  dependencies: (props: any) => [props.model],
  body: ({ model }: any) => {
    const state = model as { value: Model }
    return Element("main", null,
      Element("div", null, ...operationNames.map(name => Button(name, () => { state.value = operations[name](state.value) }))),
      Element("ul", null,
        ForEach(state.value.rows, row => row.id, row => Element("li", { className: row.id === state.value.selected ? "on" : "" },
          Element("span", null, row.id),
          Element("span", null, row.label),
          Element("button", { onClick: () => { state.value = { rows: state.value.rows.filter(r => r.id !== row.id), selected: state.value.selected } } }, "x"),
        )),
      ),
    )
  },
})
