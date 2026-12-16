import Carbon.HIToolbox
import Foundation

@MainActor
final class HotkeyManager {
    private nonisolated static let hotkeySignature: OSType = 0x4F524149 // "ORAI"
    private nonisolated static let hotkeyID: UInt32 = 1

    private static weak var sharedInstance: HotkeyManager?

    private var hotKeyRef: EventHotKeyRef?
    private var eventHandlerRef: EventHandlerRef?
    private var onToggle: (() -> Void)?

    func register(onToggle: @escaping () -> Void) {
        unregister()
        self.onToggle = onToggle
        Self.sharedInstance = self

        var eventSpec = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )

        let handlerStatus = InstallEventHandler(
            GetApplicationEventTarget(),
            Self.carbonEventCallback,
            1,
            &eventSpec,
            nil,
            &eventHandlerRef
        )

        guard handlerStatus == noErr else {
            NSLog("orAI: failed to install Carbon hotkey event handler (status: %d)", handlerStatus)
            return
        }

        let hotKeyIdentifier = EventHotKeyID(
            signature: Self.hotkeySignature,
            id: Self.hotkeyID
        )

        let modifiers: UInt32 = UInt32(cmdKey | shiftKey)
        let keyCode: UInt32 = UInt32(kVK_ANSI_O)

        let registerStatus = RegisterEventHotKey(
            keyCode,
            modifiers,
            hotKeyIdentifier,
            GetApplicationEventTarget(),
            0,
            &hotKeyRef
        )

        if registerStatus != noErr {
            NSLog("orAI: failed to register Cmd+Shift+O hotkey (status: %d)", registerStatus)
            unregister()
        }
    }

    func unregister() {
        if let hotKeyRef {
            UnregisterEventHotKey(hotKeyRef)
            self.hotKeyRef = nil
        }
        if let eventHandlerRef {
            RemoveEventHandler(eventHandlerRef)
            self.eventHandlerRef = nil
        }
        onToggle = nil
        if Self.sharedInstance === self {
            Self.sharedInstance = nil
        }
    }

    private func fireToggle() {
        onToggle?()
    }

    private nonisolated static let carbonEventCallback: EventHandlerUPP = { _, eventRef, _ in
        guard let eventRef else {
            return OSStatus(eventNotHandledErr)
        }

        var receivedID = EventHotKeyID()
        let paramStatus = GetEventParameter(
            eventRef,
            EventParamName(kEventParamDirectObject),
            EventParamType(typeEventHotKeyID),
            nil,
            MemoryLayout<EventHotKeyID>.size,
            nil,
            &receivedID
        )

        guard paramStatus == noErr,
              receivedID.signature == HotkeyManager.hotkeySignature,
              receivedID.id == HotkeyManager.hotkeyID else {
            return OSStatus(eventNotHandledErr)
        }

        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                HotkeyManager.sharedInstance?.fireToggle()
            }
        }
        return noErr
    }
}
