// Keep this launch isolated from any existing Fork session and recent items.
import AppKit
import Foundation

let dir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let app = URL(fileURLWithPath: "/Applications/Fork.app")
let id = Bundle(url: app)!.bundleIdentifier!
guard NSRunningApplication.runningApplications(withBundleIdentifier: id).isEmpty else {
    fputs("Fork is already running. Skipping this measurement.\n", stderr)
    exit(2)
}
let home = dir.appendingPathComponent("fork-home").path
let config = NSWorkspace.OpenConfiguration()
config.activates = false
config.hides = true
config.createsNewApplicationInstance = true
config.addsToRecentItems = false
config.environment = [
    "HOME":home, "CFFIXED_USER_HOME":home,
    "GIT_CONFIG_GLOBAL":"/dev/null", "GIT_CONFIG_NOSYSTEM":"1",
    "GIT_TERMINAL_PROMPT":"0", "GIT_TRACE2_EVENT":dir.appendingPathComponent("sample.trace").path
]
let sample = dir.appendingPathComponent("Orbit")
NSWorkspace.shared.open([sample], withApplicationAt: app, configuration: config) { instance, _ in
    guard let launched = instance, launched.bundleIdentifier == id else { exit(1) }
    DispatchQueue.main.async {
        let start = Date()
        let pid = launched.processIdentifier
        try! String(pid).write(to: dir.appendingPathComponent("fork.pid"), atomically: true, encoding: .utf8)
        var requestedExit: Date?
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { _ in
            if launched.isTerminated || kill(pid, 0) < 0 { exit(requestedExit == nil ? 1 : 0) }
            if let closing = requestedExit {
                if Date().timeIntervalSince(closing) > 10 { exit(1) }
                return
            }
            if launched.isActive { launched.hide() }
            if FileManager.default.fileExists(atPath: dir.appendingPathComponent("finished").path)
                || Date().timeIntervalSince(start) > 60 {
                requestedExit = Date()
                launched.terminate()
            }
        }
    }
}
RunLoop.main.run()
