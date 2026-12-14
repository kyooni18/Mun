import { Button, Element, ForEach, State } from "@mun-ui/core"

export struct NestedList: View {
  @State var rows: any = Array.from({ length: 5000 }, (_, id) => ({ id, value: String(id), on: false }))

  var body: some View { Element("main", null,
    Button("Single") { rows.value = rows.value.map((r, i) => i === 2500 ? ({ ...r, value: "next", on: true }) : r) },
    ForEach(rows.value, r => r.id, r => Element("div", null,
      Element("span", null, r.value),
      Element("span", null, r.on ? "on" : "off"),
      Element("button", null, "x"),
    )),
  ) }
}
