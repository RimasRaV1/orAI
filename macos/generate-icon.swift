#!/usr/bin/env swift
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

// Generates a refined Nordic atmospheric macOS .iconset for orAI.
// Usage: swift generate-icon.swift <output-iconset-dir>

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: generate-icon.swift <output-iconset-dir>\n", stderr)
    exit(1)
}

let outputDir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try FileManager.default.createDirectory(at: outputDir, withIntermediateDirectories: true)

struct IconSpec {
    let filename: String
    let pixels: Int
}

let specs: [IconSpec] = [
    IconSpec(filename: "icon_16x16.png", pixels: 16),
    IconSpec(filename: "icon_16x16@2x.png", pixels: 32),
    IconSpec(filename: "icon_32x32.png", pixels: 32),
    IconSpec(filename: "icon_32x32@2x.png", pixels: 64),
    IconSpec(filename: "icon_128x128.png", pixels: 128),
    IconSpec(filename: "icon_128x128@2x.png", pixels: 256),
    IconSpec(filename: "icon_256x256.png", pixels: 256),
    IconSpec(filename: "icon_256x256@2x.png", pixels: 512),
    IconSpec(filename: "icon_512x512.png", pixels: 512),
    IconSpec(filename: "icon_512x512@2x.png", pixels: 1024)
]

func makeColor(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1.0) -> CGColor {
    CGColor(
        colorSpace: CGColorSpaceCreateDeviceRGB(),
        components: [r, g, b, a]
    )!
}

func makeSquirclePath(rect: CGRect, radius: CGFloat) -> CGPath {
    // Continuous Apple-style rounded square silhouette
    CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
}

func addHarmonicWavePath(
    to ctx: CGContext,
    rect: CGRect,
    amplitude: CGFloat,
    cycles: CGFloat,
    shift: CGFloat,
    verticalOffset: CGFloat
) {
    let steps = 240
    let startX = rect.minX + rect.width * 0.13
    let endX = rect.maxX - rect.width * 0.13
    let span = endX - startX
    let centerY = rect.midY + verticalOffset

    ctx.beginPath()
    for i in 0...steps {
        let t = CGFloat(i) / CGFloat(steps)
        let u = (t - 0.5) * 2.0 // -1.0 to +1.0 centered at optical middle
        let x = startX + t * span
        // Smooth raised-cosine envelope with zero slope at both endpoints
        let c = max(0.0, cos(u * CGFloat.pi * 0.5))
        let envelope = pow(c, 2.2)
        let wave = cos((u + shift) * CGFloat.pi * cycles)
        let y = centerY + wave * amplitude * envelope
        if i == 0 {
            ctx.move(to: CGPoint(x: x, y: y))
        } else {
            ctx.addLine(to: CGPoint(x: x, y: y))
        }
    }
}

