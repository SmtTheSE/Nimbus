import Foundation
import Cocoa
import ApplicationServices
import Carbon
import CoreGraphics

// MARK: - JSON & Process Utilities

let startMonotonicMs = DispatchTime.now().uptimeNanoseconds / 1_000_000

func nowRelMs() -> Int64 {
    let cur = DispatchTime.now().uptimeNanoseconds / 1_000_000
    return Int64(cur) - Int64(startMonotonicMs)
}

func emitJSON(_ obj: [String: Any]) {
    guard JSONSerialization.isValidJSONObject(obj),
          let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
          let line = String(data: data, encoding: .utf8) else {
        return
    }
    FileHandle.standardOutput.write((line + "\n").data(using: .utf8)!)
    fflush(stdout)
}

func emitResultAndExit(_ obj: [String: Any], code: Int32 = 0) -> Never {
    emitJSON(obj)
    exit(code)
}

// MARK: - Sensitive App & Field Guards (matches mcp-server/computer-use.mjs)

let sensitiveApps: Set<String> = [
    "1password", "bitwarden", "lastpass", "dashlane", "keeper", "enpass",
    "keepassxc", "keepass", "nordpass", "roboform", "proton pass",
    "keychain access", "passwords", "credential manager", "security agent", "securityagent"
]

func isSensitiveApp(_ appName: String?) -> Bool {
    guard let raw = appName else { return false }
    var n = raw.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
    if n.hasSuffix(".app") { n = String(n.dropLast(4)) }
    if n.hasSuffix(".exe") { n = String(n.dropLast(4)) }
    if n.isEmpty { return false }
    return sensitiveApps.contains { s in
        n == s || n.hasPrefix(s + " ") || n.hasSuffix(" " + s)
    }
}

func matchesSensitiveFieldPattern(_ text: String) -> Bool {
    let lower = text.lowercased()
    let keywords = ["password", "passcode", "pin", "otp", "2fa", "cvv", "secret", "token", "api_key", "apikey", "api-key"]
    return keywords.contains { lower.contains($0) }
}

// MARK: - AX Helpers

func axCopyValue(_ el: AXUIElement, _ attr: String) -> CFTypeRef? {
    var val: CFTypeRef?
    let err = AXUIElementCopyAttributeValue(el, attr as CFString, &val)
    return err == .success ? val : nil
}

