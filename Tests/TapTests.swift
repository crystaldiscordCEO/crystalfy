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
    order("spots('\(name)')")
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

  func answered(_ words: String, _ limit: Int) {
    for _ in 0..<limit where !send("last?answer").1.contains(words) { sleep(1) }
  }

  func trial(_ name: String, _ file: String) {
    press("newspot")
    let cell = web.cells.matching(NSPredicate(format: "label BEGINSWITH[c] %@", "\(file),")).firstMatch
    let browse = web.buttons.matching(NSPredicate(format: "label IN {'Обзор', 'Browse'}")).firstMatch
    _ = browse.waitForExistence(timeout: 30)
    sleep(3)
    if !cell.exists, browse.exists { browse.tap(); sleep(3) }
    guard cell.waitForExistence(timeout: 20) else {
      note("TRIAL \(name) no file window")
      tell("lost")
      web.buttons.matching(NSPredicate(format: "label IN {'Отменить', 'Cancel'}")).firstMatch.tap()
      sleep(3)
      return
    }
    sleep(2)
    let at = cell.frame
    let label = cell.label
    home.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: at.midX, dy: at.midY - 50)).tap()
    sleep(5)
    let left = cell.exists
    note("TRIAL \(name) \(label) \(left ? "REFUSED" : "TAKEN")")
    if left {
      web.buttons.matching(NSPredicate(format: "label IN {'Отменить', 'Cancel'}")).firstMatch.tap()
      sleep(3)
    }
    order("[document.querySelector('.up-form .field')?.value, document.querySelector('.up-form [data-x]')?.click()][0] ?? 'no form'")
    sleep(3)
  }

  func picture(_ name: String) {
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "/tmp/after-\(name).png"))
  }

  func testTaps() {
    continueAfterFailure = true
    if open() {
      order("Crystal.ui.navigate('home'), 'home'")
      sleep(6)
      note("CASE the first tap of the visit is the wave")
      press("wavespot")
      sleep(20)
      picture("wave")
      note("CASE two skips")
      press("skipspot")
      sleep(9)
      press("skipspot")
      sleep(9)
      note("CASE a heart in the list")
      press("wavelike")
      sleep(4)
      picture("list")
      note("CASE the next song by itself")
      order("Crystal.player.seek((Crystal.audio.duration || 60) - 5), 'near the end'")
      sleep(18)
    }
    note("done")
  }
}
