import AppKit
import Foundation

/// Asks Figma to quit normally and lets the app handle unsaved state.
@MainActor private func quitFigma() throws {
    let applications = NSRunningApplication.runningApplications(withBundleIdentifier: "com.figma.Desktop")
    for application in applications where !application.isTerminated {
        guard application.terminate() else {
            throw NSError(domain: "Figma declined to quit", code: 1)
        }
    }

    let deadline = Date().addingTimeInterval(12)
    while Date() < deadline, applications.contains(where: { !$0.isTerminated }) {
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
    }
    if applications.contains(where: { !$0.isTerminated }) {
        throw NSError(domain: "Figma did not finish quitting", code: 1)
    }
}

do {
    try MainActor.assumeIsolated { try quitFigma() }
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(EXIT_FAILURE)
}
