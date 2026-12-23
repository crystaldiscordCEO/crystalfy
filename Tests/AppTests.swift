import XCTest

final class AppTests: XCTestCase {
  let tools = WebTests()
  let app = XCUIApplication(bundleIdentifier: "app.crystalfy.player")
  let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  func last() -> [String: Any] {
    let log = (try? String(contentsOfFile: "/tmp/shots/web.log", encoding: .utf8)) ?? ""
    guard let line = log.split(separator: "\n").last(where: { $0.contains(" app {") }), let from = line.firstIndex(of: "{") else { return [:] }
    return (try? JSONSerialization.jsonObject(with: Data(line[from...].utf8))) as? [String: Any] ?? [:]
  }

  @discardableResult
  func until(_ limit: Int = 40, _ what: String, _ test: ([String: Any]) -> Bool) -> Bool {
    for _ in 0..<limit {
      if test(last()) { return true }
      sleep(1)
    }
    tools.note("never came: \(what)")
    return false
  }

  func write(_ words: String, _ x: Double, _ y: Double) {
    for _ in 0..<4 where (last()["field"] as? String ?? "").isEmpty {
      at(x, y).tap()
      sleep(3)
    }
    if (last()["field"] as? String ?? "").isEmpty { tools.note("no focus for \(words)") } else { app.typeText(words) }
  }

  func see(_ name: String, tree: Bool = false) {
    sleep(1)
    tools.shot(name, tree ? app : nil)
    let now = last()
    tools.note("\(name) view \(now["view"] ?? "") place \(now["place"] ?? "") card \(now["card"] ?? "") song \(now["song"] ?? "") paused \(now["paused"] ?? "")")
  }

