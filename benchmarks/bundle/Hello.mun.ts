import { Button, State, Text, VStack } from "@mun-ui/core"

export struct Hello: View {
  @State var count = 0

  var body: some View {
    VStack(spacing: 8) {
      Text("Hello").font(.title)
      Text("Count " + count).foregroundStyle(.secondary)
      Button("Add") { count += 1 }
    }
    .padding(16)
  }
}