func renderIcon(size: Int) -> CGImage? {
    let dim = CGFloat(size)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
        return nil
    }

    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)
    ctx.interpolationQuality = .high

    // Standard macOS icon canvas margin (~9.7% inset on each side)
    let inset = dim * 0.09765625
    let cardRect = CGRect(x: inset, y: inset, width: dim - inset * 2.0, height: dim - inset * 2.0)
    let cornerRadius = cardRect.width * 0.2237
    let cardPath = makeSquirclePath(rect: cardRect, radius: cornerRadius)

    // Soft ambient elevation shadow
    ctx.saveGState()
    ctx.setShadow(
        offset: CGSize(width: 0, height: -dim * 0.018),
        blur: dim * 0.042,
        color: makeColor(0.01, 0.04, 0.08, 0.42)
    )
    ctx.addPath(cardPath)
    ctx.setFillColor(makeColor(0.04, 0.09, 0.16, 1.0))
    ctx.fillPath()
    ctx.restoreGState()

    // Clip all interior layers to the squircle silhouette
    ctx.saveGState()
    ctx.addPath(cardPath)
    ctx.clip()

    // Deep atmospheric slate-navy background gradient
    let bgColors = [
        makeColor(0.028, 0.064, 0.125, 1.0),
        makeColor(0.055, 0.125, 0.215, 1.0),
        makeColor(0.085, 0.185, 0.285, 1.0)
    ] as CFArray
    let bgLocations: [CGFloat] = [0.0, 0.56, 1.0]
    if let bgGradient = CGGradient(colorsSpace: colorSpace, colors: bgColors, locations: bgLocations) {
        ctx.drawLinearGradient(
            bgGradient,
            start: CGPoint(x: cardRect.minX, y: cardRect.minY),
            end: CGPoint(x: cardRect.maxX, y: cardRect.maxY),
            options: []
        )
    }

    // Subtle Nordic aurora glow in upper-right atmosphere
    let auroraColors = [
        makeColor(0.30, 0.88, 0.84, 0.34),
        makeColor(0.18, 0.56, 0.72, 0.16),
        makeColor(0.06, 0.15, 0.26, 0.0)
    ] as CFArray
    let auroraLocations: [CGFloat] = [0.0, 0.45, 1.0]
    if let auroraGradient = CGGradient(colorsSpace: colorSpace, colors: auroraColors, locations: auroraLocations) {
        let auroraCenter = CGPoint(x: cardRect.minX + cardRect.width * 0.66, y: cardRect.minY + cardRect.height * 0.76)
        ctx.drawRadialGradient(
            auroraGradient,
            startCenter: auroraCenter,
            startRadius: 0,
            endCenter: auroraCenter,
            endRadius: cardRect.width * 0.64,
            options: [.drawsAfterEndLocation]
        )
    }

    // Secondary soft atmospheric indigo-blue bloom lower-left for depth
    let coolBloomColors = [
        makeColor(0.24, 0.44, 0.84, 0.22),
        makeColor(0.05, 0.10, 0.20, 0.0)
    ] as CFArray
    if let coolGradient = CGGradient(colorsSpace: colorSpace, colors: coolBloomColors, locations: [0.0, 1.0]) {
        let coolCenter = CGPoint(x: cardRect.minX + cardRect.width * 0.26, y: cardRect.minY + cardRect.height * 0.24)
        ctx.drawRadialGradient(
            coolGradient,
            startCenter: coolCenter,
            startRadius: 0,
            endCenter: coolCenter,
            endRadius: cardRect.width * 0.52,
            options: [.drawsAfterEndLocation]
        )
    }

    // Minimalist barometric horizon ring (subtle geometric craft detail at >= 64px)
    if size >= 64 {
        let ringRadius = cardRect.width * 0.34
        let ringRect = CGRect(
            x: cardRect.midX - ringRadius,
            y: cardRect.midY - ringRadius,
            width: ringRadius * 2.0,
            height: ringRadius * 2.0
        )
        ctx.saveGState()
        ctx.setStrokeColor(makeColor(0.70, 0.94, 0.98, 0.10))
        ctx.setLineWidth(max(1.0, dim * 0.0028))
        ctx.strokeEllipse(in: ringRect)
        ctx.restoreGState()
    }

    // Subtle centerline horizon anchor
    if size >= 32 {
        ctx.saveGState()
        ctx.setStrokeColor(makeColor(0.75, 0.96, 1.0, 0.14))
        ctx.setLineWidth(max(0.75, dim * 0.0022))
        ctx.move(to: CGPoint(x: cardRect.minX + cardRect.width * 0.14, y: cardRect.midY))
        ctx.addLine(to: CGPoint(x: cardRect.maxX - cardRect.width * 0.14, y: cardRect.midY))
        ctx.strokePath()
        ctx.restoreGState()
    }

    // Layer 1: Tertiary soft indigo-cyan atmospheric overtone wave
    ctx.saveGState()
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    addHarmonicWavePath(
        to: ctx,
        rect: cardRect,
        amplitude: cardRect.height * 0.16,
        cycles: 2.85,
        shift: -0.22,
        verticalOffset: -cardRect.height * 0.025
    )
    ctx.setStrokeColor(makeColor(0.36, 0.72, 0.94, 0.36))
    ctx.setLineWidth(max(1.2, dim * 0.015))
    ctx.strokePath()
    ctx.restoreGState()

    // Layer 2: Secondary aurora teal-cyan harmonic wave
    ctx.saveGState()
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    addHarmonicWavePath(
        to: ctx,
        rect: cardRect,
        amplitude: cardRect.height * 0.205,
        cycles: 2.15,
        shift: 0.15,
        verticalOffset: -cardRect.height * 0.005
    )
    ctx.setStrokeColor(makeColor(0.36, 0.90, 0.87, 0.64))
    ctx.setLineWidth(max(1.5, dim * 0.022))
    ctx.strokePath()
    ctx.restoreGState()

    // Layer 3: Primary luminous ice-white harmonic soundwave rising cleanly at center
    ctx.saveGState()
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    ctx.setShadow(
        offset: .zero,
        blur: dim * 0.032,
        color: makeColor(0.45, 0.94, 0.96, 0.65)
    )
    addHarmonicWavePath(
        to: ctx,
        rect: cardRect,
        amplitude: cardRect.height * 0.235,
        cycles: 2.35,
        shift: -0.03,
        verticalOffset: -cardRect.height * 0.02
    )
    ctx.setStrokeColor(makeColor(0.96, 0.995, 1.0, 0.98))
    ctx.setLineWidth(max(2.0, dim * 0.031))
    ctx.strokePath()
    ctx.restoreGState()

    // Subtle celestial zenith dot (North star / atmospheric sensor accent)
    let dotRadius = max(1.0, dim * 0.017)
    let dotCenter = CGPoint(x: cardRect.minX + cardRect.width * 0.72, y: cardRect.minY + cardRect.height * 0.73)
    ctx.saveGState()
    ctx.setShadow(offset: .zero, blur: dim * 0.025, color: makeColor(0.60, 0.98, 0.96, 0.85))
    ctx.setFillColor(makeColor(0.92, 0.99, 1.0, 0.92))
    ctx.fillEllipse(in: CGRect(
        x: dotCenter.x - dotRadius,
        y: dotCenter.y - dotRadius,
        width: dotRadius * 2.0,
        height: dotRadius * 2.0
    ))
    ctx.restoreGState()

    // Crisp glass edge inner highlight
    let borderRect = cardRect.insetBy(dx: max(0.5, dim * 0.0025), dy: max(0.5, dim * 0.0025))
    let borderPath = makeSquirclePath(rect: borderRect, radius: cornerRadius - max(0.5, dim * 0.0025))
    ctx.addPath(borderPath)
    ctx.setStrokeColor(makeColor(0.84, 0.95, 1.0, 0.22))
    ctx.setLineWidth(max(0.75, dim * 0.0045))
    ctx.strokePath()

    ctx.restoreGState()

    return ctx.makeImage()
}

func savePNG(_ image: CGImage, to url: URL) throws {
    guard let destination = CGImageDestinationCreateWithURL(
        url as CFURL,
        UTType.png.identifier as CFString,
        1,
        nil
    ) else {
        throw NSError(domain: "OrAIIconGen", code: 1, userInfo: [NSLocalizedDescriptionKey: "Failed to create PNG destination"])
    }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else {
        throw NSError(domain: "OrAIIconGen", code: 2, userInfo: [NSLocalizedDescriptionKey: "Failed to finalize PNG"])
    }
}

for spec in specs {
    guard let image = renderIcon(size: spec.pixels) else {
        fputs("Failed to render \(spec.filename)\n", stderr)
        exit(1)
    }
    try savePNG(image, to: outputDir.appendingPathComponent(spec.filename))
}

print("Generated \(specs.count) iconset PNG files in \(outputDir.path)")