  func at(_ x: Double, _ y: Double) -> XCUICoordinate {
    app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y))
  }

  func drag(_ x: Double, _ y: Double, _ tx: Double, _ ty: Double, fast: Bool = true) {
    at(x, y).press(forDuration: 0.05, thenDragTo: at(tx, ty), withVelocity: fast ? .fast : .default, thenHoldForDuration: 0)
  }

  func lockButton(_ index: Int, _ name: String, _ wanted: (([String: Any]) -> Bool)) {
    let row = home.descendants(matching: .any).matching(identifier: "UIA.MediaControls.NowPlaying.TransportControlsView").firstMatch
    for _ in 0..<4 {
      let button = row.buttons.element(boundBy: index)
      tools.note("lock screen \(name): \(button.exists ? button.label : "none")")
      if button.exists { button.tap() } else { tools.lock() }
      sleep(6)
      let now = last()
      tools.note("lock screen after \(name): paused \(now["paused"] ?? "") song \(now["song"] ?? "") time \(now["time"] ?? "")")
      if wanted(now) { break }
    }
    tools.shot("lock-\(name)", home)
  }

  func testApp() {
    continueAfterFailure = true
    app.launchEnvironment["CRYSTALFY_EVAL"] = (try? String(contentsOfFile: "/tmp/app.js", encoding: .utf8)) ?? ""
    app.launch()
    tools.shot("app-00-launch")
    until(60, "genres") { $0["modal"] as? Int == 1 }
    sleep(4)
    see("app-01-genres")
    tools.tap(app, ["*Лоу-фай"], wait: 60)
    tools.tap(app, ["Дальше"], wait: 20)
    sleep(4)
    see("app-02-artists")
    tools.tap(app, ["*Готово"], wait: 60)
    until(40, "home") { $0["modal"] as? Int == 0 }
    sleep(4)
    see("app-03-home", tree: true)
    drag(200, 600, 200, 250)
    sleep(1)
    see("app-04-home-down")
    tools.tap(app, ["Поиск"], wait: 20)
    until(20, "search") { $0["view"] as? String == "search" }
    write("Blinding Lights", 200, 89)
    see("app-05-search-keys", tree: true)
    sleep(7)
    see("app-06-results-keys")
    write("\n", 200, 89)
    sleep(2)
    see("app-07-results", tree: true)
    tools.tap(app, ["*Blinding Lights"], wait: 20)
    until(40, "music") { $0["paused"] as? Bool == false && ($0["time"] as? Int ?? 0) > 1 }
    sleep(3)
    see("app-08-plays", tree: true)
    drag(150, 716, 150, 300)
    see("app-09-card", tree: true)
    drag(330, 330, 120, 330)
    sleep(8)
    see("app-10-next")
    drag(200, 130, 200, 260, fast: false)
    see("app-11-pulled-a-little")
    drag(200, 130, 200, 560)
    see("app-12-closed")
    tools.tap(app, ["Медиатека"])
    see("app-13-library")
    tools.tap(app, ["*Любимые"])
    sleep(1)
    see("app-14-playlist", tree: true)
    drag(2, 420, 300, 430)
    sleep(1)
    see("app-15-back")
    tools.tap(app, ["Еще"])
    see("app-16-menu")
    tools.tap(app, ["*Создать плейлист"])
    sleep(1)
    see("app-17-window")
    if (last()["field"] as? String ?? "").isEmpty { app.webViews.textFields.firstMatch.tap() }
    sleep(3)
    see("app-18-window-keys", tree: true)
    if (last()["field"] as? String ?? "").isEmpty { tools.note("no focus in the window") } else { app.typeText("Ночной город\n") }
    sleep(2)
    see("app-19-made")
    tools.tap(app, ["Еще"])
    tools.tap(app, ["*Оформление"])
    sleep(1)
    see("app-20-themes")
    at(28, 83).tap()
    sleep(1)
    see("app-21-menu-again")
    tools.tap(app, ["Главная"])
    see("app-22-home")
    XCUIDevice.shared.press(.home)
    tools.note("home pressed")
    sleep(12)
    tools.lock()
    sleep(3)
    tools.wake("lock-1")
    lockButton(1, "pause") { $0["paused"] as? Bool == true }
    sleep(45)
    tools.wake("lock-2")
    lockButton(1, "play") { $0["paused"] as? Bool == false }
    let song = last()["song"] as? String
    lockButton(2, "next") { $0["song"] as? String != song }
    sleep(10)
    tools.shot("lock-9", home)
    tools.note("done")
  }

  func open(_ site: String) {
    app.terminate()
    app.launchEnvironment["CRYSTALFY_EVAL"] = (try? String(contentsOfFile: "/tmp/app.js", encoding: .utf8)) ?? ""
    app.launchEnvironment["CRYSTALFY_SITE"] = "http://localhost:8099/\(site)/"
    app.launch()
  }

  func version(_ name: String, _ wanted: String, _ limit: Int = 30) {
    for _ in 0..<limit {
      if last()["version"] as? String == wanted { break }
      sleep(1)
    }
    tools.shot(name)
    let now = last()["version"] as? String ?? "none"
    tools.note("\(name) version \(now)")
    XCTAssertEqual(now, wanted, name)
  }

  func testRenew() {
    continueAfterFailure = true
    open("fresh")
    sleep(8)
    let own = last()["version"] as? String ?? ""
    tools.note("own version \(own)")
    _ = app.buttons["Обновить"].waitForExistence(timeout: 40)
    tools.shot("renew-1-offer", app)
    if !tools.tap(app, ["Обновить"], wait: 20) { XCTFail("nothing was offered") }
    version("renew-2-new", "9.9.9")
    open("broken")
    sleep(3)
    version("renew-3-kept", "9.9.9")
    if !tools.tap(app, ["Обновить"], wait: 20) { XCTFail("the second version was not offered") }
    sleep(6)
    tools.shot("renew-4-broken")
    version("renew-5-back", own)
    for turn in 1...3 {
      open("fresh")
      sleep(turn == 3 ? 6 : 3)
    }
    version("renew-6-own", own)
  }
}
