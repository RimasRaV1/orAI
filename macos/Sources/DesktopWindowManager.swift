import AppKit
import CoreGraphics
import Foundation
import WebKit

enum DesktopViewMode: String, Sendable {
    case wallpaperClean = "wallpaper-clean"
    case wallpaperCenter = "wallpaper-center"
    case wallpaperHud = "wallpaper-hud"

    var queryValue: String {
        switch self {
        case .wallpaperClean:
            return "clean"
        case .wallpaperCenter:
            return "center"
        case .wallpaperHud:
            return "hud"
        }
    }

    init?(fromRawOrQuery value: String) {
        switch value.lowercased() {
        case "clean", "wallpaper-clean":
            self = .wallpaperClean
        case "center", "wallpaper-center":
            self = .wallpaperCenter
        case "hud", "wallpaper-hud":
            self = .wallpaperHud
        default:
            return nil
        }
    }
}

struct AtmosphereTelemetry: Sendable {
    var isPlaying: Bool = false
    var locationName: String = ""
    var temperature: Double?
    var conditionLabel: String = ""
    var soundLabelLt: String = ""
    var source: String = "live"
    var presetId: String?
    var desktopMode: String = DesktopViewMode.wallpaperCenter.rawValue
    var seasonLabelLt: String = ""
    var surfaceCoverLabelLt: String = ""
}

final class WallpaperWindow: NSWindow {
    var allowKeyAndMain: Bool = false

    override var canBecomeKey: Bool {
        allowKeyAndMain
    }

    override var canBecomeMain: Bool {
        allowKeyAndMain
    }

    convenience init(screenFrame: NSRect) {
        self.init(
            contentRect: screenFrame,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        isReleasedWhenClosed = false
        isMovable = false
        isMovableByWindowBackground = false
        acceptsMouseMovedEvents = true
        hidesOnDeactivate = false
    }
}

final class DesktopWebView: WKWebView {
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        super.willOpenMenu(menu, with: event)
        let blockedIdentifiers: Set<String> = [
            "WKMenuItemIdentifierReload",
            "WKMenuItemIdentifierOpenLinkInNewWindow",
            "WKMenuItemIdentifierDownloadLinkedFile"
        ]
        for item in menu.items {
            if let identifier = item.identifier?.rawValue, blockedIdentifiers.contains(identifier) {
                menu.removeItem(item)
            }
        }
    }
}

private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var target: DesktopWindowManager?

    init(target: DesktopWindowManager) {
        self.target = target
        super.init()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        MainActor.assumeIsolated {
            target?.handleScriptMessage(message)
        }
    }
}

@MainActor
final class DesktopWindowManager: NSObject, WKNavigationDelegate, WKUIDelegate {
    private static let bridgeHandlerName = "oraiDesktop"

    private struct SecondaryDisplayEntry {
        let displayID: CGDirectDisplayID
        let window: WallpaperWindow
        let webView: DesktopWebView
        var isReady: Bool
    }