func axString(_ el: AXUIElement, _ attr: String) -> String? {
    guard let val = axCopyValue(el, attr) else { return nil }
    if let s = val as? String {
        let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
    if let url = val as? URL {
        return url.absoluteString
    }
    return nil
}

func axBool(_ el: AXUIElement, _ attr: String) -> Bool? {
    guard let val = axCopyValue(el, attr) else { return nil }
    if let b = val as? Bool { return b }
    if let n = val as? NSNumber { return n.boolValue }
    return nil
}

func axElement(_ el: AXUIElement, _ attr: String) -> AXUIElement? {
    guard let val = axCopyValue(el, attr) else { return nil }
    guard CFGetTypeID(val) == AXUIElementGetTypeID() else { return nil }
    return (val as! AXUIElement)
}

func axChildren(_ el: AXUIElement) -> [AXUIElement] {
    guard let val = axCopyValue(el, kAXChildrenAttribute as String),
          let arr = val as? [AXUIElement] else {
        return []
    }
    return arr
}

func axFrame(_ el: AXUIElement) -> [String: Int]? {
    guard let posVal = axCopyValue(el, kAXPositionAttribute as String),
          let sizeVal = axCopyValue(el, kAXSizeAttribute as String),
          CFGetTypeID(posVal) == AXValueGetTypeID(),
          CFGetTypeID(sizeVal) == AXValueGetTypeID() else {
        return nil
    }
    var pt = CGPoint.zero
    var sz = CGSize.zero
    if AXValueGetValue(posVal as! AXValue, .cgPoint, &pt) &&
       AXValueGetValue(sizeVal as! AXValue, .cgSize, &sz) {
        return [
            "x": Int(round(pt.x)),
            "y": Int(round(pt.y)),
            "w": Int(round(sz.width)),
            "h": Int(round(sz.height))
        ]
    }
    return nil
}

func isElementSecure(_ el: AXUIElement) -> Bool {
    var cur: AXUIElement? = el
    for _ in 0..<4 {
        guard let node = cur else { break }
        let role = axString(node, kAXRoleAttribute as String) ?? ""
        let subrole = axString(node, kAXSubroleAttribute as String) ?? ""
        if role == "AXSecureTextField" || subrole == "AXSecureTextField" {
            return true
        }
        let hints = [
            axString(node, kAXTitleAttribute as String),
            axString(node, kAXDescriptionAttribute as String),
            axString(node, kAXIdentifierAttribute as String),
            axString(node, "AXPlaceholderValue")
        ].compactMap { $0 }.joined(separator: " ")
        if !hints.isEmpty && matchesSensitiveFieldPattern(hints) {
            return true
        }
        cur = axElement(node, kAXParentAttribute as String)
    }
    return false
}

func extractElementMeta(_ el: AXUIElement) -> [String: Any] {
    let role = axString(el, kAXRoleAttribute as String) ?? "AXUnknown"
    let subrole = axString(el, kAXSubroleAttribute as String)
    let title = axString(el, kAXTitleAttribute as String)
    let desc = axString(el, kAXDescriptionAttribute as String)
    let identifier = axString(el, kAXIdentifierAttribute as String)
    let roleDesc = axString(el, kAXRoleDescriptionAttribute as String)
    let placeholder = axString(el, "AXPlaceholderValue")
    let secure = isElementSecure(el)

    let nonInputRoles: Set<String> = ["AXStaticText", "AXButton", "AXMenuItem", "AXLink", "AXRadioButton", "AXCheckBox", "AXTabButton"]
    let safeValue: String? = (!secure && nonInputRoles.contains(role)) ? axString(el, kAXValueAttribute as String) : nil

    let label = title ?? desc ?? placeholder ?? safeValue ?? identifier ?? roleDesc ?? role
    var out: [String: Any] = [
        "role": role,
        "label": String(label.prefix(160))
    ]
    if let subrole = subrole { out["subrole"] = subrole }
    if let title = title { out["title"] = String(title.prefix(160)) }
    if let desc = desc { out["description"] = String(desc.prefix(200)) }
    if let identifier = identifier { out["identifier"] = String(identifier.prefix(120)) }
    if let roleDesc = roleDesc { out["roleDescription"] = String(roleDesc.prefix(80)) }
    if let frame = axFrame(el) { out["frame"] = frame }
    if secure { out["secure"] = true }
    return out
}

func windowTitleOf(_ el: AXUIElement?, appEl: AXUIElement?) -> String? {
    if let el = el, let win = axElement(el, kAXWindowAttribute as String) {
        if let t = axString(win, kAXTitleAttribute as String) { return t }
    }
    if let appEl = appEl, let focusedWin = axElement(appEl, kAXFocusedWindowAttribute as String) {
        if let t = axString(focusedWin, kAXTitleAttribute as String) { return t }
    }
    return nil
}

func shallowUrlFrom(_ el: AXUIElement?, appEl: AXUIElement?) -> String? {
    // Walk up a few ancestors first for AXURL
    var cur = el
    for _ in 0..<8 {
        guard let node = cur else { break }
        if let u = axString(node, kAXURLAttribute as String), u.hasPrefix("http") || u.hasPrefix("file") {
            return u
        }
        cur = axElement(node, kAXParentAttribute as String)
    }
    // Check focused window AXDocument or shallow web area
    if let appEl = appEl, let win = axElement(appEl, kAXFocusedWindowAttribute as String) {
        if let doc = axString(win, kAXDocumentAttribute as String), doc.hasPrefix("http") || doc.hasPrefix("file") {
            return doc
        }
        var queue = axChildren(win)
        var visited = 0
        while !queue.isEmpty && visited < 60 {
            let node = queue.removeFirst()
            visited += 1
            let role = axString(node, kAXRoleAttribute as String) ?? ""
            if role == "AXWebArea" || role == "AXTextField" || role == "AXComboBox" {
                if let u = axString(node, kAXURLAttribute as String), u.hasPrefix("http") {
                    return u
                }
            }
            if queue.count < 40 {
                queue.append(contentsOf: axChildren(node).prefix(12))
            }
        }
    }
    return nil
}

func frontmostAppInfo() -> (pid: pid_t, name: String, bundleId: String?, ax: AXUIElement?) {
    if let app = NSWorkspace.shared.frontmostApplication {
        let pid = app.processIdentifier
        return (pid, app.localizedName ?? "", app.bundleIdentifier, AXUIElementCreateApplication(pid))
    }
    return (0, "", nil, nil)
}

func appInfoForPid(_ pid: pid_t) -> (name: String, bundleId: String?, ax: AXUIElement) {
    let running = NSRunningApplication(processIdentifier: pid)
    return (running?.localizedName ?? "", running?.bundleIdentifier, AXUIElementCreateApplication(pid))
}

// MARK: - Subcommand: permissions

func runPermissions(requestInput: Bool) -> Never {
    if requestInput {
        _ = CGRequestListenEventAccess()
    }
    let ax = AXIsProcessTrusted()
    let input = CGPreflightListenEventAccess()
    let screen = CGPreflightScreenCaptureAccess()
    emitResultAndExit([
        "accessibility": ax,
        "inputMonitoring": input,
        "screenRecording": screen
    ])
}

// MARK: - Subcommand: watch

struct RawTapEvent {
    enum Kind { case click, key, scroll }
    let kind: Kind
    let t: Int64
    let x: Double
    let y: Double
    let button: String
    let clickCount: Int
    let dx: Int
    let dy: Int
    let keyCode: Int
    let chars: String?
    let modifiers: [String]
}

final class WatchContext {
    let ignorePid: pid_t
    let ignoreWindowTitle: String
    var tap: CFMachPort?
    private let stateLock = NSLock()
    private var _paused = false
    var paused: Bool {
        get { stateLock.lock(); defer { stateLock.unlock() }; return _paused }
        set { stateLock.lock(); _paused = newValue; stateLock.unlock() }
    }
    var lastScrollMs: Int64 = -10_000
    var lastSecureMs: Int64 = -10_000
    let inspectQueue = DispatchQueue(label: "com.nimbus.teach.inspect")
    let systemWide = AXUIElementCreateSystemWide()

    init(ignorePid: pid_t, ignoreWindowTitle: String) {
        self.ignorePid = ignorePid
        self.ignoreWindowTitle = ignoreWindowTitle
    }

    func handle(_ ev: RawTapEvent) {
        if paused { return }
        switch ev.kind {
        case .click:
            handleClick(ev)
        case .key:
            handleKey(ev)
        case .scroll:
            handleScroll(ev)
        }
    }

    private func handleClick(_ ev: RawTapEvent) {
        var hitEl: AXUIElement?
        let err = AXUIElementCopyElementAtPosition(systemWide, Float(ev.x), Float(ev.y), &hitEl)

        var pid: pid_t = 0
        if let el = hitEl {
            AXUIElementGetPid(el, &pid)
        }
        let info: (pid: pid_t, name: String, bundleId: String?, ax: AXUIElement?)
        if pid > 0 {
            let a = appInfoForPid(pid)
            info = (pid, a.name, a.bundleId, a.ax)
        } else {
            info = frontmostAppInfo()
        }

        if ignorePid > 0 && info.pid == ignorePid {
            let winTitle = windowTitleOf(hitEl, appEl: info.ax) ?? ""
            if ignoreWindowTitle.isEmpty || winTitle.contains(ignoreWindowTitle) {
                return
            }
        }
        let winTitle = windowTitleOf(hitEl, appEl: info.ax)
        if !ignoreWindowTitle.isEmpty, let wt = winTitle, wt.contains(ignoreWindowTitle) {
            return
        }

        if isSensitiveApp(info.name) {
            emitJSON([
                "t": ev.t,
                "type": "sensitive_app_blocked",
                "app": info.name
            ])
            return
        }

        var payload: [String: Any] = [
            "t": ev.t,
            "type": "click",
            "button": ev.button,
            "clickCount": ev.clickCount,
            "x": Int(round(ev.x)),
            "y": Int(round(ev.y)),
            "app": info.name
        ]
        if !ev.modifiers.isEmpty { payload["modifiers"] = ev.modifiers }
        if let bid = info.bundleId { payload["bundleId"] = bid }
        if let wt = winTitle { payload["windowTitle"] = wt }
        if let url = shallowUrlFrom(hitEl, appEl: info.ax) { payload["url"] = url }
        if err == .success, let el = hitEl {
            payload["element"] = extractElementMeta(el)
        }
        emitJSON(payload)
    }

    private func handleKey(_ ev: RawTapEvent) {
        let info = frontmostAppInfo()
        let winTitle = windowTitleOf(nil, appEl: info.ax)
        if ignorePid > 0 && info.pid == ignorePid {
            if ignoreWindowTitle.isEmpty || (winTitle?.contains(ignoreWindowTitle) ?? false) {
                return
            }
        }
        if !ignoreWindowTitle.isEmpty, let wt = winTitle, wt.contains(ignoreWindowTitle) {
            return
        }

        if isSensitiveApp(info.name) {
            if ev.t - lastSecureMs > 800 {
                lastSecureMs = ev.t
                emitJSON([
                    "t": ev.t,
                    "type": "sensitive_app_blocked",
                    "app": info.name
                ])
            }
            return
        }

        var focusedEl: AXUIElement?
        if let appAx = info.ax {
            focusedEl = axElement(appAx, kAXFocusedUIElementAttribute as String)
        }

        if let fel = focusedEl, isElementSecure(fel) {
            if ev.t - lastSecureMs > 500 {
                lastSecureMs = ev.t
                var meta = extractElementMeta(fel)
                meta["secure"] = true
                var payload: [String: Any] = [
                    "t": ev.t,
                    "type": "secure_input",
                    "app": info.name,
                    "element": meta,
                    "redacted": true
                ]
                if let wt = winTitle { payload["windowTitle"] = wt }
                emitJSON(payload)
            }
            return
        }

        let keyName = specialKeyName(ev.keyCode) ?? ev.chars ?? "key_\(ev.keyCode)"
        var payload: [String: Any] = [
            "t": ev.t,
            "type": "key",
            "key": keyName,
            "keyCode": ev.keyCode,
            "app": info.name
        ]
        if let chars = ev.chars, !chars.isEmpty, specialKeyName(ev.keyCode) == nil {
            payload["chars"] = chars
        }
        if !ev.modifiers.isEmpty { payload["modifiers"] = ev.modifiers }
        if let bid = info.bundleId { payload["bundleId"] = bid }
        if let wt = winTitle { payload["windowTitle"] = wt }
        if let fel = focusedEl {
            payload["element"] = extractElementMeta(fel)
        }
        emitJSON(payload)
    }

    private func handleScroll(_ ev: RawTapEvent) {
        if ev.t - lastScrollMs < 600 { return }
        lastScrollMs = ev.t
        let info = frontmostAppInfo()
        if isSensitiveApp(info.name) { return }
        var payload: [String: Any] = [
            "t": ev.t,
            "type": "scroll",
            "dx": ev.dx,
            "dy": ev.dy,
            "x": Int(round(ev.x)),
            "y": Int(round(ev.y)),
            "app": info.name
        ]
        if let wt = windowTitleOf(nil, appEl: info.ax) { payload["windowTitle"] = wt }
        emitJSON(payload)
    }
}

func specialKeyName(_ keyCode: Int) -> String? {
    switch keyCode {
    case 36, 76: return "Return"
    case 48: return "Tab"
    case 49: return "Space"
    case 51: return "Backspace"
    case 53: return "Escape"
    case 117: return "ForwardDelete"
    case 123: return "ArrowLeft"
    case 124: return "ArrowRight"
    case 125: return "ArrowDown"
    case 126: return "ArrowUp"
    case 122: return "F1"
    case 120: return "F2"
    case 99: return "F3"
    case 118: return "F4"
    case 96: return "F5"
    case 97: return "F6"
    case 98: return "F7"
    case 100: return "F8"
    case 101: return "F9"
    case 109: return "F10"
    case 103: return "F11"
    case 111: return "F12"
    default: return nil
    }
}

func extractModifiers(_ flags: CGEventFlags) -> [String] {
    var mods: [String] = []
    if flags.contains(.maskCommand) { mods.append("command") }
    if flags.contains(.maskControl) { mods.append("control") }
    if flags.contains(.maskAlternate) { mods.append("option") }
    if flags.contains(.maskShift) { mods.append("shift") }
    return mods
}

func extractUnicodeChar(_ event: CGEvent) -> String? {
    var length: Int = 0
    var buffer = [UniChar](repeating: 0, count: 4)
    event.keyboardGetUnicodeString(maxStringLength: 4, actualStringLength: &length, unicodeString: &buffer)
    if length <= 0 { return nil }
    let s = String(utf16CodeUnits: buffer, count: length)
    // Filter out control characters (except standard printable)
    if s.unicodeScalars.allSatisfy({ $0.value < 32 || $0.value == 127 }) {
        return nil
    }
    return s
}

func runWatch(ignorePid: pid_t, ignoreWindowTitle: String) -> Never {
    let ctx = WatchContext(ignorePid: ignorePid, ignoreWindowTitle: ignoreWindowTitle)
    let mask: CGEventMask =
        (1 << CGEventType.leftMouseDown.rawValue) |
        (1 << CGEventType.rightMouseDown.rawValue) |
        (1 << CGEventType.otherMouseDown.rawValue) |
        (1 << CGEventType.keyDown.rawValue) |
        (1 << CGEventType.scrollWheel.rawValue)

    let refcon = Unmanaged.passUnretained(ctx).toOpaque()
    let callback: CGEventTapCallBack = { _, type, event, userInfo in
        guard let userInfo = userInfo else { return Unmanaged.passUnretained(event) }
        let context = Unmanaged<WatchContext>.fromOpaque(userInfo).takeUnretainedValue()
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap = context.tap {
                CGEvent.tapEnable(tap: tap, enable: true)
            }
            return Unmanaged.passUnretained(event)
        }
        let t = nowRelMs()
        let loc = event.location
        let mods = extractModifiers(event.flags)

        switch type {
        case .leftMouseDown, .rightMouseDown, .otherMouseDown:
            let btn = type == .leftMouseDown ? "left" : type == .rightMouseDown ? "right" : "other"
            let clicks = Int(event.getIntegerValueField(.mouseEventClickState))
            let raw = RawTapEvent(kind: .click, t: t, x: loc.x, y: loc.y, button: btn, clickCount: max(1, clicks), dx: 0, dy: 0, keyCode: 0, chars: nil, modifiers: mods)
            context.inspectQueue.async { context.handle(raw) }
        case .keyDown:
            let code = Int(event.getIntegerValueField(.keyboardEventKeycode))
            let chars = extractUnicodeChar(event)
            let raw = RawTapEvent(kind: .key, t: t, x: 0, y: 0, button: "left", clickCount: 1, dx: 0, dy: 0, keyCode: code, chars: chars, modifiers: mods)
            context.inspectQueue.async { context.handle(raw) }
        case .scrollWheel:
            let dy = Int(event.getIntegerValueField(.scrollWheelEventDeltaAxis1))
            let dx = Int(event.getIntegerValueField(.scrollWheelEventDeltaAxis2))
            if dx != 0 || dy != 0 {
                let raw = RawTapEvent(kind: .scroll, t: t, x: loc.x, y: loc.y, button: "left", clickCount: 1, dx: dx, dy: dy, keyCode: 0, chars: nil, modifiers: mods)
                context.inspectQueue.async { context.handle(raw) }
            }
        default:
            break
        }
        return Unmanaged.passUnretained(event)
    }

    guard let tap = CGEvent.tapCreate(
        tap: .cgSessionEventTap,
        place: .headInsertEventTap,
        options: .listenOnly,
        eventsOfInterest: mask,
        callback: callback,
        userInfo: refcon
    ) else {
        emitResultAndExit([
            "type": "error",
            "code": "permission_denied",
            "message": "Allow Input Monitoring and Accessibility for Nimbus in System Settings -> Privacy & Security."
        ], code: 2)
    }

    ctx.tap = tap
    let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
    CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
    CGEvent.tapEnable(tap: tap, enable: true)

    // Observe app switches
    _ = NSWorkspace.shared.notificationCenter.addObserver(
        forName: NSWorkspace.didActivateApplicationNotification,
        object: nil,
        queue: nil
    ) { note in
        if ctx.paused { return }
        guard let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else { return }
        let name = app.localizedName ?? ""
        if ctx.ignorePid > 0 && app.processIdentifier == ctx.ignorePid { return }
        let t = nowRelMs()
        ctx.inspectQueue.async {
            if isSensitiveApp(name) {
                emitJSON(["t": t, "type": "sensitive_app_blocked", "app": name])
                return
            }
            let ax = AXUIElementCreateApplication(app.processIdentifier)
            var payload: [String: Any] = [
                "t": t,
                "type": "app_switch",
                "app": name
            ]
            if let bid = app.bundleIdentifier { payload["bundleId"] = bid }
            if let wt = windowTitleOf(nil, appEl: ax) { payload["windowTitle"] = wt }
            emitJSON(payload)
        }
    }

    // Listen to stdin commands: pause | resume | stop
    DispatchQueue.global(qos: .utility).async {
        while let line = readLine(strippingNewline: true) {
            let cmd = line.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if cmd == "pause" {
                ctx.paused = true
                emitJSON(["t": nowRelMs(), "type": "pause"])
            } else if cmd == "resume" {
                ctx.paused = false
                emitJSON(["t": nowRelMs(), "type": "resume"])
            } else if cmd == "stop" {
                break
            }
        }
        DispatchQueue.main.async {
            CFRunLoopStop(CFRunLoopGetMain())
        }
    }

    emitJSON(["type": "ready", "t": 0])
    RunLoop.main.run()
    exit(0)
}

