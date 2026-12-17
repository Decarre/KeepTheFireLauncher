import OSLog
import UIKit
import WebKit

@main
final class EasyApp: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = LauncherController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

private final class LauncherController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private static let keys = ["easy.accounts", "easy.daily-plans", "easy.startup-target"]
    private let logger = Logger(subsystem: "local.keepthefire.easyios.dev", category: "launcher")
    private let defaults = UserDefaults.standard
    private let entry = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "launcher")!

    override func loadView() {
        let config = WKWebViewConfiguration()
        let values = Self.keys.reduce(into: [String: String]()) { values, key in
            values[key] = defaults.string(forKey: key)
        }
        let json = String(decoding: try! JSONEncoder().encode(values), as: UTF8.self)
        var script = "globalThis.easyIOSInitialStorage = " + json + ";"
        #if targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("--easy-smoke") {
            script += "globalThis.easyIOSSmoke = true;"
        }
        #endif
        config.userContentController.addUserScript(WKUserScript(
            source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true
        ))
        config.userContentController.add(self, name: "easyMobile")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.loadFileURL(entry, allowingReadAccessTo: entry.deletingLastPathComponent())
        view = web
    }

    private func isLocal(_ frame: WKFrameInfo) -> Bool {
        frame.isMainFrame && frame.request.url?.standardizedFileURL == entry.standardizedFileURL
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == true &&
                        action.request.url?.standardizedFileURL == entry.standardizedFileURL ? .allow : .cancel)
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard isLocal(message.frameInfo), let body = message.body as? [String: Any] else { return }
        if body["ready"] as? Bool == true {
            logger.notice("KeepTheFireLauncher home rendered")
            return
        }
        #if targetEnvironment(simulator)
        if body["smoke"] as? Bool == true {
            logger.notice("KeepTheFireLauncher account and daily plan smoke passed")
            return
        }
        if let error = body["smokeError"] as? String {
            logger.error("KeepTheFireLauncher smoke failed: \(error, privacy: .public)")
            return
        }
        #endif
        if body["openSelection"] as? Bool == true {
            if presentedViewController == nil {
                present(UINavigationController(rootViewController: OfficialSelectionController()), animated: true)
            }
            return
        }
        guard let key = body["key"] as? String, Self.keys.contains(key),
              let value = body["value"] as? String else { return }
        defaults.set(value, forKey: key)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard isLocal(frame) else { completionHandler(false); return }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "确认", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        guard isLocal(frame) else { completionHandler(nil); return }
        let alert = UIAlertController(title: prompt, message: nil, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "保存", style: .default) { [weak alert] _ in
            completionHandler(alert?.textFields?.first?.text)
        })
        present(alert, animated: true)
    }
}
