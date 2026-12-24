// Snippets that must look the same in Mün (web) and SwiftUI. Run: pnpm test:browser:swiftui
//
// Each row is [snippet] or [snippet, "<backlog item>: <aspects that differ today>"]. "deliberate" in place
// of the item marks a difference that docs/SWIFTUI_PARITY.md explains and that stays. The run fails when a row
// differs in an aspect that is not listed, and when a listed aspect no longer differs, so fix a row and shorten or
// delete its note in the same commit. Aspects:
//   size     the layout size, offered 200x200
//   area     the box around everything painted
//   colour   colours of flat areas, the average colour, or how much is painted
//   compile  Mün rejects a snippet that SwiftUI accepts, or accepts one that SwiftUI rejects
//   message  Mün rejects it rightly, with an error that does not name the modifier
//
// After adding or changing a snippet, record its SwiftUI result on a Mac: pnpm snapshot:swiftui-rendering
// `{ only: "size" }` as the last entry compares just that, where ImageRenderer cannot draw what a window shows (glass,
// materials over a page, AppKit controls); `{ only: "" }` checks that the snippet compiles and renders.
// `{ appleFont: true }` runs only on a Mac, because the result depends on glyph widths of the system font.
// `css` checks a computed style when an effect is not visible in SwiftUI ImageRenderer.
// `swift` supplies the SwiftUI spelling when a fixture needs a platform-specific initializer.
// `diagnostic` specifies expected text in a source-located compile error.
// A modifier needs a snippet that shows its effect: a colour filter on black text shows nothing.

const T = 'Text("A")'
const B = 'Button("A") { }'
const I = 'Image(systemName: "star")'
const S = "Color.red.frame(width: 40, height: 40)"
const materialCard = (left, right, material) =>
  `ZStack { HStack(spacing: 0) { Color.${left}.frame(width: 90, height: 120); Color.${right}.frame(width: 90, height: 120) }; Text("Material").frame(width: 130, height: 68).background(.${material}, in: .rect(cornerRadius: 12)) }.frame(width: 180, height: 120)`
const G = "Color(red: 0.4, green: 0.5, blue: 0.6).frame(width: 40, height: 40)"
const IMAGE_PNG = "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAoCAIAAADBrGu+AAAAT0lEQVR4nO3PAQkAAAyEwO9feoshgnABdLep8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyD0aJPaIiU1OTAAAAABJRU5ErkJggg=="
const LINES = 'Text("One\\nTwo\\nThree\\nFour")'

/** Custom Views the snippets may use, in Swift and Mün. */
export const views = `
struct Tag: View { var body: some View { Text("A").padding(4).background(.red) } }
struct Pair: View { var body: some View { HStack(spacing: 0) { Tag(); Tag() } } }
struct Bar: View { var body: some View { HStack { Tag(); Spacer() } } }
struct Fixed: View { let size: Double; var body: some View { Color.red.frame(width: size, height: size) } }
struct Card<Content: View>: View {
  let content: Content
  init(@ViewBuilder content: () -> Content) { self.content = content() }
  var body: some View { VStack(spacing: 0) { content }.padding(4).background(.blue) }
}
`

