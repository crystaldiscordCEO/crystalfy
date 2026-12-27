import XCTest

final class TapTests: XCTestCase {
  let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
  let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let web = XCUIApplication(bundleIdentifier: "com.apple.webapp")
  let site = "http://localhost:8099"

  @discardableResult
  func send(_ path: String, _ text: String? = nil) -> (Int, String) {
    var ask = URLRequest(url: URL(string: "\(site)/\(path)")!)
    if let text {
      ask.httpMethod = "POST"
      ask.httpBody = Data(text.utf8)
    }
    var code = 0
    var words = ""
    let done = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: ask) { data, answer, _ in
      code = (answer as? HTTPURLResponse)?.statusCode ?? 0
      words = String(decoding: data ?? Data(), as: UTF8.self)
      done.signal()
    }.resume()
    _ = done.wait(timeout: .now() + 4)
    return (code, words)
  }

  func note(_ text: String) { send("log", "test \(text)") }

  func order(_ text: String) { send("order", "\(text) /* \(Date().timeIntervalSince1970) */") }

  func open() -> Bool {
    note("mark")
    send("order", " ")
    web.terminate()
    XCUIDevice.shared.press(.home)
    sleep(2)
    let icon = home.icons["Clip"]
    for _ in 0..<5 where !(icon.exists && icon.isHittable) {
      home.swipeLeft()
      sleep(1)
    }
    guard icon.exists, icon.isHittable else { note("no icon"); return false }
    send("log", "waiting")
    icon.tap()
    for _ in 0..<40 {
      sleep(1)
      if send("fresh").0 == 200 { return true }
    }
    note("the page is not ready")
    return false
  }

  func press(_ name: String) {
    order("spots()")
    sleep(2)
    let at = send("last?\(name)").1.split(separator: " ").compactMap { Double($0) }
    guard at.count == 2 else { note("no place for \(name)"); return }
    note("one tap on \(name) at \(at)")
    home.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: at[0], dy: at[1])).tap()
  }

  func until(_ words: String, _ limit: Int) {
    for _ in 0..<limit {
      if send("last?state").1.contains(words) { break }
      sleep(1)
    }
    sleep(2)
  }

  func warm() {
    home.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 200, dy: 705)).tap()
    sleep(15)
  }

  let member = "Crystal.account = { id: '11111111-1111-4111-8111-111111111111', client: { rpc: async () => ({ data: null, error: null }) } }; Crystal.plus.need = () => true; Object.defineProperty(Crystal.people, 'me', { get: () => ({ nickname: 'luna' }) }); Crystal.ui.navigate('page', 'uploads').then(() => 'uploads')"
  let files = "(async () => { const out = []; for (const kind of ['mp3', 'm4a']) { const blob = await (await fetch('/files/song.' + kind)).blob(); const put = new DataTransfer(); put.items.add(new File([blob], 'song.' + kind)); const input = document.querySelector('body > input[accept^=\".mp3\"]'); input.files = put.files; input.dispatchEvent(new Event('change')); const from = Date.now(); while (Date.now() - from < 17000 && !document.querySelector('.up-form')) await new Promise(r => setTimeout(r, 200)); out.push(kind + ' ' + (document.querySelector('.up-form .field')?.value ?? 'NO FORM ' + [...document.querySelectorAll('.toast')].map(t => t.innerText).join()) + ' after ' + (Date.now() - from)); document.querySelector('.up-form [data-x]')?.click(); await new Promise(r => setTimeout(r, 700)); } return 'FILES ' + out.join(' | '); })()"
  let chosen = "(async () => { const [file] = document.querySelector('body > input[accept^=\".mp3\"]').files; return 'CHOSEN ' + JSON.stringify({ name: file?.name, type: file?.type, size: file && (await file.arrayBuffer()).byteLength, form: document.querySelector('.up-form .field')?.value }); })()"

  func tell(_ name: String) {
    let lines = web.debugDescription.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }
    let kinds = ["Cell", "Button", "StaticText", "NavigationBar", "Alert", "MenuItem"]
    lines.filter { line in kinds.contains { line.hasPrefix($0) } && line.contains("label") }.prefix(60).forEach { note("\(name) \($0.prefix(150))") }
  }

  func choose(_ names: [String]) -> Bool {
    for name in names {
      for kind in [web.buttons, web.cells, web.staticTexts] {
        let one = kind.matching(NSPredicate(format: "label BEGINSWITH[c] %@", name)).firstMatch
        if one.exists, one.isHittable {
          note("pressed \(one.label) enabled \(one.isEnabled)")
          one.tap()
          sleep(3)
          return true
        }
      }
    }
    return false
  }

  func testTaps() {
    continueAfterFailure = true
    note("CASE a track of a listener")
    if open() {
      order("Crystal.ui.navigate('page', 'uploads').then(() => 'uploads')")
      sleep(4)
      press("row-Own")
      until("Own | PLAYS 3", 25)
      note("VERDICT own mp3, first tap")
      until("Next | PLAYS 3", 40)
      note("VERDICT next m4a by itself")
    }
    note("CASE files from the phone")
    if open() {
      order(member)
      sleep(4)
      order(files)
      sleep(12)
      press("newspot")
      sleep(6)
      tell("picker")
      if !choose(["song"]) {
        _ = choose(["Обзор", "Browse"])
        if !choose(["song"]) {
          _ = choose(["На iPhone", "On My iPhone"])
          if !choose(["song"]) { tell("lost") }
        }
      }
      sleep(2)
      _ = choose(["Открыть", "Open"])
      sleep(3)
      order(chosen)
      sleep(4)
    }
    note("done")
  }
}