// MARK: - Subcommands: find & action

func resolveTargetApp(_ appQuery: String?) -> (pid: pid_t, name: String, bundleId: String?, ax: AXUIElement)? {
    if let q = appQuery?.trimmingCharacters(in: .whitespacesAndNewlines), !q.isEmpty {
        let lower = q.lowercased()
        let matches = NSWorkspace.shared.runningApplications.filter { app in
            guard let name = app.localizedName?.lowercased() else { return false }
            return name == lower || name.contains(lower) || (app.bundleIdentifier?.lowercased() == lower)
        }
        if let hit = matches.first {
            return (hit.processIdentifier, hit.localizedName ?? q, hit.bundleIdentifier, AXUIElementCreateApplication(hit.processIdentifier))
        }
        return nil
    }
    let info = frontmostAppInfo()
    guard let ax = info.ax, info.pid > 0 else { return nil }
    return (info.pid, info.name, info.bundleId, ax)
}

struct FoundNode {
    let element: AXUIElement
    let score: Int
    let meta: [String: Any]
    let center: [String: Int]?
    let enabled: Bool
    let focused: Bool
}

let interactiveRoles: Set<String> = [
    "AXButton", "AXMenuItem", "AXMenuBarItem", "AXTextField", "AXTextArea",
    "AXSearchField", "AXComboBox", "AXPopUpButton", "AXCheckBox", "AXRadioButton",
    "AXLink", "AXTab", "AXTabButton", "AXDisclosureTriangle", "AXSlider", "AXRow"
]

