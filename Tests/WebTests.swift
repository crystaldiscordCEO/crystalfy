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
          for hit in kind.matching(rule).allElementsBoundByIndex.prefix(5) where hit.exists && hit.isHittable {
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

  @discardableResult
  func ready(_ mode: String, _ limit: Int = 45) -> Bool {
    for _ in 0..<limit {
      var code = 0
      let done = DispatchSemaphore(value: 0)
      URLSession.shared.dataTask(with: URL(string: "http://localhost:8099/ready?\(mode)")!) { _, answer, _ in
        code = (answer as? HTTPURLResponse)?.statusCode ?? 0
        done.signal()
      }.resume()
      _ = done.wait(timeout: .now() + 3)
      if code == 200 { return true }
      sleep(1)
    }
    note("\(mode) is not ready")
    return false
  }

  func openPage(_ mode: String) {
    for _ in 0..<4 {
      XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/index.html")!)
      _ = safari.wait(for: .runningForeground, timeout: 30)
      clear()
      if ready(mode, 20) { return }
    }
  }

  func clear() {
    for app in [safari, home, safari] where tap(app, ["Продолжить", "Continue"], wait: 4) { break }
    tap(safari, ["Закрыть", "Close"], wait: 2)
    sleep(1)
  }

  func press(_ x: Double, _ y: Double) {
    home.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).tap()
  }

  func ask(_ path: String) -> String {
    var text = ""
    let done = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: URL(string: "http://localhost:8099/\(path)")!) { data, _, _ in
      text = String(decoding: data ?? Data(), as: UTF8.self)
      done.signal()
    }.resume()
    _ = done.wait(timeout: .now() + 3)
    return text
  }

  func spot() -> [Double] {
    ask("spot").split(separator: " ").compactMap { Double($0) }
  }

  func plays() -> Bool {
    ask("state").hasPrefix("plays")
  }

  func pressAsk(_ inset: Double) {
    for _ in 0..<60 {
      let at = spot()
      if at.count == 2 {
        sleep(2)
        note("press the button at \(at[0]) \(at[1] + inset)")
        press(at[0], at[1] + inset)
        return
      }
      sleep(1)
    }
    note("no button")
  }

  func lock() {
    let press = NSSelectorFromString("pressLockButton")
    if XCUIDevice.shared.responds(to: press) { XCUIDevice.shared.perform(press) } else { note("no lock button") }
  }

  func card(_ index: Int, _ name: String, _ mode: String) {
    let row = home.descendants(matching: .any).matching(identifier: "UIA.MediaControls.NowPlaying.TransportControlsView").firstMatch
    let button = row.buttons.element(boundBy: index)
    note("lock screen \(name): \(button.exists ? button.label : "none")")
    if button.exists { button.tap() }
    sleep(6)
    shot("\(mode)-lock-\(name)", home)
  }

  func openIcon() {
    let icon = home.icons["Crystalfy"]
    for _ in 0..<4 where !icon.isHittable {
      home.swipeLeft()
      sleep(1)
    }
    note("icon exists \(icon.exists) can be pressed \(icon.isHittable)")
    if icon.isHittable { icon.tap() }
  }

  func listen(_ mode: String, _ inset: Double, audius: Bool = false, _ back: () -> Void) {
    ready(mode)
    sleep(1)
    shot("\(mode)-0-ready")
    note(audius ? "play audius" : "play cloud")
    press(audius ? 250 : 90, 190)
    sleep(9)
    shot("\(mode)-cloud-1-play")
    if !audius { pressAsk(inset) }
    sleep(9)
    shot("\(mode)-cloud-1-asked")
    XCUIDevice.shared.press(.home)
    note("home pressed")
    sleep(12)
    lock()
    note("locked")
    sleep(3)
    lock()
    sleep(3)
    shot("\(mode)-cloud-2-lock", home)
    for n in 1...4 {
      sleep(8)
      shot("\(mode)-cloud-2-lock-\(n)")
    }
    card(1, "pause", mode)
    card(1, "play", mode)
    card(2, "next", mode)
    sleep(12)
    shot("\(mode)-cloud-3-lock")
    XCUIDevice.shared.press(.home)
    sleep(2)
    back()
    note("back")
    sleep(4)
    shot("\(mode)-cloud-4-back")
  }

  func testABasic() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/basic.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("basic")
    clear()
    shot("basic-0-page")
    press(150, 110)
    sleep(5)
    shot("basic-1-tap")
    sleep(39)
    shot("basic-2-late")
    press(150, 110)
    sleep(6)
    shot("basic-3-alone")
    sleep(4)
  }

  func testTab() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/index.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("tab")
    clear()
    listen("tab", 60) { safari.activate() }
  }

  func wake(_ name: String) {
    for _ in 0..<3 {
      lock()
      sleep(4)
      if XCUIScreen.main.screenshot().pngRepresentation.count > 100_000 { break }
      note("the screen is dark")
    }
    shot(name, home)
  }

  func insist(_ index: Int, _ name: String, _ mode: String, _ wanted: Bool) {
    let row = home.descendants(matching: .any).matching(identifier: "UIA.MediaControls.NowPlaying.TransportControlsView").firstMatch
    for _ in 0..<5 {
      let button = row.buttons.element(boundBy: index)
      note("lock screen \(name): \(button.exists ? button.label : "none"), page \(ask("state"))")
      if button.exists { button.tap() } else if XCUIScreen.main.screenshot().pngRepresentation.count < 100_000 { lock() }
      sleep(7)
      note("lock screen after \(name): \(button.exists ? button.label : "none"), page \(ask("state"))")
      if plays() == wanted { break }
    }
    shot("\(mode)-lock-\(name)", home)
  }

  func testWait() {
    continueAfterFailure = true
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/index.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("tab")
    clear()
    ready("tab")
    sleep(1)
    note("play cloud")
    press(90, 190)
    sleep(9)
    for _ in 0..<5 {
      pressAsk(60)
      sleep(7)
      if plays() { break }
      shot("wait-0-asks", safari)
    }
    sleep(6)
    XCUIDevice.shared.press(.home)
    note("home pressed")
    sleep(24)
    lock()
    note("locked")
    sleep(3)
    wake("wait-1-lock")
    insist(1, "pause", "wait-2", false)
    sleep(40)
    wake("wait-3-rest")
    insist(1, "play", "wait-4", true)
    sleep(10)
    shot("wait-5-plays", home)
    wake("wait-5-lit")
    insist(1, "pause", "wait-6", false)
    sleep(75)
    wake("wait-7-rest")
    insist(1, "play", "wait-8", true)
    card(2, "next", "wait-9")
    sleep(12)
    shot("wait-9-song", home)
    note("done")
  }

  func install(_ name: String, _ address: String) {
    for _ in 0..<3 {
      XCUIDevice.shared.system.open(URL(string: address)!)
      _ = safari.wait(for: .runningForeground, timeout: 30)
      clear()
      if safari.staticTexts["Поставь Crystalfy на iPhone"].waitForExistence(timeout: 20) { break }
    }
    shot("\(name)-0-sheet", safari)
    addToHome()
    note("added \(name)")
  }

  func begin(_ name: String, _ prefix: String) {
    let web = XCUIApplication(bundleIdentifier: "com.apple.webapp")
    web.terminate()
    let icon = home.icons[name]
    find(icon)
    note("icon \(name) \(icon.exists)")
    guard icon.exists, icon.isHittable else { shot("\(prefix)-lost", home); return }
    icon.tap()
    sleep(2)
    shot("\(prefix)-1-start")
    sleep(7)
    shot("\(prefix)-2-open", web)
  }

  func testMoved() {
    continueAfterFailure = true
    let web = XCUIApplication(bundleIdentifier: "com.apple.webapp")
    install("old", "http://localhost:8099/old/index.html")
    begin("Old", "a-before")
    _ = ask("moved")
    note("the site has moved")
    begin("Old", "b-moved")
    for name in ["Поделиться", "Share", "ShareButton"] where web.buttons[name].exists {
      web.buttons[name].firstMatch.tap()
      sleep(3)
      shot("b-moved-3-share", web)
      break
    }
    install("new", "http://127.0.0.1:8099/new/index.html")
    begin("New", "c-new")
    tap(web, ["*Лоу-фай"], wait: 6)
    sleep(1)
    tap(web, ["Дальше"], wait: 4)
    sleep(4)
    tap(web, ["Готово, собрать рекомендации"], wait: 4)
    sleep(9)
    shot("c-new-3-main", web)
    for (n, names) in [["Поиск"], ["Медиатека"], ["Друзья"], ["Ещё", "Еще"], ["Главная"]].enumerated() {
      tap(web, names, wait: 4)
      sleep(3)
      shot("c-new-4-\(n)", web)
    }
    note("done")
  }

  func testVideo() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/index.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("tab")
    clear()
    note("play youtube")
    press(90, 330)
    sleep(10)
    shot("video-1-play")
    note("toggle youtube")
    press(250, 330)
    sleep(16)
    shot("video-2-toggle")
    sleep(14)
    shot("video-3-later")
  }

  func testLoops() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/loops.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("loops")
    clear()
    press(150, 130)
    sleep(36)
    shot("loops-1-seen")
    XCUIDevice.shared.press(.home)
    note("home pressed")
    sleep(32)
    safari.activate()
    sleep(6)
    shot("loops-2-back")
  }

  func testCard() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/card.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("card")
    clear()
    press(150, 130)
    sleep(6)
    shot("card-1-tap")
    XCUIDevice.shared.press(.home)
    note("home pressed")
    sleep(20)
    lock()
    note("locked")
    sleep(2)
    lock()
    sleep(3)
    shot("card-2-lock", home)
    card(1, "pause", "card")
    card(1, "play", "card")
    card(2, "next", "card")
    XCUIDevice.shared.press(.home)
    sleep(2)
  }

  func testMusic() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/index.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("tab")
    clear()
    listen("tab", 60, audius: true) { safari.activate() }
  }

  func testTube() {
    XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/tube.html")!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
    ready("tube")
    clear()
    shot("tube-0-page")
    press(150, 110)
    sleep(8)
    shot("tube-1-tap")
    press(196, 260)
    sleep(6)
    shot("tube-2-inside")
  }

  func addToHome() {
    let tip = safari.buttons["xmark.circle.fill"]
    if tip.waitForExistence(timeout: 5) {
      tip.tap()
      note("closed the tip")
      sleep(1)
    }
    let more = safari.buttons["MoreMenuButton"]
    if more.waitForExistence(timeout: 3) { more.tap() } else { tap(safari, ["Меню страницы", "Page Menu", "More"], wait: 3) }
    sleep(2)
    shot("home-1-menu", safari)
    let share = safari.buttons["ShareButton"]
    if share.waitForExistence(timeout: 4) { share.tap() } else { tap(safari, ["Поделиться", "Share"], wait: 4) }
    sleep(3)
    shot("home-2-share", safari)
    let names = ["Добавить на\u{a0}экран «Домой»", "На\u{a0}экран «Домой»", "Add to Home Screen"]
    if !tap(safari, names, wait: 3) {
      safari.swipeUp()
      sleep(1)
      shot("home-3-more", safari)
      if !tap(safari, names, wait: 2) {
        tap(safari, ["Еще", "Ещё", "View More", "More"], wait: 2)
        sleep(1)
        safari.swipeUp()
        tap(safari, names, wait: 4)
      }
    }
    sleep(3)
    shot("home-4-add", safari)
    tap(safari, ["Добавить", "Add"], wait: 4)
    sleep(3)
  }

  func find(_ icon: XCUIElement) {
    XCUIDevice.shared.press(.home)
    sleep(2)
    for _ in 0..<5 where !(icon.exists && icon.isHittable) {
      home.swipeLeft()
      sleep(1)
    }
  }

  func testStart() {
    for name in ["V3", "V0"] {
      for _ in 0..<3 {
        XCUIDevice.shared.system.open(URL(string: "http://localhost:8099/start/\(name)/index.html")!)
        _ = safari.wait(for: .runningForeground, timeout: 30)
        if name == "V3" { clear() }
        if safari.staticTexts["Поставь Crystalfy на iPhone"].waitForExistence(timeout: 20) { break }
      }
      addToHome()
      let icon = home.icons[name]
      for turn in ["cold", "warm"] {
        find(icon)
        note("icon \(name) \(icon.exists)")
        guard icon.exists, icon.isHittable else { shot("start-\(name)-lost", home); continue }
        note("start \(name) \(turn)")
        icon.tap()
        var seen: [(Int, Data)] = []
        let from = Date()
        while Date().timeIntervalSince(from) < 9 {
          let picture = XCUIScreen.main.screenshot()
          seen.append((Int(Date().timeIntervalSince(from) * 1000), picture.pngRepresentation))
        }
        for (at, data) in seen { try? data.write(to: URL(fileURLWithPath: "\(folder)/start-\(name)-\(turn)-\(String(format: "%05d", at)).png")) }
        note("pictures \(seen.count)")
        XCUIApplication(bundleIdentifier: "com.apple.webapp").terminate()
        sleep(1)
      }
    }
  }

  func testLive() {
    let page = URL(string: "https://crystaldiscordceo.github.io/crystaldiscord/play/")!
    for _ in 0..<3 {
      XCUIDevice.shared.system.open(page)
      _ = safari.wait(for: .runningForeground, timeout: 30)
      clear()
      if safari.staticTexts["Поставь Crystalfy на iPhone"].waitForExistence(timeout: 20) { break }
    }
    shot("live-1-sheet", safari)
    addToHome()
    XCUIDevice.shared.press(.home)
    sleep(2)
    let icon = home.icons["Crystalfy"]
    for _ in 0..<4 where !icon.isHittable {
      home.swipeLeft()
      sleep(1)
    }
    shot("live-2-icon", home)
    if icon.isHittable { icon.tap() }
    quick("live-3-start")
    let web = XCUIApplication(bundleIdentifier: "com.apple.webapp")
    sleep(6)
    shot("live-4-open", web)
    tap(web, ["*Лоу-фай"], wait: 5)
    sleep(1)
    tap(web, ["Дальше"], wait: 4)
    sleep(4)
    shot("live-5-artists")
    tap(web, ["Готово, собрать рекомендации"], wait: 4)
    sleep(8)
    shot("live-5-main", web)
    tap(web, ["Поиск"], wait: 5)
    sleep(2)
    shot("live-6-search", web)
    let field = web.searchFields.firstMatch.exists ? web.searchFields.firstMatch : web.textFields.firstMatch
    if field.exists {
      field.tap()
      sleep(1)
      shot("live-7-keys")
      field.typeText("The Weeknd Blinding Lights\n")
    } else { note("no search field") }
    sleep(10)
    shot("live-8-found", web)
    tap(web, ["*Blinding Lights"], wait: 5)
    sleep(7)
    shot("live-9-song", web)
    tap(web, ["Нажми, чтобы включить"], wait: 6)
    sleep(12)
    shot("live-10-plays", web)
    XCUIDevice.shared.press(.home)
    sleep(12)
    lock()
    sleep(2)
    lock()
    sleep(3)
    shot("live-11-lock", home)
    XCUIDevice.shared.press(.home)
    sleep(2)
    if icon.isHittable { icon.tap() } else { web.activate() }
    sleep(4)
    shot("live-12-back")
    XCUIDevice.shared.press(.home)
    web.terminate()
    sleep(2)
    if icon.isHittable { icon.tap() }
    quick("live-13-again")
    web.terminate()
  }

  func quick(_ name: String) {
    var seen: [(Int, UIImage)] = []
    let from = Date()
    while Date().timeIntervalSince(from) < 9 { seen.append((Int(Date().timeIntervalSince(from) * 1000), XCUIScreen.main.screenshot().image)) }
    for (at, image) in seen { try? image.jpegData(compressionQuality: 0.6)?.write(to: URL(fileURLWithPath: "\(folder)/\(name)-\(String(format: "%05d", at)).jpg")) }
    note("pictures \(name) \(seen.count)")
  }

  func testZHome() {
    openPage("tab")
    shot("home-0-page", safari)
    addToHome()
    XCUIDevice.shared.press(.home)
    sleep(2)
    shot("home-5-icon", home)
    openIcon()
    usleep(400_000)
    shot("home-6-start")
    sleep(3)
    shot("home-7-open", home)
    listen("home", 0) { openIcon() }
  }
}
