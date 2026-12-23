import SwiftUI
import WebKit

struct WebViewContainer: UIViewRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator {
        Coordinator(allowedHost: url.host?.lowercased() ?? "kayden-base.vercel.app")
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.customUserAgent = "KaydenBaseIOS/0.1.0 Safari/605.1.15"

        let refresh = UIRefreshControl()
        refresh.addTarget(
            context.coordinator,
            action: #selector(Coordinator.handleRefresh(_:)),
            for: .valueChanged
        )
        webView.scrollView.refreshControl = refresh
        context.coordinator.webView = webView

        webView.load(URLRequest(url: url))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate {
        let allowedHost: String
        weak var webView: WKWebView?

        init(allowedHost: String) {
            self.allowedHost = allowedHost
        }

        @objc func handleRefresh(_ sender: UIRefreshControl) {
            webView?.reload()
            sender.endRefreshing()
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let targetURL = navigationAction.request.url else {
                decisionHandler(.cancel)
                return
            }

            let scheme = targetURL.scheme?.lowercased() ?? ""
            guard scheme == "https" || scheme == "http" else {
                UIApplication.shared.open(targetURL)
                decisionHandler(.cancel)
                return
            }

            let host = targetURL.host?.lowercased() ?? ""
            let isInApp =
                host == allowedHost ||
                host == "accounts.google.com" ||
                host == "oauth2.googleapis.com" ||
                host == "consent.google.com" ||
                host.hasSuffix(".supabase.co") ||
                host.hasSuffix(".supabase.in") ||
                host.hasSuffix(".googleusercontent.com")

            if isInApp {
                decisionHandler(.allow)
            } else {
                UIApplication.shared.open(targetURL)
                decisionHandler(.cancel)
            }
        }
    }
}
