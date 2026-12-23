import XCTest

final class WebTests: XCTestCase {
  let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
  let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let folder = "/tmp/shots"

  func shot(_ name: String, _ app: XCUIApplication? = nil) {
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(folder)/\(name).png"))
    if let app { try? app.debugDescription.write(toFile: "\(folder)/\(name).txt", atomically: true, encoding: .utf8) }
  }

  func note(_ text: String) {
    var ask = URLRequest(url: URL(string: "http://localhost:8099/log")!)
    ask.httpMethod = "POST"
    ask.httpBody = Data("test \(text)".utf8)
    let done = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: ask) { _, _, _ in done.signal() }.resume()
    _ = done.wait(timeout: .now() + 3)
  }

  @discardableResult
  func tap(_ app: XCUIApplication, _ names: [String], wait: Double = 6) -> Bool {
    let end = Date().addingTimeInterval(wait)
    while Date() < end {
      for name in names {
        for kind in [app.buttons, app.cells, app.icons, app.staticTexts, app.otherElements] {
          let rule = name.hasPrefix("*") ? NSPredicate(format: "label CONTAINS[c] %@", String(name.dropFirst())) : NSPredicate(format: "label ==[c] %@", name)
          let hit = kind.matching(rule).firstMatch
          if hit.exists && hit.isHittable {
            hit.tap()
            note("tap \(name)")
            return true
          }
        }
      }
      usleep(400_000)
    }
    note("miss \(names)")
    return false
  }

  func ready(_ mode: String) {
    for _ in 0..<45 {
      var code = 0
      let done = DispatchSemaphore(value: 0)
      URLSession.shared.dataTask(with: URL(string: "http://localhost:8099/ready?\(mode)")!) { _, answer, _ in
        code = (answer as? HTTPURLResponse)?.statusCode ?? 0
        done.signal()
      }.resume()
      _ = done.wait(timeout: .now() + 3)
      if code == 200 { return }
      sleep(1)
    }
    note("\(mode) is not ready")
  }

  func clear() {
    for app in [safari, home, safari] where tap(app, ["Продолжить", "Continue"], wait: 4) { break }
    tap(safari, ["Закрыть", "Close"], wait: 2)
    sleep(1)
  }

  func press(_ y: Double) {
    home.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 150, dy: y)).tap()
  }

  func lock() {
    let press = NSSelectorFromString("pressLockButton")
    if XCUIDevice.shared.responds(to: press) { XCUIDevice.shared.perform(press) } else { note("no lock button") }
  }

  func listen(_ mode: String, _ back: () -> Void) {
    ready(mode)
    sleep(1)
    shot("\(mode)-0-ready")
    for (source, y) in [("cloud", 240.0), ("audius", 380.0)] {
      note("play \(source)")
      press(y)
      sleep(10)
      shot("\(mode)-\(source)-1-play")
      press(520)
      sleep(8)
      shot("\(mode)-\(source)-1-toggle")
      XCUIDevice.shared.press(.home)
      note("home pressed")
      sleep(32)
      if source == "cloud" {
        lock()
        note("locked")
        sleep(2)
        lock()
        sleep(3)
        shot("\(mode)-\(source)-2-lock", home)
        sleep(14)
        shot("\(mode)-\(source)-3-lock")
        XCUIDevice.shared.press(.home)
        sleep(2)
      }
      back()
      note("back")
      sleep(4)
      shot("\(mode)-\(source)-4-back")
    }
  }

  func testABasic() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/basic.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("basic")
    clear()
    sleep(4)
    shot("basic-0-page")
    press(110)
    sleep(4)
    shot("basic-1-tap")
    sleep(9)
    shot("basic-2-late")
    sleep(9)
    shot("basic-3-never")
    sleep(8)
    press(110)
    sleep(5)
    shot("basic-4-single")
    sleep(5)
  }

  func testTab() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/index.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("tab")
    clear()
    listen("tab") { safari.activate() }
    note("play youtube")
    press(660)
    sleep(12)
    shot("tab-youtube-1-play")
    press(520)
    sleep(14)
    shot("tab-youtube-2-next")
  }

  func testZHome() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/index.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    sleep(4)
    clear()
    shot("home-0-page", safari)
    if !tap(safari, ["Поделиться", "Share"], wait: 3) {
      tap(safari, ["Еще", "Ещё", "More", "Меню страницы", "Page Menu"], wait: 3)
      sleep(1)
      shot("home-1-menu", safari)
      tap(safari, ["Поделиться", "Share"], wait: 4)
    }
    sleep(2)
    shot("home-2-share", safari)
    if !tap(safari, ["*Домой", "*Home Screen"], wait: 3) {
      safari.swipeUp()
      sleep(1)
      shot("home-3-more", safari)
      if !tap(safari, ["*Домой", "*Home Screen"], wait: 2) {
        tap(safari, ["Еще", "Ещё", "View More", "More"], wait: 2)
        sleep(1)
        safari.swipeUp()
        tap(safari, ["*Домой", "*Home Screen"], wait: 4)
      }
    }
    sleep(2)
    shot("home-4-add", safari)
    tap(safari, ["Добавить", "Add"], wait: 4)
    sleep(2)
    XCUIDevice.shared.press(.home)
    sleep(2)
    shot("home-5-icon", home)
    tap(home, ["Crystalfy"], wait: 5)
    sleep(3)
    listen("home") { tap(home, ["Crystalfy"], wait: 5) }
  }
}
