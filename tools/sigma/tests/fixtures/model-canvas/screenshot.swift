// grimoire · the model-canvas fixture's screenshot: an invented sign-in screen, drawn by CoreText
// as a device draws its screen, with a status bar and a home indicator. It stands in for the
// screenshot a capture takes, so `sigma compare-artboard` can be measured against it.
//   Run:  swift tools/sigma/tests/fixtures/model-canvas/screenshot.swift <out.png>
// The layout is in points, 390 × 844 at 3 px per point; tree.json holds the same boxes.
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

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
  CGColor(colorSpace: space, components: [CGFloat((hex >> 16) & 0xff) / 255, CGFloat((hex >> 8) & 0xff) / 255, CGFloat(hex & 0xff) / 255, alpha])!
}

func box(_ x: Double, _ y: Double, _ w: Double, _ h: Double, radius: Double = 0, fill: UInt32? = nil, stroke: UInt32? = nil) {
  let rect = CGRect(x: x, y: y, width: w, height: h)
  if let fill {
    context.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
    context.setFillColor(color(fill))
    context.fillPath()
  }
  if let stroke {
    // A 1 pt border inside the box, as CSS draws it.
    let inner = rect.insetBy(dx: 0.5, dy: 0.5)
    context.addPath(CGPath(roundedRect: inner, cornerWidth: max(0, radius - 0.5), cornerHeight: max(0, radius - 0.5), transform: nil))
    context.setStrokeColor(color(stroke))
    context.setLineWidth(1)
    context.strokePath()
  }
}

/** A run of text in the system font, in a line box `lineHeight` tall from `top`: left at `x`, or centred in `x ..< x + within`, or ending at `x` (`alignRight`). */
func text(_ string: String, size: Double, weight: NSFont.Weight, hex: UInt32, x: Double, top: Double, lineHeight: Double, within: Double? = nil, alignRight: Bool = false) -> Double {
  let font = NSFont.systemFont(ofSize: size, weight: weight)
  let line = CTLineCreateWithAttributedString(NSAttributedString(string: string, attributes: [.font: font, .foregroundColor: NSColor(cgColor: color(hex))!]))
  var ascent: CGFloat = 0, descent: CGFloat = 0, leading: CGFloat = 0
  let advance = CTLineGetTypographicBounds(line, &ascent, &descent, &leading)
  let left = within.map { x + ($0 - advance) / 2 } ?? (alignRight ? x - advance : x)
  // The baseline as a line box places it: half the leading above the font's ascent.
  let baseline = top + (lineHeight - (ascent + descent)) / 2 + ascent
  context.saveGState()
  context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
  context.textPosition = CGPoint(x: left, y: baseline)
  CTLineDraw(line, context)
  context.restoreGState()
  return advance
}

box(0, 0, width, height, fill: 0xffffff)
// The status bar: the time, and the battery.
_ = text("9:41", size: 17, weight: .semibold, hex: 0x000000, x: 24, top: 15, lineHeight: 22, within: 96)
box(332, 18, 25, 12, radius: 3.5, stroke: 0x8c8c8c)
box(334, 20, 19, 8, radius: 2, fill: 0x000000)
// The mark: a rounded square, a smaller one in it.
box(24, 86, 56, 56, radius: 16, fill: 0x4f46e5)
box(42, 104, 20, 20, radius: 6, fill: 0xffffff)
_ = text("Welcome back", size: 28, weight: .bold, hex: 0x111827, x: 24, top: 166, lineHeight: 34)
_ = text("Sign in to keep your lists in sync.", size: 15, weight: .regular, hex: 0x6b7280, x: 24, top: 206, lineHeight: 20)
_ = text("Email", size: 13, weight: .semibold, hex: 0x374151, x: 24, top: 254, lineHeight: 16)
box(24, 276, 342, 52, radius: 12, fill: 0xf9fafb, stroke: 0xd1d5db)
_ = text("you@example.com", size: 16, weight: .regular, hex: 0x9ca3af, x: 40, top: 292, lineHeight: 20)
_ = text("Password", size: 13, weight: .semibold, hex: 0x374151, x: 24, top: 344, lineHeight: 16)
box(24, 366, 342, 52, radius: 12, fill: 0xf9fafb, stroke: 0xd1d5db)
_ = text("At least 8 characters", size: 16, weight: .regular, hex: 0x9ca3af, x: 40, top: 382, lineHeight: 20)
_ = text("Forgot password?", size: 14, weight: .medium, hex: 0x4f46e5, x: 366, top: 430, lineHeight: 18, alignRight: true)
box(24, 472, 342, 52, radius: 12, fill: 0x4f46e5)
_ = text("Sign in", size: 17, weight: .semibold, hex: 0xffffff, x: 24, top: 488, lineHeight: 20, within: 342)
box(24, 556, 151, 1, fill: 0xe5e7eb)
box(215, 556, 151, 1, fill: 0xe5e7eb)
_ = text("or", size: 13, weight: .regular, hex: 0x9ca3af, x: 175, top: 548, lineHeight: 16, within: 40)
box(24, 584, 342, 52, radius: 12, fill: 0xffffff, stroke: 0xd1d5db)
_ = text("Email me a sign-in link", size: 16, weight: .semibold, hex: 0x111827, x: 24, top: 600, lineHeight: 20, within: 342)
// The footer: two runs, centred together.
let footer = NSFont.systemFont(ofSize: 14, weight: .regular), footerLink = NSFont.systemFont(ofSize: 14, weight: .semibold)
let footerWidth = CTLineGetTypographicBounds(CTLineCreateWithAttributedString(NSAttributedString(string: "New here? ", attributes: [.font: footer])), nil, nil, nil)
  + CTLineGetTypographicBounds(CTLineCreateWithAttributedString(NSAttributedString(string: "Create an account", attributes: [.font: footerLink])), nil, nil, nil)
let footerLeft = (width - footerWidth) / 2
let first = text("New here? ", size: 14, weight: .regular, hex: 0x6b7280, x: footerLeft, top: 764, lineHeight: 18)
_ = text("Create an account", size: 14, weight: .semibold, hex: 0x4f46e5, x: footerLeft + first, top: 764, lineHeight: 18)
// The home indicator.
box(128, 831, 134, 5, radius: 2.5, fill: 0x000000)

let out = URL(fileURLWithPath: CommandLine.arguments[1])
let destination = CGImageDestinationCreateWithURL(out as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(destination, context.makeImage()!, nil)
guard CGImageDestinationFinalize(destination) else { fatalError("could not write \(out.path)") }
