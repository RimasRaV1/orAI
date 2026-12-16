import AppKit
import Foundation
import ServiceManagement

struct AtmospherePresetOption: Sendable {
    let id: String
    let title: String

    static let all: [AtmospherePresetOption] = [
        AtmospherePresetOption(id: "calm-sun", title: "Giedra ramybė"),
        AtmospherePresetOption(id: "summer-heat", title: "Vasaros kaitra"),
        AtmospherePresetOption(id: "morning-fog", title: "Rūko rytas"),
        AtmospherePresetOption(id: "fine-drizzle", title: "Smulki dulksna"),
        AtmospherePresetOption(id: "heavy-downpour", title: "Smarki liūtis"),
        AtmospherePresetOption(id: "freezing-rain", title: "Lijundra ir šerkšnas"),
        AtmospherePresetOption(id: "hail-squall", title: "Krušos škvalas"),
        AtmospherePresetOption(id: "arctic-freeze", title: "Speigas ir snygis"),
        AtmospherePresetOption(id: "geomagnetic-aurora", title: "Geomagnetinė audra"),
        AtmospherePresetOption(id: "night-storm", title: "Naktinė audra")
    ]
}

@MainActor
protocol MenuBarControllerDelegate: AnyObject {
    func menuBarDidTogglePlay()
    func menuBarDidToggleControlMode()
    func menuBarDidSelectDesktopView(_ view: DesktopViewMode)
    func menuBarDidSelectLiveWeather()
    func menuBarDidSelectPreset(_ presetId: String)
    func menuBarDidToggleShowOnAllScreens(_ enabled: Bool)
    func menuBarDidToggleBatterySaverFps(_ enabled: Bool)
    func menuBarDidTogglePauseVisualsOnLock(_ enabled: Bool)
    func menuBarDidRequestQuit()
}

@MainActor
final class MenuBarController: NSObject, NSMenuDelegate {
    weak var delegate: MenuBarControllerDelegate?

    private let statusItem: NSStatusItem
    private let menu: NSMenu

