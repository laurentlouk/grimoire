// grimoire · the model-canvas fixture's dense paragraph: an invented article screen, a heading and
// fourteen lines of text, drawn by CoreText as a device draws its screen. A paragraph's lines sit
// close: the glyph edges of each differ a little from Chromium's, and the region limit must hold on
// them, as `sigma compare-artboard` measures it.
//   Run:  swift tools/sigma/tests/fixtures/model-canvas/article.swift <out.png>
// The layout is in points, 390 × 844 at 3 px per point; article.json holds the same boxes.
import AppKit
import CoreText
import Foundation
import UniformTypeIdentifiers

let width = 390.0, height = 844.0, scale = 3.0
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let context = CGContext(data: nil, width: Int(width * scale), height: Int(height * scale), bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
// Glyphs as a phone draws them: grey edges, no smoothing.
context.setAllowsFontSmoothing(false)
context.setShouldSmoothFonts(false)
// Points, from the top left, as the layout gives them.
context.translateBy(x: 0, y: height * scale)
context.scaleBy(x: scale, y: -scale)

func color(_ hex: UInt32) -> CGColor {
  CGColor(colorSpace: space, components: [CGFloat((hex >> 16) & 0xff) / 255, CGFloat((hex >> 8) & 0xff) / 255, CGFloat(hex & 0xff) / 255, 1])!
}

/** A run of text in the system font, left at `x`, in a line box `lineHeight` tall from `top`. */
func text(_ string: String, size: Double, weight: NSFont.Weight, hex: UInt32, x: Double, top: Double, lineHeight: Double) {
  let font = NSFont.systemFont(ofSize: size, weight: weight)
  let line = CTLineCreateWithAttributedString(NSAttributedString(string: string, attributes: [.font: font, .foregroundColor: NSColor(cgColor: color(hex))!]))
  var ascent: CGFloat = 0, descent: CGFloat = 0, leading: CGFloat = 0
  _ = CTLineGetTypographicBounds(line, &ascent, &descent, &leading)
  // The baseline as a line box places it: half the leading above the font's ascent.
  let baseline = top + (lineHeight - (ascent + descent)) / 2 + ascent
  context.saveGState()
  context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
  context.textPosition = CGPoint(x: x, y: baseline)
  CTLineDraw(line, context)
  context.restoreGState()
}

context.setFillColor(color(0xffffff))
context.fill(CGRect(x: 0, y: 0, width: width, height: height))
text("Notes from the market", size: 28, weight: .bold, hex: 0x111827, x: 24, top: 86, lineHeight: 34)
let lines = [
  "Every morning the square fills with stalls",
  "before the first bus arrives. The baker sets",
  "out loaves in long rows, the florist sorts",
  "tulips by colour, and the cheese seller cuts",
  "small pieces for anyone who stops to ask.",
  "By nine the crowd is thick enough that you",
  "move with it rather than through it, past",
  "crates of apples, jars of honey and a table",
  "of old maps that nobody seems to buy. The",
  "musician on the corner plays the same three",
  "songs each week, and children know them by",
  "heart. At noon the stalls fold up as quickly",
  "as they appeared, and the square is swept",
  "clean before the afternoon light comes in.",
]
for (index, line) in lines.enumerated() {
  text(line, size: 15, weight: .regular, hex: 0x374151, x: 24, top: 136 + Double(index) * 18, lineHeight: 18)
}

let out = URL(fileURLWithPath: CommandLine.arguments[1])
let destination = CGImageDestinationCreateWithURL(out as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(destination, context.makeImage()!, nil)
guard CGImageDestinationFinalize(destination) else { fatalError("could not write \(out.path)") }
