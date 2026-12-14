import { ForEach, State, Text, VStack } from "@mun-ui/core/compat"

export const TILES = 200
export const tick = State(0)

struct Tile: View {
  let n: number
  init(_ n: number) { self.n = n }
  var body: some View {
    Text(`${(tick.value + n * 7) % 100}`)
      .className("fps-tile")
      .style({ background: `hsl(${(tick.value * 3 + n * 5) % 360} 70% 45%)` })
  }
}

struct FpsDemo: View {
  var body: some View {
    VStack(spacing: 8) {
      Text("Mun FPS demo — \(TILES) tiles re-rendered every frame").className("fps-title")
      VStack() {
        ForEach(Array.from({ length: TILES }, (_, i) => i), key: (i) => i) { i in
          Tile(i)
        }
      }.className("fps-grid")
    }
  }
}

export default FpsDemo()
