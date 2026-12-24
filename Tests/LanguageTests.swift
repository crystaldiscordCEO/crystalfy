import XCTest

final class LanguageTests: XCTestCase {
  let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
  let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let web = XCUIApplication(bundleIdentifier: "com.apple.webapp")
  let site = "http://localhost:8099"

  @discardableResult
  func send(_ path: String, _ text: String? = nil) -> Int {
    var ask = URLRequest(url: URL(string: "\(site)/\(path)")!)
    if let text {
      ask.httpMethod = "POST"
      ask.httpBody = Data(text.utf8)
    }
    var code = 0
    let done = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: ask) { _, answer, _ in
      code = (answer as? HTTPURLResponse)?.statusCode ?? 0
      done.signal()
    }.resume()
    _ = done.wait(timeout: .now() + 3)
    return code
  }

  func note(_ text: String) { send("log", "test \(text)") }

  func heard(_ name: String, _ limit: Int) -> Bool {
    for _ in 0..<limit {
      if send("ready?\(name)") == 200 { return true }
      sleep(1)
    }
    note("never heard \(name)")
    return false
  }

  @discardableResult
  func tap(_ app: XCUIApplication, _ words: String, wait: Double = 5) -> Bool {
    let rule = NSPredicate(format: "label MATCHES[c] %@", words)
    let end = Date().addingTimeInterval(wait)
    while Date() < end {
      for kind in [app.buttons, app.cells, app.staticTexts] {
        for hit in kind.matching(rule).allElementsBoundByIndex.prefix(4) where hit.exists && hit.isHittable {
          let label = hit.label
          hit.tap()
          note("tap \(label)")
          return true
        }
      }
      usleep(400_000)
    }
    note("miss \(words)")
    return false
  }

  func clear() {
    for app in [safari, home] where tap(app, "Продолжить|Continue|Weiter|Fortfahren|Продовжити|Далі", wait: 3) { break }
    tap(safari, "Закрыть|Close|Schließen|Закрити", wait: 2)
  }

  func words(_ app: XCUIApplication) {
    let all = [app.buttons, app.cells, app.staticTexts].flatMap { $0.allElementsBoundByIndex.prefix(60).map { "\($0.label)|\($0.identifier)" } }
    note("sees \(all.joined(separator: " ; ").prefix(2500))")
  }

  func addToHome() {
    let tip = safari.buttons["xmark.circle.fill"]
    if tip.waitForExistence(timeout: 4) { tip.tap() }
    let more = safari.buttons["MoreMenuButton"]
    if more.waitForExistence(timeout: 3) { more.tap() } else { tap(safari, "Меню страницы|Page Menu|Seitenmenü|Меню сторінки", wait: 2) }
    sleep(2)
    let share = safari.buttons["ShareButton"]
    if share.waitForExistence(timeout: 4) { share.tap() } else { tap(safari, "Поделиться|Share|Teilen|Поділитися|Поширити|Оприлюднити") }
    sleep(3)
    let names = ".*(Home.Bildschirm|Home.Screen|экран.*Домой|очатков.*екран).*"
    if !tap(safari, names, wait: 3) {
      safari.swipeUp()
      sleep(1)
      if !tap(safari, names, wait: 3) {
        tap(safari, "Еще|Ещё|View More|More|Mehr|Mehr anzeigen|Більше|Ще|Показати більше", wait: 2)
        sleep(1)
        safari.swipeUp()
        if !tap(safari, names, wait: 3) { words(safari) }
      }
    }
    sleep(3)
    if !tap(safari, "Добавить|Add|Hinzufügen|Додати") { words(safari) }
    sleep(3)
  }

  func open(_ name: String, _ mark: String) {
    web.terminate()
    XCUIDevice.shared.press(.home)
    sleep(2)
    let icon = home.icons[name]
    for _ in 0..<5 where !(icon.exists && icon.isHittable) {
      home.swipeLeft()
      sleep(1)
    }
    note("icon \(name) \(icon.exists)")
    guard icon.exists, icon.isHittable else { return }
    icon.tap()
    _ = heard(mark, 15)
  }

  func testLanguage() {
    continueAfterFailure = true
    for _ in 0..<4 {
      XCUIDevice.shared.system.open(URL(string: "\(site)/index.html")!)
      _ = safari.wait(for: .runningForeground, timeout: 30)
      clear()
      if heard("tab+own", 12) { break }
    }
    open("Clip", "home+clip")
    safari.activate()
    sleep(2)
    addToHome()
    open("Word", "home+own")
    note("done")
  }
}