/** Compared exactly, in light and dark, with Color.resolve(in:). */
export const colors = ["red", "orange", "yellow", "green", "mint", "teal", "cyan", "blue", "indigo", "purple", "pink", "brown", "gray", "black", "white", "primary", "secondary"]
export const rows = [
  // Order, repeats and stacking
  [`${T}`],
  [`${T}.padding().background(.red).padding()`],
  [`${T}.background(.red).padding()`],
  [`${T}.padding().background(.red)`],
  [`VStack { ${T} }.padding().background(.red).padding()`],
  [`${T}.padding(4).background(.red).padding(4).background(.blue)`],
  [`${T}.opacity(0.5).background(.red)`],
  [`${T}.background(.red).opacity(0.5)`],
  [`${T}.foregroundStyle(.red).foregroundStyle(.blue)`],
  [`VStack { ${T}.foregroundStyle(.blue) }.foregroundStyle(.red)`],
  [`${T}.shadow(color: .red, radius: 0, x: 10).shadow(color: .blue, radius: 0, y: 20)`],
  [`${S}.rotationEffect(.degrees(20)).rotationEffect(.degrees(25))`],
  [`${S}.offset(x: 5).offset(x: 5)`],
  [`${T}.padding(4).padding(.leading, 12).background(.red)`],
  [`${T}.background(.red).padding(4).opacity(0.5).background(.blue)`],
  [`${T}.frame(maxWidth: .infinity).padding().background(.red).padding()`],
  [`${S}.offset(x: 20).rotationEffect(.degrees(90))`],
  [`HStack(spacing: 0) { ${T}.background(.red).padding(8); ${S} }`],
  [`${T}.onAppear { }.padding().background(.red).padding()`],
  [`Color.red.padding(20)`],
  [`VStack { Spacer(); ${T} }.background(.red).padding(10)`],
  [`HStack { ${T}; Spacer() }.background(.red).padding(10)`],
  [`Rectangle().fill(.red).cornerRadius(8).padding(10)`],
  [`RoundedRectangle(cornerRadius: 12).fill(.red).padding(10).background(.blue)`],
  [`${T}.background(.red).padding().frame(width: 100, height: 60, alignment: .topLeading).background(.blue)`],
  [`${T}.frame(maxWidth: .infinity, alignment: .leading).background(.red).padding(10).background(.blue).padding(5)`],
  [`${S}.clipShape(Circle()).padding(6).background(.blue).clipShape(Circle())`],
  [`${S}.cornerRadius(8).background(.blue)`],
  [`${T}.padding().background(.red).cornerRadius(8).padding().background(.blue)`],
  [`${S}.offset(x: 20).background(.blue)`],
  [`${S}.scaleEffect(2).scaleEffect(0.5)`],
  [`${T}.draggable("a").dropDestination(for: String.self) { items, location in return true } isTargeted: { over in }`, { only: "size" }],
  [`${S}.padding(8).border(.blue, width: 4)`],
  [`${S}.frame(width: 60, height: 60).background(.blue).frame(width: 80, height: 80).background(.green)`],

  // Stacks of custom Views
  [`VStack(spacing: 0) { Tag(); Tag() }.background(.green)`],
  [`HStack(spacing: 0) { Tag(); Pair() }.background(.green)`],
  [`ZStack { Fixed(size: 60); Tag() }.background(.green)`],
  [`VStack(spacing: 0) { Card { Tag(); Pair() } }.background(.green)`],
  [`VStack(spacing: 0) { Bar(); Tag() }.background(.green)`],
  [`VStack(spacing: 0) { Card { Bar() } }.background(.green)`],
  [`VStack(spacing: 0) { Bar().frame(width: 80); Tag() }.background(.green)`],
  [`VStack(spacing: 0) { ForEach([1, 2], id: \\.self) { _ in Bar() } }.background(.green)`, "gap 29: size area colour"],

  // Default spacing, by neighbour
  [`HStack { ${T}; Text("B") }.background(.green)`],
  [`HStack { ${S}; ${S} }`],
  [`HStack { ${S}; ${T} }`],
  [`VStack { ${S}; ${S} }`],
  [`VStack { ${T}; ${S} }`],
  [`VStack { ${S}; ${T} }`],
  [`VStack { ${T}; Text("B") }.background(.green)`],
  [`VStack { ${T}.background(.red); Text("B") }`],
  [`VStack { ${T}.padding(4).background(.red); ${T}.padding(4).background(.blue) }`],
  [`VStack { ${T}; ${T}.padding(4).background(.blue); ${T} }`],
  [`VStack { Tag(); Tag() }.background(.green)`],
  [`VStack { ForEach([1, 2, 3], id: \\.self) { _ in Text("A") } }.background(.green)`],
  [`HStack { ${S}; Spacer(); ${S} }.fixedSize()`],
  [`HStack { ${S}; Spacer(minLength: 0); ${S} }.fixedSize()`],
  [`HStack { ${S}; Spacer(minLength: 20); ${S} }.fixedSize()`],
  [`VStack { ${S}; Spacer(); ${S} }.fixedSize()`],
  [`VStack { ${S}; Divider(); ${S} }.frame(width: 60)`],
  [`HStack { ${S}; Divider(); ${S} }.frame(height: 40)`],
  [`HStack { ${B}; ${B} }`, { only: "" }],
  [`VStack(spacing: 2) { ${T}; ${S} }`],

  // Foreground, background and tint
  [`${T}.color(.red)`, { diagnostic: "Use .foregroundStyle(.red)" }],
  [`${T}.foregroundColor(.red)`],
  [`${T}.foregroundStyle(.red)`],
  [`${T}.foregroundStyle(.red.opacity(0.5))`],
  [`${T}.foregroundStyle(.secondary)`],
  [`${T}.foregroundStyle(.tertiary)`],
  [`Rectangle().fill(.quaternary).frame(width: 40, height: 40)`],
  [`${T}.foregroundStyle(.red.gradient)`],
  [`${T}.foregroundStyle(.tint)`],
  [`${T}.foregroundStyle(Color.accentColor)`, "deliberate: compile", { diagnostic: "Color.accentColor" }],
  [`${T}.foregroundStyle(.linearGradient(colors: [.red, .blue], startPoint: .top, endPoint: .bottom))`],
  [`${T}.foregroundStyle(.red, .blue)`],
  [`${T}.foregroundStyle(.tint).tint(.red)`],
  [`${T}.background(.red)`],
  [`${T}.background(Color.red)`],
  [`${T}.padding().background(.red, in: Capsule())`],
  [`${T}.padding().background(.red, in: .rect(cornerRadius: 8))`],
  [`${T}.padding().background(.ultraThinMaterial)`, { only: "size area" }],
  [`${T}.padding().background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8))`, { only: "size area" }],
  ...["ultraThinMaterial", "thinMaterial", "regularMaterial", "thickMaterial", "ultraThickMaterial"].map(material => [materialCard("blue", "orange", material)]),
  [materialCard("purple", "green", "ultraThinMaterial")],
  [materialCard("white", "white", "ultraThinMaterial")],
  [materialCard("white", "white", "regularMaterial")],
  [materialCard("red", "red", "regularMaterial")],
  [`${materialCard("black", "black", "regularMaterial")}.preferredColorScheme(.dark)`,
    { swift: `${materialCard("black", "black", "regularMaterial")}.environment(\\.colorScheme, .dark)` }],
  [`${materialCard("purple", "green", "regularMaterial")}.preferredColorScheme(.dark)`,
    { swift: `${materialCard("purple", "green", "regularMaterial")}.environment(\\.colorScheme, .dark)` }],
  [`${T}.background { Color.red }`],
  [`${T}.background(.red.opacity(0.2))`],
  [`${S}.overlay(alignment: .top) { ${T} }`],
  [`${T}.frame(width: 40, height: 40).background(Color.blue.frame(width: 12, height: 12), alignment: .bottomTrailing)`],
  [`${S}.overlay(Circle().stroke(.blue))`],

  // Text
  [`Text("AAAAAAAA")`],
  [`${T}.font(.body)`],
  [`${T}.font(.title)`],
  [`${T}.font(.headline)`],
  [`VStack { ${T} }.font(.title)`],
  [`${T}.font(.system(size: 20))`],
  [`${T}.font(.system(size: 20, weight: .bold, design: .rounded))`],
  [`${T}.font(.system(.body, design: .monospaced))`],
  [`${T}.font(.title.bold())`],
  [`${T}.font(.title2.weight(.semibold))`],
  [`${T}.font(.body.monospacedDigit())`, { css: ["#canvas > *", "font-variant-numeric", "tabular-nums"] }],
  [`Text("AAAAAAAA").fontWeight(.semibold)`, { appleFont: true }],
  [`${T}.fontDesign(.rounded)`],
  [`Text("Condensed").fontWidth(.condensed)`, "", { appleFont: true }],
  [`Text("AAAAAAAA").bold()`, { appleFont: true }],
  [`${T}.italic()`],
  [`${T}.underline()`],
  [`${T}.underline(true, color: .red)`],
  [`${T}.strikethrough()`],
  // Joined Texts: every run has its own font and colour, and the whole takes the modifiers after it.
  [`Text("Bold ").bold() + Text("plain")`, { appleFont: true }],
  [`(Text("AAAA").foregroundStyle(.red) + Text("AAAA").font(.system(size: 30))).foregroundStyle(.blue)`, { appleFont: true }],
  [`Text("\\(Text("AAAA").bold().foregroundStyle(.red)) \\(true ? Text("on").italic() : Text("off")) y").padding(4).background(.green)`, { appleFont: true }],
  [`VStack { if true { Text("AAAA").foregroundStyle(.red) + Text(" wraps to the next line") } }.frame(width: 80)`, { appleFont: true }],
  [`Text("AAAA").kerning(8)`],
  [`Text("AAAA").tracking(8)`],
  [`${T}.baselineOffset(8)`],
  [`Text("iiii").monospaced()`],
  [`Text("1111").monospacedDigit()`, { appleFont: true }],
  [`Text("aaaa").textCase(.uppercase)`],
  [`${LINES}`],
  [`${LINES}.lineSpacing(8)`],
  [`${LINES}.lineLimit(2)`],
  // Chrome fits the ellipsis into the width of the text, SwiftUI lets it widen the Text.
  [`${LINES}.lineLimit(1...3)`, "deliberate: size area"],
  [`${LINES}.multilineTextAlignment(.trailing)`],
  [`Text("A long line that is cut").frame(width: 60).lineLimit(1).truncationMode(.middle)`],
  [`Text("Shrinks to fit").lineLimit(1).minimumScaleFactor(0.5).frame(width: 50)`, "", { appleFont: true }],
  [`${T}.textSelection(.enabled)`, { css: ["#canvas > *", "user-select", "text"] }],
  [`${T}.redacted(reason: .placeholder)`],
  [`Text("AAAA AAAA AAAA AAAA").frame(width: 36).redacted(reason: .placeholder)`, "deliberate: colour", { appleFont: true }],
  [`Text("The quick brown fox jumps over the lazy dog and keeps running until night").multilineTextAlignment(.trailing).frame(width: 150).redacted(reason: .placeholder)`, { appleFont: true }],
  [`Image("data:image/png;base64,${IMAGE_PNG}").foregroundStyle(.blue).redacted(reason: .placeholder)`,
    { swift: `fixtureImage("${IMAGE_PNG}").foregroundStyle(.blue).redacted(reason: .placeholder)` }],
  [`Image(new VectorSymbol({ viewBox: "0 0 40 24", layers: [{ d: "M20 0 L40 12 L20 24 L0 12 Z", fill: "red" }] })).resizable().frame(width: 40, height: 24).foregroundStyle(.blue).redacted(reason: .placeholder)`,
    { swift: 'Image(systemName: "star.fill").resizable().frame(width: 40, height: 24).foregroundStyle(.blue).redacted(reason: .placeholder)' }],
  [`VStack(alignment: .leading, spacing: 4) { Text("A"); Text("A").unredacted() }.redacted(reason: .placeholder)`],

  // Layout
  [`${S}`],
  [`${S}.padding()`],
  [`${S}.padding(.horizontal)`],
  [`${S}.padding(.horizontal, 8)`],
  [`${S}.padding([.top, .leading], 8)`],
  [`${S}.padding(EdgeInsets(top: 1, leading: 2, bottom: 3, trailing: 4))`],
  [`${S}.frame(maxWidth: .infinity, alignment: .leading)`],
  [`${S}.frame(minWidth: 60, minHeight: 60, alignment: .topLeading)`],
  [`Text("A line wider than its frame").fixedSize().frame(width: 50)`],
  [`Text("Wraps in a narrow frame").fixedSize(horizontal: false, vertical: true).frame(width: 50, height: 10)`, { appleFont: true }],
  [`${S}.position(x: 30, y: 30)`],
  [`${S}.offset(x: 10, y: 20)`],
  [`${S}.offset(CGSize(width: 10, height: 20))`],
  [`Color.red.aspectRatio(2, contentMode: .fit)`],
  [`Circle().fill(.red).scaledToFit().frame(width: 80, height: 40)`],
  [`${S}.containerRelativeFrame(.horizontal)`, { only: "" }],
  [`ScrollView(.horizontal) { Color.red.frame(height: 40).containerRelativeFrame(.horizontal) }.frame(width: 80, height: 40)`],
  [`${S}.safeAreaInset(edge: .bottom) { ${T} }`, "deliberate: compile", { diagnostic: ".safeAreaInset" }],
  [`${S}.ignoresSafeArea()`],
  [`ZStack { Color.blue.frame(width: 20, height: 20).zIndex(1); ${S} }`],
  [`HStack(spacing: 0) { ${S}.hidden(); Color.blue.frame(width: 20, height: 20) }`],
  [`HStack { ${S}; Color.blue.frame(width: 20, height: 20) }`],
  [`VStack(alignment: .leading, spacing: 4) { ${S}; Color.blue.frame(width: 20, height: 20) }`],

  // Borders, clipping and effects
  [`${S}.border(.blue)`],
  [`${S}.border(.blue, width: 8)`],
  [`${T}.frame(width: 50).border(.red)`],
  [`${S}.cornerRadius(20)`],
  [`${S}.clipShape(Circle())`],
  [`${S}.frame(width: 80).background(.blue).clipShape(.capsule)`],
  [`${S}.clipShape(.rect(cornerRadius: 20))`],
  [`${S}.frame(width: 20, height: 20).clipped()`],
  [`${S}.mask { Circle() }`],
  [`${S}.mask(Circle())`],
  [`${S}.shadow(radius: 10)`],
  [`${S}.shadow(color: .blue, radius: 0, x: 0, y: 20)`],
  [`${T}.font(.system(size: 40)).shadow(color: .red, radius: 0, x: 0, y: 40)`],
  [`${S}.opacity(0.5)`],
  [`${S}.blur(radius: 4)`],
  [`${G}.brightness(0.3)`],
  [`${G}.brightness(-0.3)`],
  [`${T}.font(.system(size: 40)).lineLimit(1).shadow(color: .red, radius: 0, x: 0, y: 40)`],
  [`${S}.clipShape(.capsule).shadow(color: .blue, radius: 0, x: 10)`],
  [`${T}.padding().background(.red).cornerRadius(8).shadow(color: .blue, radius: 0, x: 10)`],
  [`${S}.border(.blue, width: 8).border(.green, width: 4)`],
  [`${T}.frame(width: 60).position(x: 50, y: 50).background(.red)`],
  [`VStack(spacing: 0) { ${S}.position(x: 30, y: 30); ${S} }`],
  [`${G}.contrast(1.5)`],
  [`${G}.saturation(0)`],
  [`${G}.grayscale(1)`],
  [`${G}.hueRotation(.degrees(90))`],
  [`${G}.colorInvert()`],
  [`${G}.colorMultiply(.red)`],
  [`ZStack { ${S}; Color.blue.frame(width: 20, height: 20).blendMode(.multiply) }`],
  [`${S}.compositingGroup()`],
  [`${S}.drawingGroup()`],
  [`${S}.rotationEffect(.degrees(45))`],
  [`${S}.scaleEffect(1.5)`],
  [`${T}.font(.system(size: 40)).scaleEffect(x: 1, y: -1)`],
  [`${S}.rotation3DEffect(.degrees(60), axis: (x: 0, y: 1, z: 0))`],
  [`Color.clear.frame(maxWidth: .infinity, minHeight: 60, maxHeight: 60).background(.red).rotation3DEffect(.degrees(60), axis: (x: 0, y: 1, z: 0))`],
  [`Color.clear.frame(minWidth: 60, maxWidth: 60, maxHeight: .infinity).background(.red).rotation3DEffect(.degrees(60), axis: (x: 1, y: 0, z: 0))`],
  [`${T}.padding().glassEffect()`, "deliberate: compile", { diagnostic: ".glassEffect" }],
  [`${S}.contentShape(Rectangle())`],
  [`GeometryReader { proxy in ${T}.frame(width: proxy.size.width) }.contentShape(Rectangle())`],
  [`${S}.help("x")`],
  [`${T}.preferredColorScheme(.dark)`, { only: "size" }],
  [`${T}.dynamicTypeSize(.large)`],

  // Shapes
  [`Circle().fill(.red)`],
  [`Circle().fill(.red.gradient)`],
  [`Circle().stroke(.red, lineWidth: 8).frame(width: 40, height: 40)`],
  [`Circle().strokeBorder(.red, lineWidth: 8).frame(width: 40, height: 40)`],
  [`Circle().trim(from: 0, to: 0.5).stroke(.red, style: StrokeStyle(lineWidth: 8, lineCap: .round)).frame(width: 40, height: 40)`],
  [`Circle().trim(from: 0.125, to: 0.625).fill(.red).frame(width: 80, height: 40)`],
  [`Circle().stroke(.blue, style: StrokeStyle(lineWidth: 4, dash: [8, 5], dashPhase: 3)).frame(width: 40, height: 40)`],
  [`Rectangle().fill(.red).frame(width: 40, height: 20)`],
  [`RoundedRectangle(cornerRadius: 10).fill(.red).frame(width: 40, height: 20)`],
  [`Capsule().fill(.red).frame(width: 40, height: 20)`],
  [`Ellipse().fill(.red).frame(width: 40, height: 20)`],
  [`UnevenRoundedRectangle(topLeadingRadius: 20).fill(.red).frame(width: 40, height: 40)`],

  // Symbols and controls
  [`${I}`, "deliberate: compile"],
  [`${I}.symbolRenderingMode(.hierarchical)`, "deliberate: compile", { diagnostic: "Image(systemName:)" }],
  [`${I}.imageScale(.large)`, "deliberate: compile"],
  [`${I}.symbolVariant(.fill)`, "deliberate: compile", { diagnostic: "Image(systemName:)" }],
  [`${B}.buttonStyle(.plain)`],
  [`${B}.buttonStyle(.borderless)`, "deliberate: size", { only: "size" }],
  [`${B}.buttonStyle(.bordered)`, { only: "size" }],
  [`${B}.buttonStyle(.borderedProminent)`],
  [`${B}.buttonStyle(.borderedProminent).tint(.red)`],
  [`${B}.buttonStyle(.glass)`, "deliberate: size", { only: "size" }],
  [`${B}.buttonStyle(.bordered).buttonBorderShape(.capsule)`, { only: "size", css: ["#canvas button", "border-top-left-radius", "999px"] }],
  [`${B}.buttonStyle(.bordered).controlSize(.large)`, "deliberate: size", { only: "size" }],
  [`${B}.keyboardShortcut(.defaultAction)`, "deliberate: size area colour"],
  [`Label("A", systemImage: "star").labelStyle(.titleOnly)`, "deliberate: compile"],
]
