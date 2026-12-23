import UIKit
import WebKit

final class PlayerView: WKWebView {
    override var inputAccessoryView: UIView? { nil }
}

final class PlayerController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    private let server = LocalServer()
    private let renewal = Renewal()
    private var web: WKWebView!
    private let silence = Silence()
    private let cover = UIImageView(image: UIImage(named: "Crystal"))
    private let finger = UIImpactFeedbackGenerator(style: .light)
    private var light = false
    private lazy var now = NowPlaying { [weak self] name, value in self?.emit(name, value) }

    override var preferredStatusBarStyle: UIStatusBarStyle { light ? .darkContent : .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Night")
        let setup = WKWebViewConfiguration()
        setup.allowsInlineMediaPlayback = true
        setup.mediaTypesRequiringUserActionForPlayback = []
        setup.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "crystal")
        web = PlayerView(frame: view.bounds, configuration: setup)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.bounces = false
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        web.uiDelegate = self
        #if DEBUG
        web.isInspectable = true
        #endif
        view.addSubview(web)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.contentMode = .center
        cover.backgroundColor = UIColor(named: "Night")
        coverUp()
        server.use(renewal.begin())
        server.start { [weak self] in self?.load() }
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.server.start()
        }
    }

    private func load() {
        guard web.url == nil else { return }
        web.load(URLRequest(url: URL(string: LocalServer.origin + "/index.html")!))
        watch()
    }

    private func watch() {
        guard !renewal.proven else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [weak self] in
            guard let self, !self.renewal.proven else { return }
            self.server.use(self.renewal.fallBack())
            self.web.reload()
        }
    }

    private func renew() {
        coverUp()
        silence.hold(false)
        server.use(renewal.begin())
        web.reload()
        watch()
    }

    private func coverUp() {
        cover.frame = view.bounds
        cover.alpha = 1
        view.addSubview(cover)
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in self?.uncover() }
    }

    private func uncover() {
        guard cover.superview != nil, cover.alpha == 1 else { return }
        UIView.animate(withDuration: 0.25) { self.cover.alpha = 0 } completion: { done in if done { self.cover.removeFromSuperview() } }
    }

    private func emit(_ name: String, _ value: Double? = nil) {
        let number = value.map { String($0) } ?? "undefined"
        web.evaluateJavaScript("window.CrystalShell?.emit('\(name)', \(number))")
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        let from = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, from.host == "localhost", from.port == Int(LocalServer.port),
              let body = message.body as? [String: Any], let command = body["cmd"] as? String else { return (nil, "refused") }
        let args = body["args"] as? [String: Any] ?? [:]
        do {
            return (try await run(command, args) ?? NSNull(), nil)
        } catch {
            return (nil, error.localizedDescription)
        }
    }

    private func run(_ command: String, _ args: [String: Any]) async throws -> Any? {
        switch command {
        case "fetch":
            return try await Net.fetch(args)
        case "save":
            return try save(args["name"] as? String ?? "", Data(base64Encoded: args["data"] as? String ?? ""))
        case "device":
            return UIDevice.current.name
        case "open":
            if let url = URL(string: args["url"] as? String ?? "") { browse(url) }
        case "playing":
            now.show(args)
            silence.hold(args["playing"] as? Bool ?? false)
        case "bars":
            light = args["light"] as? Bool ?? false
            view.backgroundColor = Self.color(args["color"] as? String ?? "")
            setNeedsStatusBarAppearanceUpdate()
        case "ready":
            renewal.settle()
            uncover()
        case "fresh":
            return try await renewal.check()
        case "renew":
            renew()
        case "tap":
            finger.impactOccurred()
        case "leave":
            break
        #if DEBUG
        case "log":
            print("PAGE", args["text"] as? String ?? "")
        #endif
        default:
            throw Failure("unknown command \(command)")
        }
        return nil
    }

    private static func color(_ text: String) -> UIColor {
        let value = Int(text.dropFirst(), radix: 16) ?? 0x050505
        return UIColor(red: CGFloat(value >> 16 & 255) / 255, green: CGFloat(value >> 8 & 255) / 255, blue: CGFloat(value & 255) / 255, alpha: 1)
    }

    private func save(_ name: String, _ data: Data?) throws -> String {
        guard let data, name.range(of: #"^[A-Za-z0-9_-][A-Za-z0-9._-]{0,75}\.(png|json)$"#, options: .regularExpression) != nil else { throw Failure("имя файла") }
        let folder = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let end = (name as NSString).pathExtension
        let stem = (name as NSString).deletingPathExtension
        var file = folder.appendingPathComponent(name)
        var turn = 2
        while FileManager.default.fileExists(atPath: file.path) {
            file = folder.appendingPathComponent("\(stem)-\(turn).\(end)")
            turn += 1
        }
        try data.write(to: file)
        return file.lastPathComponent
    }

    private func browse(_ url: URL) {
        guard url.scheme == "https" || url.scheme == "http" else { return }
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let frame = action.targetFrame, frame.isMainFrame, let url = action.request.url else { return .allow }
        if url.absoluteString.hasPrefix(LocalServer.origin + "/") { return .allow }
        browse(url)
        return .cancel
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { browse(url) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        server.start { webView.reload() }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        uncover()
        #if DEBUG
        guard let script = ProcessInfo.processInfo.environment["CRYSTALFY_EVAL"] else { return }
        webView.evaluateJavaScript(script) { _, error in if let error { print("PAGE", error) } }
        #endif
    }
}