func walkAndMatch(
    root: AXUIElement,
    roleFilter: String?,
    labelFilter: String?,
    queryFilter: String?,
    idFilter: String?,
    inspectState: Bool,
    maxResults: Int
) -> [FoundNode] {
    var queue: [(AXUIElement, Int)] = [(root, 0)]
    var results: [FoundNode] = []
    var visited = 0
    let deadline = Date().addingTimeInterval(2.2)

    let roleLower = roleFilter?.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
    let labelLower = labelFilter?.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
    let queryLower = queryFilter?.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
    let idLower = idFilter?.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)

    while !queue.isEmpty && visited < 1500 && Date() < deadline {
        let (node, depth) = queue.removeFirst()
        visited += 1

        let meta = extractElementMeta(node)
        let role = (meta["role"] as? String) ?? ""
        let label = (meta["label"] as? String) ?? ""
        let title = (meta["title"] as? String) ?? ""
        let desc = (meta["description"] as? String) ?? ""
        let ident = (meta["identifier"] as? String) ?? ""
        let frame = meta["frame"] as? [String: Int]
        let center: [String: Int]? = frame.map { f in
            ["x": f["x"]! + f["w"]! / 2, "y": f["y"]! + f["h"]! / 2]
        }
        let enabled = axBool(node, kAXEnabledAttribute as String) ?? true
        let focused = axBool(node, kAXFocusedAttribute as String) ?? false

        if inspectState {
            if interactiveRoles.contains(role) && !label.isEmpty && label != role {
                results.append(FoundNode(element: node, score: 1, meta: meta, center: center, enabled: enabled, focused: focused))
                if results.count >= maxResults { break }
            }
        } else {
            var score = 0
            if let rl = roleLower, !rl.isEmpty {
                if role.lowercased() == rl || role.lowercased() == "ax" + rl {
                    score += 40
                } else {
                    score -= 100
                }
            }
            if let idl = idLower, !idl.isEmpty {
                if ident.lowercased() == idl { score += 90 }
                else if ident.lowercased().contains(idl) { score += 50 }
                else { score -= 50 }
            }
            if let ll = labelLower, !ll.isEmpty {
                let candidates = [label, title, desc].map { $0.lowercased() }
                if candidates.contains(ll) { score += 100 }
                else if candidates.contains(where: { $0.hasPrefix(ll) }) { score += 70 }
                else if candidates.contains(where: { $0.contains(ll) }) { score += 50 }
                else { score -= 60 }
            }
            if let ql = queryLower, !ql.isEmpty {
                let hay = "\(label) \(title) \(desc) \(ident) \(role)".lowercased()
                if label.lowercased() == ql { score += 100 }
                else if hay.contains(ql) { score += 55 }
                else {
                    let parts = ql.split(separator: " ").map(String.init)
                    let hits = parts.filter { hay.contains($0) }.count
                    if hits > 0 { score += hits * 20 } else { score -= 40 }
                }
            }
            if (roleLower == nil && labelLower == nil && queryLower == nil && idLower == nil) && interactiveRoles.contains(role) {
                score = 10
            }
            if score > 0 {
                if interactiveRoles.contains(role) { score += 10 }
                if enabled { score += 5 }
                results.append(FoundNode(element: node, score: score, meta: meta, center: center, enabled: enabled, focused: focused))
            }
        }

        if depth < 12 {
            let children = axChildren(node)
            for child in children {
                queue.append((child, depth + 1))
            }
        }
    }

    if !inspectState {
        results.sort { $0.score > $1.score }
    }
    return Array(results.prefix(maxResults))
}

