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
    sleep(4)
    see("app-01-genres", tree: true)
    tools.tap(app, ["*Лоу-фай"])
    tools.tap(app, ["Дальше"])
    sleep(4)
    see("app-02-artists", tree: true)
    tools.tap(app, ["*Готово"], wait: 4)
    sleep(5)
    see("app-03-home", tree: true)
    drag(200, 600, 200, 250)
    sleep(1)
    see("app-04-home-down")
    tools.tap(app, ["Поиск"])
    sleep(3)
    see("app-05-search-keys", tree: true)
    app.typeText("Blinding Lights")
    sleep(7)
    see("app-06-results-keys")
    app.typeText("\n")
    sleep(2)
    see("app-07-results", tree: true)
    tools.tap(app, ["*Blinding Lights"])
    sleep(12)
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
    let field = app.webViews.textFields.firstMatch
    if field.exists { field.tap() } else { tools.note("no field") }
    sleep(3)
    see("app-18-window-keys", tree: true)
    app.typeText("Ночной город\n")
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
}
