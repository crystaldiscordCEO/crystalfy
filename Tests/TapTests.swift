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
    home.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 200, dy: 660)).tap()
    sleep(15)
  }

  func testTaps() {
    continueAfterFailure = true
    note("CASE a song of the server, slow answer, first tap in the app")
    if open() {
      press("row-Slow")
      until("Slow answer | PLAYS 1", 40)
      note("VERDICT own first tap")
      order("Crystal.player.next()")
      until("Second | PLAYS 1", 30)
      note("VERDICT own next song without a tap")
      XCUIDevice.shared.press(.home)
      until("hidden true", 20)
      order("Crystal.player.seek(Crystal.audio.duration - 4)")
      until("Third | PLAYS 1", 30)
      note("VERDICT own next song in the background")
      order("Crystal.player.pause()")
      sleep(40)
      order("Crystal.player.play()")
      until("Third | PLAYS", 20)
      note("VERDICT own plays again after 40 seconds of silence in the background")
    }
    note("CASE a song that has to be found first")
    if open() {
      press("row-Blinding")
      until("Blinding Lights | PLAYS 1", 40)
      note("VERDICT found song first tap")
    }
    note("CASE a song the server refuses, as it is now")
    if open() {
      press("row-Refused")
      until("ask true", 30)
      note("VERDICT refused first tap")
      press("bigspot")
      until("Refused | PLAYS 1", 25)
      note("VERDICT refused second tap")
    }
    note("CASE YouTube is ready, SoundCloud answers at once")
    if open() {
      warm()
      press("row-Quick")
      until("Quick | PLAYS 1", 25)
      note("VERDICT ready and quick, first tap")
      order("Crystal.player.next()")
      until("Tube | PLAYS 1", 25)
      note("VERDICT next video without a tap")
    }
    note("CASE YouTube is ready, SoundCloud answers late")
    if open() {
      warm()
      press("row-Tube")
      until("Tube | PLAYS 1", 25)
      note("VERDICT ready and late, first tap")
    }
    note("CASE the first tap in the app is a YouTube song")
    if open() {
      press("row-Quick")
      until("Quick | PLAYS 1", 25)
      note("VERDICT cold, first tap")
    }
    note("done")
  }
}