func serializeFound(_ f: FoundNode, index: Int) -> [String: Any] {
    var out = f.meta
    out["index"] = index
    out["enabled"] = f.enabled
    out["focused"] = f.focused
    if let center = f.center { out["center"] = center }
    return out
}

func runFind(jsonArg: String) -> Never {
    guard AXIsProcessTrusted() else {
        emitResultAndExit(["ok": false, "error": "Accessibility permission is required. Enable Nimbus in System Settings -> Privacy & Security -> Accessibility."], code: 1)
    }
    guard let data = jsonArg.data(using: .utf8),
          let args = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
        emitResultAndExit(["ok": false, "error": "Invalid JSON input."], code: 1)
    }
    let appQuery = args["app"] as? String
    guard let app = resolveTargetApp(appQuery) else {
        emitResultAndExit(["ok": false, "error": appQuery != nil ? "App '\(appQuery!)' is not running." : "Could not determine frontmost application."], code: 1)
    }
    if isSensitiveApp(app.name) {
        emitResultAndExit(["ok": false, "error": "\(app.name) holds passwords, so Nimbus never inspects it."], code: 1)
    }

    let inspectState = (args["inspectState"] as? Bool) ?? false
    let maxResults = min(50, max(1, (args["maxResults"] as? Int) ?? (inspectState ? 25 : 10)))
    let win = axElement(app.ax, kAXFocusedWindowAttribute as String) ?? axElement(app.ax, kAXMainWindowAttribute as String) ?? app.ax
    let winTitle = windowTitleOf(nil, appEl: app.ax)
    let url = shallowUrlFrom(nil, appEl: app.ax)
    let focused = axElement(app.ax, kAXFocusedUIElementAttribute as String).map { extractElementMeta($0) }

    let found = walkAndMatch(
        root: win,
        roleFilter: args["role"] as? String,
        labelFilter: args["label"] as? String,
        queryFilter: args["query"] as? String,
        idFilter: args["identifier"] as? String,
        inspectState: inspectState,
        maxResults: maxResults
    )

    var result: [String: Any] = [
        "ok": true,
        "app": app.name,
        "elements": found.enumerated().map { serializeFound($0.element, index: $0.offset) }
    ]
    if let bid = app.bundleId { result["bundleId"] = bid }
    if let wt = winTitle { result["windowTitle"] = wt }
    if let u = url { result["url"] = u }
    if let f = focused { result["focusedElement"] = f }
    emitResultAndExit(result)
}