    private let statusHeaderItem = NSMenuItem(title: "Kraunama atmosfera...", action: nil, keyEquivalent: "")
    private let playToggleItem = NSMenuItem(title: "Groti atmosferą", action: #selector(handleTogglePlay), keyEquivalent: "")
    private let controlModeItem = NSMenuItem(title: "Atverti reguliavimą (Cmd+Shift+O)", action: #selector(handleToggleControlMode), keyEquivalent: "")

    private let cleanViewItem = NSMenuItem(title: "Tik švari vizualizacija (Fokusas)", action: #selector(handleSelectCleanView), keyEquivalent: "")
    private let centerViewItem = NSMenuItem(title: "Centrinis macOS vaizdas (be fono)", action: #selector(handleSelectCenterView), keyEquivalent: "")
    private let hudViewItem = NSMenuItem(title: "Kompaktiškas rodiklis kampe", action: #selector(handleSelectHudView), keyEquivalent: "")

    private let scenariosMenu = NSMenu(title: "Greiti scenarijai")
    private let liveWeatherItem = NSMenuItem(title: "Gyvi orai (reali prognozė)", action: #selector(handleSelectLiveWeather), keyEquivalent: "")
    private var presetMenuItems: [String: NSMenuItem] = [:]

    private let allScreensItem = NSMenuItem(title: "Rodyti visuose ekranuose", action: #selector(handleToggleAllScreens), keyEquivalent: "")
    private let batterySaverItem = NSMenuItem(title: "Taupus režimas (30 fps fone)", action: #selector(handleToggleBatterySaver), keyEquivalent: "")
    private let pauseOnLockItem = NSMenuItem(title: "Pristabdyti vizualą užrakinus ekraną", action: #selector(handleTogglePauseOnLock), keyEquivalent: "")
    private let launchAtLoginItem = NSMenuItem(title: "Paleisti prisijungus prie Mac", action: #selector(handleToggleLaunchAtLogin), keyEquivalent: "")
    private let quitItem = NSMenuItem(title: "Išeiti iš orAI", action: #selector(handleQuit), keyEquivalent: "q")

    private var telemetry = AtmosphereTelemetry()
    private var isControlMode: Bool = false
    private var desktopView: DesktopViewMode
    private var showOnAllScreens: Bool
    private var batterySaverFps: Bool
    private var pauseVisualsOnLock: Bool

    init(
        desktopView: DesktopViewMode,
        showOnAllScreens: Bool,
        batterySaverFps: Bool,
        pauseVisualsOnLock: Bool
    ) {
        self.desktopView = desktopView
        self.showOnAllScreens = showOnAllScreens
        self.batterySaverFps = batterySaverFps
        self.pauseVisualsOnLock = pauseVisualsOnLock

        self.statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        self.menu = NSMenu(title: "orAI")

        super.init()
        buildMenu()
        configureStatusButton()
        refreshMenuState()
    }

    func updateTelemetry(_ telemetry: AtmosphereTelemetry) {
        self.telemetry = telemetry
        refreshMenuState()
    }

    func updateControlMode(_ isControlMode: Bool) {
        self.isControlMode = isControlMode
        refreshMenuState()
    }

    func updateDesktopView(_ view: DesktopViewMode) {
        self.desktopView = view
        refreshMenuState()
    }

    func updatePreferences(showOnAllScreens: Bool, batterySaverFps: Bool, pauseVisualsOnLock: Bool) {
        self.showOnAllScreens = showOnAllScreens
        self.batterySaverFps = batterySaverFps
        self.pauseVisualsOnLock = pauseVisualsOnLock
        refreshMenuState()
    }

    // MARK: - Setup

    private func configureStatusButton() {
        guard let button = statusItem.button else { return }
        button.imagePosition = .imageOnly
        button.toolTip = "orAI"
        updateStatusIcon(isPlaying: false)
        statusItem.menu = menu
    }

    private func updateStatusIcon(isPlaying: Bool) {
        guard let button = statusItem.button else { return }
        let symbolName = isPlaying ? "waveform.circle.fill" : "waveform"
        let description = isPlaying ? "orAI - groja" : "orAI"
        let config = NSImage.SymbolConfiguration(pointSize: 15, weight: .medium)
        if let image = NSImage(systemSymbolName: symbolName, accessibilityDescription: description)?.withSymbolConfiguration(config) {
            image.isTemplate = true
            button.image = image
        } else {
            button.title = "orAI"
        }
    }

    private func buildMenu() {
        menu.delegate = self
        menu.autoenablesItems = false

        statusHeaderItem.isEnabled = false
        menu.addItem(statusHeaderItem)
        let source = NSMenuItem(title: "Orų duomenys · Open-Meteo", action: #selector(openWeatherSource), keyEquivalent: "")
        source.target = self
        menu.addItem(source)

        playToggleItem.target = self
        menu.addItem(playToggleItem)

        controlModeItem.target = self
        menu.addItem(controlModeItem)

        menu.addItem(.separator())

        if #available(macOS 14.0, *) {
            menu.addItem(NSMenuItem.sectionHeader(title: "Darbalaukio vaizdas"))
        } else {
            let header = NSMenuItem(title: "Darbalaukio vaizdas", action: nil, keyEquivalent: "")
            header.isEnabled = false
            menu.addItem(header)
        }

        cleanViewItem.target = self
        centerViewItem.target = self
        hudViewItem.target = self
        menu.addItem(cleanViewItem)
        menu.addItem(centerViewItem)
        menu.addItem(hudViewItem)

        let scenariosItem = NSMenuItem(title: "Greiti scenarijai", action: nil, keyEquivalent: "")
        liveWeatherItem.target = self
        scenariosMenu.addItem(liveWeatherItem)
        scenariosMenu.addItem(.separator())

        for preset in AtmospherePresetOption.all {
            let item = NSMenuItem(title: preset.title, action: #selector(handleSelectPreset(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = preset.id
            presetMenuItems[preset.id] = item
            scenariosMenu.addItem(item)
        }
        scenariosItem.submenu = scenariosMenu
        menu.addItem(scenariosItem)

        menu.addItem(.separator())

        allScreensItem.target = self
        batterySaverItem.target = self
        pauseOnLockItem.target = self
        launchAtLoginItem.target = self

        menu.addItem(allScreensItem)
        menu.addItem(batterySaverItem)
        menu.addItem(pauseOnLockItem)
        menu.addItem(launchAtLoginItem)

        menu.addItem(.separator())

        quitItem.target = self
        menu.addItem(quitItem)
    }

    // MARK: - NSMenuDelegate

    func menuWillOpen(_ menu: NSMenu) {
        refreshLaunchAtLoginState()
    }

    // MARK: - State Rendering

    private func refreshMenuState() {
        updateStatusIcon(isPlaying: telemetry.isPlaying)

        let statusText = formatStatusSummary(telemetry)
        statusHeaderItem.title = statusText
        statusItem.button?.toolTip = telemetry.locationName.isEmpty
            ? "orAI"
            : "orAI - \(statusText)"

        playToggleItem.title = telemetry.isPlaying ? "Pristabdyti garsą" : "Groti atmosferą"
        controlModeItem.title = isControlMode
            ? "Grįžti į darbalaukį (Esc)"
            : "Atverti reguliavimą (Cmd+Shift+O)"

        cleanViewItem.state = (desktopView == .wallpaperClean) ? .on : .off
        centerViewItem.state = (desktopView == .wallpaperCenter) ? .on : .off
        hudViewItem.state = (desktopView == .wallpaperHud) ? .on : .off

        let isSimulation = (telemetry.source == "simulation")
        liveWeatherItem.state = isSimulation ? .off : .on
        for (presetId, item) in presetMenuItems {
            item.state = (isSimulation && telemetry.presetId == presetId) ? .on : .off
        }

        allScreensItem.state = showOnAllScreens ? .on : .off
        batterySaverItem.state = batterySaverFps ? .on : .off
        pauseOnLockItem.state = pauseVisualsOnLock ? .on : .off

        refreshLaunchAtLoginState()
    }

    private func formatStatusSummary(_ telemetry: AtmosphereTelemetry) -> String {
        guard !telemetry.locationName.isEmpty else {
            return "Kraunama atmosfera..."
        }

        var parts: [String] = [telemetry.locationName]

        if let temp = telemetry.temperature {
            let normalized = abs(temp) < 0.05 ? 0.0 : temp
            parts.append(String(format: "%.1f°C", normalized))
        }

        let cover = telemetry.surfaceCoverLabelLt.trimmingCharacters(in: .whitespacesAndNewlines)
        let season = telemetry.seasonLabelLt.trimmingCharacters(in: .whitespacesAndNewlines)
        if !cover.isEmpty && cover.lowercased() != "sausa danga" {
            parts.append(cover)
        } else if !season.isEmpty {
            parts.append(season)
        }

        if !telemetry.soundLabelLt.isEmpty {
            parts.append(telemetry.soundLabelLt)
        } else if !telemetry.conditionLabel.isEmpty {
            parts.append(telemetry.conditionLabel)
        }

        return parts.joined(separator: " · ")
    }

    private func refreshLaunchAtLoginState() {
        let status = SMAppService.mainApp.status
        launchAtLoginItem.state = (status == .enabled) ? .on : .off
    }

    // MARK: - Actions

    @objc private func openWeatherSource() {
        if let url = URL(string: "https://open-meteo.com/") { NSWorkspace.shared.open(url) }
    }

    @objc private func handleTogglePlay() {
        delegate?.menuBarDidTogglePlay()
    }

    @objc private func handleToggleControlMode() {
        delegate?.menuBarDidToggleControlMode()
    }

    @objc private func handleSelectCleanView() {
        desktopView = .wallpaperClean
        refreshMenuState()
        delegate?.menuBarDidSelectDesktopView(.wallpaperClean)
    }

    @objc private func handleSelectCenterView() {
        desktopView = .wallpaperCenter
        refreshMenuState()
        delegate?.menuBarDidSelectDesktopView(.wallpaperCenter)
    }

    @objc private func handleSelectHudView() {
        desktopView = .wallpaperHud
        refreshMenuState()
        delegate?.menuBarDidSelectDesktopView(.wallpaperHud)
    }

    @objc private func handleSelectLiveWeather() {
        delegate?.menuBarDidSelectLiveWeather()
    }

    @objc private func handleSelectPreset(_ sender: NSMenuItem) {
        guard let presetId = sender.representedObject as? String else { return }
        delegate?.menuBarDidSelectPreset(presetId)
    }

    @objc private func handleToggleAllScreens() {
        showOnAllScreens.toggle()
        refreshMenuState()
        delegate?.menuBarDidToggleShowOnAllScreens(showOnAllScreens)
    }

    @objc private func handleToggleBatterySaver() {
        batterySaverFps.toggle()
        refreshMenuState()
        delegate?.menuBarDidToggleBatterySaverFps(batterySaverFps)
    }

    @objc private func handleTogglePauseOnLock() {
        pauseVisualsOnLock.toggle()
        refreshMenuState()
        delegate?.menuBarDidTogglePauseVisualsOnLock(pauseVisualsOnLock)
    }

    @objc private func handleToggleLaunchAtLogin() {
        let service = SMAppService.mainApp
        let currentlyEnabled = (service.status == .enabled)

        do {
            if currentlyEnabled {
                try service.unregister()
            } else {
                try service.register()
            }
        } catch {
            NSLog("orAI: SMAppService toggle failed: %@", error.localizedDescription)
            let alert = NSAlert()
            alert.alertStyle = .informational
            alert.messageText = "Nepavyko pakeisti automatinio paleidimo"
            alert.informativeText = "Jei programa paleista be Apple kūrėjo parašo arba iš laikino aplanko, pridėkite ją prie Prisijungimo elementų per Sistemos nustatymus (Bendrieji - Prisijungimo elementai).\n\nTechninė priežastis: \(error.localizedDescription)"
            alert.addButton(withTitle: "Gerai")
            NSApp.activate(ignoringOtherApps: true)
            alert.runModal()
        }

        refreshLaunchAtLoginState()
    }

    @objc private func handleQuit() {
        delegate?.menuBarDidRequestQuit()
    }
}
