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

  func testTaps() {
    continueAfterFailure = true
    note("CASE a song of the server, slow answer, first tap in the app")
    if open() {
      press("row0")
      sleep(12)
      note("VERDICT own first tap")
      order("Crystal.player.next()")
      sleep(7)
      note("VERDICT own next song without a tap")
      XCUIDevice.shared.press(.home)
      sleep(8)
      order("Crystal.player.seek(Crystal.audio.duration - 4)")
      sleep(14)
      note("VERDICT own next song in the background")
    }
    note("CASE a song that has to be found first")
    if open() {
      press("row6")
      sleep(12)
      note("VERDICT found song first tap")
    }
    note("CASE a song with its own file")
    if open() {
      press("row5")
      sleep(6)
      note("VERDICT file first tap")
    }
    note("CASE a YouTube song")
    if open() {
      press("row4")
      sleep(16)
      note("VERDICT youtube first tap")
    }
    note("CASE a song the server refuses, as it is now")
    if open() {
      press("row3")
      sleep(16)
      note("VERDICT refused first tap")
      press("bigspot")
      sleep(9)
      note("VERDICT refused second tap")
    }
    note("done")
  }
}
