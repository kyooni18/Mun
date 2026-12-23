// Renders each row of table.mjs with SwiftUI. record.mjs fills in the two marked places and runs this file.
// Writes <index>.png (200x200 at 2x, sRGB) to the folder given as the argument, and prints sizes and colours as JSON.
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

@MainActor var measured = CGSize.zero

/// Offers the snippet the whole canvas, notes the size it takes and centres it.
struct Canvas: Layout {
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { CGSize(width: 200, height: 200) }
  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let offer = ProposedViewSize(width: 200, height: 200)
    if let content = subviews.first {
      let size = content.sizeThatFits(offer)
      MainActor.assumeIsolated { measured = size }
      content.place(at: CGPoint(x: bounds.midX, y: bounds.midY), anchor: .center, proposal: offer)
    }
  }
}

@MainActor func render(_ index: Int, _ view: some View, to folder: String) -> [String: Any] {
  let renderer = ImageRenderer(content: Canvas { view }.frame(width: 200, height: 200))
  renderer.scale = 2
  measured = .zero
  let image = renderer.cgImage // nil when nothing is painted
  // Drawing into an sRGB context gives the exact sRGB values; reading NSBitmapImageRep colours does not.
  let context = CGContext(data: nil, width: 400, height: 400, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
  context.clear(CGRect(x: 0, y: 0, width: 400, height: 400))
  if let image { context.draw(image, in: CGRect(x: 0, y: 0, width: 400, height: 400)) }
  let url = URL(fileURLWithPath: "\(folder)/\(index).png")
  let file = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
  CGImageDestinationAddImage(file, context.makeImage()!, nil)
  CGImageDestinationFinalize(file)
  return ["index": index, "size": [measured.width, measured.height]]
}

func hex(_ color: Color, _ scheme: ColorScheme) -> String {
  var environment = EnvironmentValues()
  environment.colorScheme = scheme
  let value = color.resolve(in: environment)
  return "#" + [value.red, value.green, value.blue, value.opacity].map { String(format: "%02X", Int((max(0, min(1, $0)) * 255).rounded())) }.joined()
}

func fixtureImage(_ base64: String) -> Image {
  let source = CGImageSourceCreateWithData(Data(base64Encoded: base64)! as CFData, nil)!
  return Image(decorative: CGImageSourceCreateImageAtIndex(source, 0, nil)!, scale: 1)
}

/*ROWS*/

MainActor.assumeIsolated {
  _ = NSApplication.shared
  let folder = CommandLine.arguments[1]
  var rows: [[String: Any]] = []
  var colors: [String: [String]] = [:]
  /*CALLS*/
  FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: ["rows": rows, "colors": colors]))
}
