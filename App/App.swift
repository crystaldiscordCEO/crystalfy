import SwiftUI
import WebKit

struct Page: UIViewRepresentable {
  func makeUIView(context: Context) -> WKWebView {
    let view = WKWebView()
    let name = ProcessInfo.processInfo.environment["VARIANT"] ?? "app"
    let asked = Locale.preferredLanguages.joined(separator: "_")
    view.load(URLRequest(url: URL(string: "http://localhost:8099/index.html?\(name)-asked-\(asked)")!))
    return view
  }

  func updateUIView(_ view: WKWebView, context: Context) {}
}

@main
struct ProbeApp: App {
  var body: some Scene {
    WindowGroup { Page() }
  }
}
