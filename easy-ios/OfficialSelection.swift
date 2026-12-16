import UIKit
import WebKit

final class OfficialSelectionController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private static let selection = URL(string: "https://huoying.qq.com/server/website/")!
    private let web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    private let errorLabel = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "腾讯登录与选区"
        view.backgroundColor = .systemBackground
        navigationItem.leftBarButtonItem = UIBarButtonItem(
            title: "返回续火", style: .plain, target: self, action: #selector(closePage)
        )
        navigationItem.rightBarButtonItem = UIBarButtonItem(
            title: "重载", style: .plain, target: self, action: #selector(reloadPage)
        )
        errorLabel.textColor = .secondaryLabel
        errorLabel.numberOfLines = 0
        errorLabel.textAlignment = .center
        errorLabel.isHidden = true
        let content = UIStackView(arrangedSubviews: [errorLabel, web])
        content.axis = .vertical
        content.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(content)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            content.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            content.topAnchor.constraint(equalTo: safe.topAnchor),
            content.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
        ])
        web.navigationDelegate = self
        web.uiDelegate = self
        reloadPage()
    }

    @objc private func closePage() { dismiss(animated: true) }

    @objc private func reloadPage() {
        errorLabel.isHidden = true
        web.load(URLRequest(url: Self.selection))
    }

    private func isTencentPage(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", url.user == nil,
              url.password == nil, url.port == nil, let host = url.host?.lowercased() else { return false }
        return host == "qq.com" || host.hasSuffix(".qq.com")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(isTencentPage(action.request.url) ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.targetFrame == nil && isTencentPage(action.request.url) {
            webView.load(action.request)
        }
        return nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        errorLabel.text = "暂时无法打开腾讯选区。请检查网络后重载。"
        errorLabel.isHidden = false
    }
}
