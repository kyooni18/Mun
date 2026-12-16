import { Element, ForEach, State, defineView, initializer } from "@mun-ui/core"

export function createList(values: string[], shallow: boolean) {
  const items = State(values, { shallow })
  const App = defineView("List", {
    initializers: [initializer("List()", args => args.length === 0)],
    body: () => Element("div", null,
      ForEach(items, (_value, index) => index, value => Element("span", null, value))),
  })
  return { items, view: App() }
}
