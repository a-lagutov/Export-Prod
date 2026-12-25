import AppKit
import ApplicationServices
import Foundation

private let figmaBundleID = "com.figma.Desktop"
private let pluginName = "Export Prod UI Tests"
private let launchTimeout: TimeInterval = 30
private let menuTimeout: TimeInterval = 8

/// Failure reported by the Figma test launcher.
private struct LaunchError: Error, CustomStringConvertible {
    let description: String
}

/// Expected Figma document and launcher options.
private struct DesignTarget {
    let deepLink: URL
    let fileKey: String

    /// Accepts only Figma Design links and converts their path into Figma's registered URL scheme.
    init(_ argument: String) throws {
        guard let components = URLComponents(string: argument),
              components.scheme?.lowercased() == "https",
              ["figma.com", "www.figma.com"].contains(components.host?.lowercased() ?? ""),
              components.user == nil, components.password == nil,
              components.port == nil || components.port == 443
        else {
            throw LaunchError(description: "Expected an HTTPS Figma Design URL on figma.com.")
        }

        let segments = components.percentEncodedPath.split(separator: "/", omittingEmptySubsequences: false)
        guard (3...5).contains(segments.count), segments[0].isEmpty, segments[1] == "design",
              segments[2].range(of: "^[A-Za-z0-9]+$", options: .regularExpression) != nil,
              segments.count < 5 || segments[4].isEmpty,
              segments.count < 4 || ![".", ".."].contains(segments[3].removingPercentEncoding ?? ""),
              let link = URL(string: "figma://" + components.percentEncodedPath.dropFirst()
                             + (components.percentEncodedQuery.map { "?" + $0 } ?? "")
                             + (components.percentEncodedFragment.map { "#" + $0 } ?? ""))
        else {
            throw LaunchError(description: "Expected a link of the form https://www.figma.com/design/FILE_KEY/FILE_NAME.")
        }

        deepLink = link
        fileKey = String(segments[2])
    }
}

/// Reads one accessibility attribute without applying an action or moving focus.
private func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

/// Converts an AX attribute to an element only after checking the Core Foundation type.
private func asElement(_ value: CFTypeRef?) -> AXUIElement? {
    guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

/// Returns the children published by an accessibility element.
private func children(_ element: AXUIElement) -> [AXUIElement] {
    attribute(element, kAXChildrenAttribute) as? [AXUIElement] ?? []
}

/// Finds exact titles among immediate native menu items, unwrapping AXMenu containers.
private func menuItems(_ title: String, under parent: AXUIElement, before deadline: TimeInterval) -> [AXUIElement] {
    var matches: [AXUIElement] = []
    for child in children(parent) {
        guard ProcessInfo.processInfo.systemUptime < deadline else { return [] }
        if attribute(child, kAXRoleAttribute) as? String == kAXMenuRole {
            for entry in children(child) {
                guard ProcessInfo.processInfo.systemUptime < deadline else { return [] }
                if attribute(entry, kAXTitleAttribute) as? String == title { matches.append(entry) }
            }
        } else if attribute(child, kAXTitleAttribute) as? String == title {
            matches.append(child)
        }
    }
    return matches
}

/// Extracts a Design document key from a browser URL or Figma's native scheme.
private func designDocumentKey(_ url: String) -> String? {
    guard let components = URLComponents(string: url), components.user == nil, components.password == nil else { return nil }
    let parts = components.percentEncodedPath.split(separator: "/")
    let fileKey: Substring
    switch (components.scheme?.lowercased(), components.host?.lowercased()) {
    case ("https", "figma.com"), ("https", "www.figma.com"):
        guard components.port == nil || components.port == 443,
              parts.count >= 2, parts[0] == "design" || parts[0] == "file"
        else { return nil }
        fileKey = parts[1]
    case ("figma", "design"), ("figma", "file"):
        guard components.port == nil, let first = parts.first else { return nil }
        fileKey = first
    default:
        return nil
    }
    guard fileKey.range(of: "^[A-Za-z0-9]+$", options: .regularExpression) != nil else { return nil }
    return String(fileKey)
}

/// Reads keys only from document attributes, never from link elements or titles.
private func documentKeys(_ element: AXUIElement) -> Set<String> {
    Set([kAXDocumentAttribute, kAXURLAttribute].compactMap { name in
        let value = attribute(element, name)
        guard let url = (value as? URL)?.absoluteString ?? (value as? String) else { return nil }
        return designDocumentKey(url)
    })
}

/// Reads an editor web area's document URL along the current focus ancestry when available.
private func focusedDocumentKeys(_ app: AXUIElement, window: AXUIElement, before deadline: TimeInterval) -> Set<String> {
    var current = asElement(attribute(app, kAXFocusedUIElementAttribute))
    var keys: Set<String> = []
    for _ in 0..<12 {
        guard ProcessInfo.processInfo.systemUptime < deadline, let node = current else { break }
        if CFEqual(node, window) { return keys }
        if attribute(node, kAXRoleAttribute) as? String == "AXWebArea" {
            keys.formUnion(documentKeys(node))
        }
        current = asElement(attribute(node, kAXParentAttribute))
    }
    return []
}

/// Looks for a unique editor document in visible window containers without traversing the canvas DOM.
private func visibleDocumentKeys(_ window: AXUIElement, before deadline: TimeInterval) -> Set<String> {
    let wrapperRoles = [kAXWindowRole, kAXGroupRole, kAXScrollAreaRole, kAXSplitGroupRole, kAXLayoutAreaRole, kAXTabGroupRole]
    var nodes = [window]
    var index = 0
    var keys: Set<String> = []
    while index < nodes.count {
        guard nodes.count <= 48, ProcessInfo.processInfo.systemUptime < deadline else { return [] }
        let node = nodes[index]
        index += 1
        if attribute(node, kAXHiddenAttribute) as? Bool == true { continue }
        let role = attribute(node, kAXRoleAttribute) as? String ?? ""
        if role == "AXWebArea" {
            keys.formUnion(documentKeys(node))
        } else if wrapperRoles.contains(role) {
            if let visibleChildren = attribute(node, kAXVisibleChildrenAttribute) as? [AXUIElement] {
                nodes.append(contentsOf: visibleChildren)
            } else {
                // AXChildren alone can include background tabs. Require explicit visibility.
                for child in children(node) {
                    guard nodes.count <= 48, ProcessInfo.processInfo.systemUptime < deadline else { return [] }
                    if attribute(child, kAXHiddenAttribute) as? Bool == false { nodes.append(child) }
                }
            }
        }
    }
    return keys
}

/// Checks the active document by file key. Window titles alone cannot distinguish same-named files.
private func isTargetFocused(_ app: NSRunningApplication, _ element: AXUIElement, _ target: DesignTarget, before deadline: TimeInterval) -> Bool {
    guard app.isActive, let window = asElement(attribute(element, kAXFocusedWindowAttribute)) else { return false }
    let windowKeys = documentKeys(window)
    if !windowKeys.isEmpty { return windowKeys == [target.fileKey] }
    let focusedKeys = focusedDocumentKeys(element, window: window, before: deadline)
    if !focusedKeys.isEmpty { return focusedKeys == [target.fileKey] }
    return visibleDocumentKeys(window, before: deadline) == [target.fileKey]
}

/// Polls a transient AppKit state against a monotonic deadline.
private func waitFor<Value>(_ seconds: TimeInterval, work: (TimeInterval) throws -> Value?) rethrows -> Value? {
    let deadline = ProcessInfo.processInfo.systemUptime + seconds
    repeat {
        if let value = try work(deadline) { return value }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.15))
    } while ProcessInfo.processInfo.systemUptime < deadline
    return nil
}

