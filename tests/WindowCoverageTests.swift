import Foundation

@main
struct WindowCoverageTests {
    static func main() {
        let area = CGRect(x: 0, y: 39, width: 1800, height: 1094)
        let left = CGRect(x: -10, y: 0, width: 910, height: 1200)
        let right = CGRect(x: 900, y: 0, width: 900, height: 1200)
        let top = CGRect(x: 0, y: 0, width: 1800, height: 700)
        let bottom = CGRect(x: 0, y: 665, width: 1800, height: 535)
        precondition(!WindowCoverage.covers(area, windows: []))
        precondition(WindowCoverage.covers(area, windows: [area]))
        precondition(!WindowCoverage.covers(area, windows: [right, right]))
        precondition(WindowCoverage.covers(area, windows: [left, right]))
        precondition(!WindowCoverage.covers(area, windows: [left, right.offsetBy(dx: 1, dy: 0)]))
        precondition(!WindowCoverage.covers(area, windows: [left, top]))
        precondition(WindowCoverage.covers(area, windows: [top, bottom]))
        precondition(WindowCoverage.covers(area, windows: [left, top, bottom.intersection(right)]))
        let upper = WindowCoverage.desktopArea(CGRect(x: -781, y: 1169, width: 3440, height: 1410), primaryTop: 1169)
        precondition(upper == CGRect(x: -781, y: -1410, width: 3440, height: 1410))
        let half = CGRect(x: -781, y: -1410, width: 1720, height: 1410)
        precondition(WindowCoverage.covers(upper, windows: [half, half.offsetBy(dx: 1720, dy: 0)]))
        precondition(!WindowCoverage.covers(area, windows: [upper]))
        print("11/11 langų išdėstymo patikrų praėjo")
    }
}