    private let baseURL: URL
    private let desktopWindowLevel = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) + 1)
    private let wallpaperCollectionBehavior: NSWindow.CollectionBehavior = [
        .canJoinAllSpaces,
        .stationary,
        .ignoresCycle,
        .fullScreenNone
    ]
    private let controlCollectionBehavior: NSWindow.CollectionBehavior = [
        .moveToActiveSpace,
        .fullScreenAuxiliary
    ]

    private(set) var isControlMode: Bool = false
    private(set) var desktopView: DesktopViewMode
    private(set) var showOnAllScreens: Bool
    private(set) var batterySaverFps: Bool
    private(set) var pauseVisualsOnLock: Bool

    var onTelemetryUpdate: ((AtmosphereTelemetry) -> Void)?
    var onControlModeChanged: ((Bool) -> Void)?
    var onDesktopViewChangedFromWeb: ((DesktopViewMode) -> Void)?

    private var primaryWindow: WallpaperWindow?
    private var primaryWebView: DesktopWebView?
    private var primaryReady: Bool = false
    private var secondaryDisplays: [CGDirectDisplayID: SecondaryDisplayEntry] = [:]

    private var lastSyncedSnapshotJSON: String?
    private var previousFrontmostApp: NSRunningApplication?

    private var isScreenLocked: Bool = false
    private var isDisplayAsleep: Bool = false
    private var lastAppliedRenderPaused: Bool?

    private var screenObserver: NSObjectProtocol?
    private var workspaceObservers: [NSObjectProtocol] = []
    private var distributedObservers: [NSObjectProtocol] = []

    init(
        baseURL: URL,
        desktopView: DesktopViewMode,
        showOnAllScreens: Bool,
        batterySaverFps: Bool,
        pauseVisualsOnLock: Bool
    ) {
        self.baseURL = baseURL
        self.desktopView = desktopView
        self.showOnAllScreens = showOnAllScreens
        self.batterySaverFps = batterySaverFps
        self.pauseVisualsOnLock = pauseVisualsOnLock
        super.init()
    }

    func start() {
        installObservers()
        setupPrimaryWindow()
        reconcileSecondaryScreens()
    }

    func stop() {
        removeObservers()
        teardownSecondaryWindows()
        teardownPrimaryWindow()
    }

    // MARK: - Mode Switching

    func toggleControlMode() {
        if isControlMode {
            exitControlMode()
        } else {
            enterControlMode()
        }
    }

    func enterControlMode() {
        guard let window = primaryWindow, let webView = primaryWebView else { return }

        if !isControlMode {
            if let frontmost = NSWorkspace.shared.frontmostApplication,
               frontmost.processIdentifier != NSRunningApplication.current.processIdentifier {
                previousFrontmostApp = frontmost
            }
            isControlMode = true
        }

        if let primaryScreen = NSScreen.screens.first {
            window.setFrame(primaryScreen.frame, display: true)
            updateControlInset(for: primaryScreen)
        }

        window.collectionBehavior = controlCollectionBehavior
        window.level = .floating
        window.ignoresMouseEvents = false
        window.allowKeyAndMain = true

        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(webView)

        evaluateJS("window.__oraiDesktop?.setDesktopMode('control');", on: webView)
        evaluateJS("window.__oraiDesktop?.setFpsLimit(60);", on: webView)
        onControlModeChanged?(true)
    }

    func exitControlMode() {
        guard let window = primaryWindow, let webView = primaryWebView else { return }

        isControlMode = false

        evaluateJS(
            "window.__oraiDesktop?.setDesktopMode(\(Self.jsStringLiteral(desktopView.rawValue)));",
            on: webView
        )
        evaluateJS("window.__oraiDesktop?.setFpsLimit(\(wallpaperFpsLimit));", on: webView)

        window.allowKeyAndMain = false
        window.ignoresMouseEvents = true
        window.collectionBehavior = wallpaperCollectionBehavior
        window.level = desktopWindowLevel
        if let primaryScreen = NSScreen.screens.first {
            window.setFrame(primaryScreen.frame, display: true)
        }
        window.orderBack(nil)

        if let previousApp = previousFrontmostApp, !previousApp.isTerminated {
            previousApp.activate(options: [])
        }
        previousFrontmostApp = nil

        onControlModeChanged?(false)
    }

    // MARK: - Settings & Bridge Commands

    func setDesktopView(_ view: DesktopViewMode) {
        desktopView = view

        if let primaryWebView, !isControlMode {
            evaluateJS(
                "window.__oraiDesktop?.setDesktopMode(\(Self.jsStringLiteral(view.rawValue)));",
                on: primaryWebView
            )
        }

        // Keep secondary displays strictly on clean visual mode (no duplicated center/HUD text)
        for entry in secondaryDisplays.values {
            evaluateJS(
                "window.__oraiDesktop?.setDesktopMode(\(Self.jsStringLiteral(DesktopViewMode.wallpaperClean.rawValue)));",
                on: entry.webView
            )
        }
    }

    func setShowOnAllScreens(_ enabled: Bool) {
        guard showOnAllScreens != enabled else { return }
        showOnAllScreens = enabled
        reconcileSecondaryScreens()
    }

    func setBatterySaverFps(_ enabled: Bool) {
        batterySaverFps = enabled
        applyFpsLimits()
    }

    func setPauseVisualsOnLock(_ enabled: Bool) {
        pauseVisualsOnLock = enabled
        applyRenderPausedState(force: true)
    }

    func togglePlay() {
        guard let primaryWebView else { return }
        evaluateJS("window.__oraiDesktop?.togglePlay();", on: primaryWebView)
    }

    func setPlaying(_ shouldPlay: Bool) {
        guard let primaryWebView else { return }
        evaluateJS("window.__oraiDesktop?.setPlaying(\(shouldPlay ? "true" : "false"));", on: primaryWebView)
    }

    func selectLiveWeather() {
        guard let primaryWebView else { return }
        evaluateJS("window.__oraiDesktop?.selectLiveWeather();", on: primaryWebView)
    }

    func selectPreset(_ presetId: String) {
        guard let primaryWebView else { return }
        evaluateJS("window.__oraiDesktop?.selectPreset(\(Self.jsStringLiteral(presetId)));", on: primaryWebView)
    }

    // MARK: - Window & WebView Construction

    private var wallpaperFpsLimit: Int {
        batterySaverFps ? 30 : 60
    }

    private var effectiveRenderPaused: Bool {
        pauseVisualsOnLock && (isScreenLocked || isDisplayAsleep)
    }

    private func makeWebViewConfiguration() -> WKWebViewConfiguration {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsAirPlayForMediaPlayback = false

        let userContentController = WKUserContentController()
        userContentController.add(WeakScriptMessageHandler(target: self), name: Self.bridgeHandlerName)
        config.userContentController = userContentController

        return config
    }

    private func makeDesktopWebView(frame: NSRect) -> DesktopWebView {
        let config = makeWebViewConfiguration()
        let webView = DesktopWebView(frame: frame, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.autoresizingMask = [.width, .height]
        webView.setValue(false, forKey: "drawsBackground")
        webView.wantsLayer = true
        webView.layer?.backgroundColor = NSColor.clear.cgColor
        return webView
    }

    private func makeAppURL(isSecondary: Bool) -> URL {
        var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) ?? URLComponents()
        components.path = "/"
        let viewQuery = isSecondary ? DesktopViewMode.wallpaperClean.queryValue : desktopView.queryValue
        var queryItems = [
            URLQueryItem(name: "desktop", value: "1"),
            URLQueryItem(name: "desktopView", value: viewQuery)
        ]
        if isSecondary {
            queryItems.append(URLQueryItem(name: "secondary", value: "1"))
        }
        components.queryItems = queryItems
        return components.url ?? baseURL
    }

    private func configureAsWallpaper(_ window: WallpaperWindow, frame: NSRect) {
        window.allowKeyAndMain = false
        window.ignoresMouseEvents = true
        window.collectionBehavior = wallpaperCollectionBehavior
        window.level = desktopWindowLevel
        window.setFrame(frame, display: true)
        window.orderBack(nil)
    }

    private func setupPrimaryWindow() {
        guard primaryWindow == nil, let primaryScreen = NSScreen.screens.first else { return }

        let window = WallpaperWindow(screenFrame: primaryScreen.frame)
        let bounds = NSRect(origin: .zero, size: primaryScreen.frame.size)
        let webView = makeDesktopWebView(frame: bounds)
        window.contentView = webView

        primaryWindow = window
        primaryWebView = webView
        primaryReady = false

        configureAsWallpaper(window, frame: primaryScreen.frame)
        let url = makeAppURL(isSecondary: false)
        webView.load(URLRequest(url: url))
    }

    private func teardownPrimaryWindow() {
        primaryWebView?.configuration.userContentController.removeScriptMessageHandler(forName: Self.bridgeHandlerName)
        primaryWebView?.navigationDelegate = nil
        primaryWebView?.uiDelegate = nil
        primaryWindow?.orderOut(nil)
        primaryWindow?.close()
        primaryWindow = nil
        primaryWebView = nil
        primaryReady = false
    }

    private func updateControlInset(for screen: NSScreen) {
        guard let primaryWebView else { return }
        // The borderless window covers the entire screen, including the menu bar.
        // The camera and menu share the same strip at the top.
        let menuHeight = screen.frame.maxY - screen.visibleFrame.maxY
        let inset = max(menuHeight, screen.safeAreaInsets.top, NSStatusBar.system.thickness)
        evaluateJS(
            "document.documentElement.style.setProperty('--macos-top-inset', '\(ceil(inset))px');",
            on: primaryWebView
        )
    }

    private func reconcileScreens() {
        let screens = NSScreen.screens
        if let primaryScreen = screens.first {
            if primaryWindow == nil {
                setupPrimaryWindow()
            } else if let primaryWindow {
                primaryWindow.setFrame(primaryScreen.frame, display: true)
                if isControlMode {
                    updateControlInset(for: primaryScreen)
                } else {
                    primaryWindow.level = desktopWindowLevel
                    primaryWindow.orderBack(nil)
                }
            }
        }
        reconcileSecondaryScreens()
    }

    private func reconcileSecondaryScreens() {
        guard showOnAllScreens else {
            teardownSecondaryWindows()
            return
        }

        let secondaryScreens = Array(NSScreen.screens.dropFirst())
        var activeIDs = Set<CGDirectDisplayID>()

        for screen in secondaryScreens {
            guard let displayID = Self.displayID(for: screen) else { continue }
            activeIDs.insert(displayID)

            if let existing = secondaryDisplays[displayID] {
                configureAsWallpaper(existing.window, frame: screen.frame)
            } else {
                let window = WallpaperWindow(screenFrame: screen.frame)
                let bounds = NSRect(origin: .zero, size: screen.frame.size)
                let webView = makeDesktopWebView(frame: bounds)
                window.contentView = webView
                configureAsWallpaper(window, frame: screen.frame)

                let entry = SecondaryDisplayEntry(
                    displayID: displayID,
                    window: window,
                    webView: webView,
                    isReady: false
                )
                secondaryDisplays[displayID] = entry

                let url = makeAppURL(isSecondary: true)
                webView.load(URLRequest(url: url))
            }
        }

        let staleIDs = secondaryDisplays.keys.filter { !activeIDs.contains($0) }
        for staleID in staleIDs {
            if let entry = secondaryDisplays.removeValue(forKey: staleID) {
                entry.webView.configuration.userContentController.removeScriptMessageHandler(forName: Self.bridgeHandlerName)
                entry.webView.navigationDelegate = nil
                entry.webView.uiDelegate = nil
                entry.window.orderOut(nil)
                entry.window.close()
            }
        }
    }

    private func teardownSecondaryWindows() {
        for entry in secondaryDisplays.values {
            entry.webView.configuration.userContentController.removeScriptMessageHandler(forName: Self.bridgeHandlerName)
            entry.webView.navigationDelegate = nil
            entry.webView.uiDelegate = nil
            entry.window.orderOut(nil)
            entry.window.close()
        }
        secondaryDisplays.removeAll()
    }

    private static func displayID(for screen: NSScreen) -> CGDirectDisplayID? {
        guard let screenNumber = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else {
            return nil
        }
        return CGDirectDisplayID(screenNumber.uint32Value)
    }

    // MARK: - Observers (Screens, Sleep, Screen Lock)

    private func installObservers() {
        screenObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didChangeScreenParametersNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.reconcileScreens()
            }
        }

        let wsCenter = NSWorkspace.shared.notificationCenter
        let sleepNames: [NSNotification.Name] = [
            NSWorkspace.screensDidSleepNotification,
            NSWorkspace.willSleepNotification
        ]
        for name in sleepNames {
            let token = wsCenter.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.isDisplayAsleep = true
                    self?.applyRenderPausedState(force: false)
                }
            }
            workspaceObservers.append(token)
        }

        let wakeNames: [NSNotification.Name] = [
            NSWorkspace.screensDidWakeNotification,
            NSWorkspace.didWakeNotification
        ]
        for name in wakeNames {
            let token = wsCenter.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.isDisplayAsleep = false
                    self?.applyRenderPausedState(force: false)
                }
            }
            workspaceObservers.append(token)
        }

        let distCenter = DistributedNotificationCenter.default()
        let lockToken = distCenter.addObserver(
            forName: Notification.Name("com.apple.screenIsLocked"),
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.isScreenLocked = true
                self?.applyRenderPausedState(force: false)
            }
        }
        let unlockToken = distCenter.addObserver(
            forName: Notification.Name("com.apple.screenIsUnlocked"),
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.isScreenLocked = false
                self?.applyRenderPausedState(force: false)
            }
        }
        distributedObservers.append(contentsOf: [lockToken, unlockToken])
    }

    private func removeObservers() {
        if let screenObserver {
            NotificationCenter.default.removeObserver(screenObserver)
            self.screenObserver = nil
        }

        let wsCenter = NSWorkspace.shared.notificationCenter
        for token in workspaceObservers {
            wsCenter.removeObserver(token)
        }
        workspaceObservers.removeAll()

        let distCenter = DistributedNotificationCenter.default()
        for token in distributedObservers {
            distCenter.removeObserver(token)
        }
        distributedObservers.removeAll()
    }

    private func applyFpsLimits() {
        if let primaryWebView {
            let primaryFps = isControlMode ? 60 : wallpaperFpsLimit
            evaluateJS("window.__oraiDesktop?.setFpsLimit(\(primaryFps));", on: primaryWebView)
        }
        for entry in secondaryDisplays.values {
            evaluateJS("window.__oraiDesktop?.setFpsLimit(\(wallpaperFpsLimit));", on: entry.webView)
        }
    }

    private func applyRenderPausedState(force: Bool) {
        let shouldPause = effectiveRenderPaused
        if !force && lastAppliedRenderPaused == shouldPause {
            return
        }
        lastAppliedRenderPaused = shouldPause
        let arg = shouldPause ? "true" : "false"

        if let primaryWebView {
            evaluateJS("window.__oraiDesktop?.setRenderPaused(\(arg));", on: primaryWebView)
        }
        for entry in secondaryDisplays.values {
            evaluateJS("window.__oraiDesktop?.setRenderPaused(\(arg));", on: entry.webView)
        }
    }

    // MARK: - JS -> Swift Bridge Handling

    func handleScriptMessage(_ message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame,
              origin.protocol == baseURL.scheme,
              origin.host == baseURL.host, origin.port == baseURL.port,
              message.name == Self.bridgeHandlerName,
              let body = message.body as? [String: Any],
              let type = body["type"] as? String else {
            return
        }

        let isPrimary = (message.webView === primaryWebView)

        if !isPrimary {
            if type == "ready", let senderWebView = message.webView {
                markSecondaryReady(webView: senderWebView)
            }
            return
        }

        switch type {
        case "ready":
            primaryReady = true
            syncPrimaryInitialSettings()

        case "state":
            let telemetry = parseTelemetry(from: body)
            onTelemetryUpdate?(telemetry)

        case "exitControl":
            if isControlMode {
                exitControlMode()
            }

        case "setDesktopView":
            if let rawView = body["view"] as? String,
               let parsedView = DesktopViewMode(fromRawOrQuery: rawView) {
                desktopView = parsedView
                onDesktopViewChangedFromWeb?(parsedView)
                setDesktopView(parsedView)
            }

        case "syncSecondary":
            if var snapshot = body["snapshot"] as? [String: Any] {
                snapshot["desktopView"] = DesktopViewMode.wallpaperClean.rawValue
                if let json = Self.serializeJSON(snapshot) {
                    lastSyncedSnapshotJSON = json
                    broadcastSyncedStateToSecondaries(json)
                }
            }

        default:
            break
        }
    }

    private func syncPrimaryInitialSettings() {
        guard let primaryWebView else { return }
        if isControlMode, let screen = NSScreen.screens.first {
            updateControlInset(for: screen)
        }
        let modeString = isControlMode ? "control" : desktopView.rawValue
        let fps = isControlMode ? 60 : wallpaperFpsLimit
        let paused = effectiveRenderPaused ? "true" : "false"

        evaluateJS("window.__oraiDesktop?.setDesktopMode(\(Self.jsStringLiteral(modeString)));", on: primaryWebView)
        evaluateJS("window.__oraiDesktop?.setFpsLimit(\(fps));", on: primaryWebView)
        evaluateJS("window.__oraiDesktop?.setRenderPaused(\(paused));", on: primaryWebView)
        lastAppliedRenderPaused = effectiveRenderPaused
    }

    private func markSecondaryReady(webView: WKWebView) {
        for (displayID, var entry) in secondaryDisplays where entry.webView === webView {
            entry.isReady = true
            secondaryDisplays[displayID] = entry
            syncSecondaryInitialSettings(entry.webView)
            break
        }
    }

    private func syncSecondaryInitialSettings(_ webView: WKWebView) {
        let paused = effectiveRenderPaused ? "true" : "false"
        evaluateJS(
            "window.__oraiDesktop?.setDesktopMode(\(Self.jsStringLiteral(DesktopViewMode.wallpaperClean.rawValue)));",
            on: webView
        )
        evaluateJS("window.__oraiDesktop?.setFpsLimit(\(wallpaperFpsLimit));", on: webView)
        evaluateJS("window.__oraiDesktop?.setRenderPaused(\(paused));", on: webView)
        if let json = lastSyncedSnapshotJSON {
            pushSyncedState(json, to: webView)
        }
    }

    private func broadcastSyncedStateToSecondaries(_ json: String) {
        for entry in secondaryDisplays.values where entry.isReady {
            pushSyncedState(json, to: entry.webView)
        }
    }

    private func pushSyncedState(_ json: String, to webView: WKWebView) {
        evaluateJS("window.__oraiDesktop?.applySyncedState(\(Self.jsStringLiteral(json)));", on: webView)
    }

    private func parseTelemetry(from body: [String: Any]) -> AtmosphereTelemetry {
        var telemetry = AtmosphereTelemetry()
        telemetry.isPlaying = (body["isPlaying"] as? Bool) ?? false
        telemetry.locationName = (body["locationName"] as? String) ?? ""
        if let tempNum = body["temperature"] as? NSNumber {
            telemetry.temperature = tempNum.doubleValue
        }
        telemetry.conditionLabel = (body["conditionLabel"] as? String) ?? ""
        telemetry.soundLabelLt = (body["soundLabelLt"] as? String) ?? ""
        telemetry.source = (body["source"] as? String) ?? "live"
        if let preset = body["presetId"] as? String, !preset.isEmpty {
            telemetry.presetId = preset
        }
        telemetry.desktopMode = (body["desktopMode"] as? String) ?? desktopView.rawValue
        telemetry.seasonLabelLt = (body["seasonLabelLt"] as? String) ?? ""
        telemetry.surfaceCoverLabelLt = (body["surfaceCoverLabelLt"] as? String) ?? ""
        return telemetry
    }

    // MARK: - WKNavigationDelegate

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if url.scheme == baseURL.scheme && url.host == baseURL.host && url.port == baseURL.port {
            decisionHandler(.allow)
            return
        }
        openSourceLink(navigationAction)
        decisionHandler(.cancel)
    }

    private func openSourceLink(_ action: WKNavigationAction) {
        guard action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
              let url = action.request.url, url.absoluteString == "https://open-meteo.com/" else { return }
        NSWorkspace.shared.open(url)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === primaryWebView {
            if !primaryReady {
                syncPrimaryInitialSettings()
            }
        } else {
            markSecondaryReady(webView: webView)
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        NSLog("orAI: WebContent process terminated - reloading")
        if webView === primaryWebView {
            primaryReady = false
        }
        webView.reload()
    }

    // MARK: - WKUIDelegate

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        openSourceLink(navigationAction)
        return nil
    }

    // MARK: - JS Helpers

    private func evaluateJS(_ script: String, on webView: WKWebView) {
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    private static func serializeJSON(_ object: [String: Any]) -> String? {
        let sanitized = sanitizeJSONObject(object)
        guard JSONSerialization.isValidJSONObject(sanitized),
              let data = try? JSONSerialization.data(withJSONObject: sanitized, options: []) else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    private static func sanitizeJSONValue(_ value: Any) -> Any {
        if let dict = value as? [String: Any] {
            return sanitizeJSONObject(dict)
        }
        if let array = value as? [Any] {
            return array.map { sanitizeJSONValue($0) }
        }
        if let number = value as? NSNumber {
            // Preserve booleans (CFBoolean) while guarding non-finite floats/doubles
            if CFGetTypeID(number) == CFBooleanGetTypeID() {
                return number
            }
            let doubleVal = number.doubleValue
            if doubleVal.isNaN || doubleVal.isInfinite {
                return NSNull()
            }
            return number
        }
        if value is String || value is NSNull {
            return value
        }
        return NSNull()
    }

    private static func sanitizeJSONObject(_ dict: [String: Any]) -> [String: Any] {
        var result: [String: Any] = [:]
        result.reserveCapacity(dict.count)
        for (key, value) in dict {
            result[key] = sanitizeJSONValue(value)
        }
        return result
    }

    private static func jsStringLiteral(_ value: String) -> String {
        guard let encoded = try? JSONEncoder().encode(value),
              var literal = String(data: encoded, encoding: .utf8) else {
            return "\"\""
        }
        literal = literal
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        return literal
    }
}