/// Opens the Figma link in Desktop and invokes only the exact installed development plugin.
@MainActor private func launch(_ target: DesignTarget) throws {
    let workspace = NSWorkspace.shared
    guard let applicationURL = workspace.urlForApplication(withBundleIdentifier: figmaBundleID) else {
        throw LaunchError(description: "Figma Desktop is not installed. Install it and sign in before running the tests.")
    }

    // Use a process-wide AX timeout because menu items are represented by separate AX elements.
    AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.75)
    let config = NSWorkspace.OpenConfiguration()
    config.activates = true
    workspace.open([target.deepLink], withApplicationAt: applicationURL, configuration: config, completionHandler: nil)

    guard let app = waitFor(launchTimeout, work: { deadline in
        NSRunningApplication.runningApplications(withBundleIdentifier: figmaBundleID).first { running in
            isTargetFocused(running, AXUIElementCreateApplication(running.processIdentifier), target, before: deadline)
        }
    }) else {
        throw LaunchError(description: "Could not verify the requested file key in the active Figma Design window. Ensure Figma Desktop is signed in and the link opens an editable Design file. The launcher needs the document URL from macOS Accessibility.")
    }

    let element = AXUIElementCreateApplication(app.processIdentifier)
    guard let item = try waitFor(menuTimeout, work: { deadline -> AXUIElement? in
        guard isTargetFocused(app, element, target, before: deadline),
              let bar = asElement(attribute(element, kAXMenuBarAttribute)),
              let plugins = menuItems("Plugins", under: bar, before: deadline).first,
              let development = menuItems("Development", under: plugins, before: deadline).first
        else { return nil }
        let entries = menuItems(pluginName, under: development, before: deadline)
        guard entries.count <= 1 else {
            throw LaunchError(description: "More than one development plugin is named \(pluginName). Keep one registration for the test build.")
        }
        guard let item = entries.first, attribute(item, kAXEnabledAttribute) as? Bool == true else { return nil }
        return item
    }) else {
        throw LaunchError(description: "Could not find an enabled Plugins > Development > \(pluginName) in the target Design window. Import the test build's manifest in Figma Desktop and check the menu labels and file edit access.")
    }
    guard isTargetFocused(app, element, target, before: ProcessInfo.processInfo.systemUptime + menuTimeout) else {
        throw LaunchError(description: "The requested Figma Design window lost focus before launch. Run the command again with that window active.")
    }

    let status = AXUIElementPerformAction(item, kAXPressAction as CFString)
    guard status == .success else {
        throw LaunchError(description: "Figma did not confirm the \(pluginName) launch (Accessibility status \(status.rawValue)). Check whether its test window appeared before retrying.")
    }
    print("Requested \(pluginName) in Figma Desktop.")
}

/// Validates configuration and checks Accessibility trust before opening any file.
@MainActor private func run(_ arguments: [String]) throws {
    guard arguments.count == 1 else {
        throw LaunchError(description: "Usage: launch.swift --check | https://www.figma.com/design/FILE_KEY/FILE_NAME")
    }
    let checkOnly = arguments[0] == "--check"
    let target = checkOnly ? nil : try DesignTarget(arguments[0])
    guard AXIsProcessTrusted() else {
        throw LaunchError(description: "Accessibility permission is required. Enable it for the app running this command in System Settings > Privacy & Security > Accessibility, then rerun --check.")
    }
    if let target {
        try launch(target)
    } else {
        print("Accessibility permission granted.")
    }
}

do {
    try MainActor.assumeIsolated {
        try run(Array(CommandLine.arguments.dropFirst()))
    }
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(EXIT_FAILURE)
}