func runAction(jsonArg: String) -> Never {
    guard AXIsProcessTrusted() else {
        emitResultAndExit(["ok": false, "error": "Accessibility permission is required. Enable Nimbus in System Settings -> Privacy & Security -> Accessibility."], code: 1)
    }
    guard let data = jsonArg.data(using: .utf8),
          let args = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
        emitResultAndExit(["ok": false, "error": "Invalid JSON input."], code: 1)
    }
    let action = ((args["action"] as? String) ?? "press").lowercased()
    let appQuery = args["app"] as? String
    guard let app = resolveTargetApp(appQuery) else {
        emitResultAndExit(["ok": false, "error": appQuery != nil ? "App '\(appQuery!)' is not running." : "Could not determine frontmost application."], code: 1)
    }
    if isSensitiveApp(app.name) {
        emitResultAndExit(["ok": false, "error": "\(app.name) holds passwords, so Nimbus never interacts with it."], code: 1)
    }

    if let running = NSRunningApplication(processIdentifier: app.pid), !running.isActive {
        running.activate(options: [])
        usleep(120_000)
    }

    let win = axElement(app.ax, kAXFocusedWindowAttribute as String) ?? axElement(app.ax, kAXMainWindowAttribute as String) ?? app.ax
    let winTitle = windowTitleOf(nil, appEl: app.ax)
    let found = walkAndMatch(
        root: win,
        roleFilter: args["role"] as? String,
        labelFilter: args["label"] as? String,
        queryFilter: args["query"] as? String,
        idFilter: args["identifier"] as? String,
        inspectState: false,
        maxResults: 15
    )

    let idx = max(0, (args["index"] as? Int) ?? 0)
    guard idx < found.count else {
        emitResultAndExit([
            "ok": false,
            "error": "No matching Accessibility element found in \(app.name).",
            "app": app.name,
            "windowTitle": winTitle ?? ""
        ], code: 1)
    }

    let target = found[idx]
    if isElementSecure(target.element) {
        emitResultAndExit(["ok": false, "error": "Refused: target is a password or secure field."], code: 1)
    }

    var out: [String: Any] = [
        "ok": true,
        "app": app.name,
        "element": serializeFound(target, index: idx)
    ]
    if let wt = winTitle { out["windowTitle"] = wt }

    switch action {
    case "focus":
        let err = AXUIElementSetAttributeValue(target.element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        if err == .success {
            out["method"] = "ax_focus"
            emitResultAndExit(out)
        }
        if let center = target.center {
            out["method"] = "needs_click_fallback"
            out["fallbackCenter"] = center
            emitResultAndExit(out)
        }
        emitResultAndExit(["ok": false, "error": "Could not focus element (AXError \(err.rawValue))."], code: 1)

    case "set_value":
        guard let value = args["value"] as? String else {
            emitResultAndExit(["ok": false, "error": "set_value requires a string value."], code: 1)
        }
        _ = AXUIElementSetAttributeValue(target.element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        let err = AXUIElementSetAttributeValue(target.element, kAXValueAttribute as CFString, value as CFString)
        if err == .success {
            out["method"] = "ax_set_value"
            emitResultAndExit(out)
        }
        emitResultAndExit(["ok": false, "error": "Could not set value via Accessibility (AXError \(err.rawValue))."], code: 1)

    case "select":
        let err = AXUIElementSetAttributeValue(target.element, kAXSelectedAttribute as CFString, kCFBooleanTrue)
        if err == .success {
            out["method"] = "ax_select"
            emitResultAndExit(out)
        }
        let pressErr = AXUIElementPerformAction(target.element, kAXPressAction as CFString)
        if pressErr == .success {
            out["method"] = "ax_press"
            emitResultAndExit(out)
        }
        if let center = target.center {
            out["method"] = "needs_click_fallback"
            out["fallbackCenter"] = center
            emitResultAndExit(out)
        }
        emitResultAndExit(["ok": false, "error": "Could not select element (AXError \(err.rawValue))."], code: 1)

    default: // press
        let err = AXUIElementPerformAction(target.element, kAXPressAction as CFString)
        if err == .success {
            out["method"] = "ax_press"
            emitResultAndExit(out)
        }
        if let center = target.center {
            out["method"] = "needs_click_fallback"
            out["fallbackCenter"] = center
            emitResultAndExit(out)
        }
        emitResultAndExit(["ok": false, "error": "AXPress failed (AXError \(err.rawValue)) and element has no screen bounds."], code: 1)
    }
}

// MARK: - CLI Entrypoint

let args = Array(CommandLine.arguments.dropFirst())
guard let sub = args.first else {
    emitResultAndExit(["ok": false, "error": "Usage: mac-teach-helper <permissions|watch|find|action>"], code: 1)
}

func argValue(_ flag: String) -> String? {
    guard let idx = args.firstIndex(of: flag), idx + 1 < args.count else { return nil }
    return args[idx + 1]
}

switch sub {
case "permissions":
    runPermissions(requestInput: args.contains("--request-input"))
case "watch":
    let pid = Int32(argValue("--ignore-pid") ?? "0") ?? 0
    let title = argValue("--ignore-window-title") ?? ""
    runWatch(ignorePid: pid, ignoreWindowTitle: title)
case "find":
    runFind(jsonArg: argValue("--json") ?? "{}")
case "action":
    runAction(jsonArg: argValue("--json") ?? "{}")
default:
    emitResultAndExit(["ok": false, "error": "Unknown subcommand: \(sub)"], code: 1)
}
