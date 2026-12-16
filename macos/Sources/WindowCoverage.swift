import AppKit

enum WindowCoverage {
    // Core Graphics counts down from the top of the primary screen. AppKit
    // counts up from its bottom, even for a display above or left of it.
    static func desktopArea(_ frame: CGRect, primaryTop: CGFloat) -> CGRect {
        CGRect(x: frame.minX, y: primaryTop - frame.maxY, width: frame.width, height: frame.height)
    }

    // Subtract each window from the still exposed rectangles. A bounding
    // box around the windows would also hide gaps between them.
    static func covers(_ area: CGRect, windows: [CGRect]) -> Bool {
        guard !area.isEmpty else { return false }
        var exposed = [area]
        for window in windows where window.intersects(area) {
            var next: [CGRect] = []
            for part in exposed {
                let overlap = part.intersection(window)
                if overlap.isEmpty {
                    next.append(part)
                    continue
                }
                if part.minY < overlap.minY {
                    next.append(CGRect(x: part.minX, y: part.minY, width: part.width, height: overlap.minY - part.minY))
                }
                if overlap.maxY < part.maxY {
                    next.append(CGRect(x: part.minX, y: overlap.maxY, width: part.width, height: part.maxY - overlap.maxY))
                }
                if part.minX < overlap.minX {
                    next.append(CGRect(x: part.minX, y: overlap.minY, width: overlap.minX - part.minX, height: overlap.height))
                }
                if overlap.maxX < part.maxX {
                    next.append(CGRect(x: overlap.maxX, y: overlap.minY, width: part.maxX - overlap.maxX, height: overlap.height))
                }
            }
            if next.isEmpty { return true }
            exposed = next
        }
        return false
    }

    // Only ordinary application windows. Ignore translucent overlays,
    // desktop icons, the menu bar and the Dock. No screen capture.
    static func windowBounds() -> [CGRect] {
        let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
        guard let list = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] else { return [] }
        return list.compactMap { info in
            guard (info[kCGWindowLayer as String] as? Int) == 0,
                  (info[kCGWindowAlpha as String] as? Double) == 1,
                  let bounds = info[kCGWindowBounds as String] as? NSDictionary
            else { return nil }
            return CGRect(dictionaryRepresentation: bounds)
        }
    }
}
