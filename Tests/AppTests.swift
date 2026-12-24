import XCTest

final class AppTests: XCTestCase {
  let tools = WebTests()
  let app = XCUIApplication(bundleIdentifier: "app.crystalfy.player")
  let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  var turn = 0

  func log() -> [Substring] {
    ((try? String(contentsOfFile: "/tmp/shots/web.log", encoding: .utf8)) ?? "").split(separator: "\n")
  }

  func last() -> [String: Any] {
    guard let line = log().last(where: { $0.contains(" app {") }), let from = line.firstIndex(of: "{") else { return [:] }
    return (try? JSONSerialization.jsonObject(with: Data(line[from...].utf8))) as? [String: Any] ?? [:]
  }

  func quoted(_ text: String) -> String {
    String(decoding: (try? JSONEncoder().encode(text)) ?? Data(), as: UTF8.self)
  }

  func ask(_ script: String, _ limit: Double = 8) -> String {
    turn += 1
    let name = "\(Int(Date().timeIntervalSince1970))x\(turn)"
    try? "\(name) \(script)".write(toFile: "/tmp/order.txt", atomically: true, encoding: .utf8)
    let mark = " answer \(name) "
    let end = Date().addingTimeInterval(limit)
    while Date() < end {
      usleep(200_000)
      if let line = log().last(where: { $0.contains(mark) }), let from = line.range(of: mark) { return String(line[from.upperBound...]) }
    }
    return ""
  }

  @discardableResult
  func until(_ limit: Double, _ what: String, _ test: ([String: Any]) -> Bool) -> Bool {
    let end = Date().addingTimeInterval(limit)
    while Date() < end {
      if test(last()) { return true }
      usleep(400_000)
    }
    tools.note("never came: \(what)")
    return false
  }

  func see(_ name: String) {
    sleep(1)
    tools.shot(name)
    let now = last()
    tools.note("\(name) view \(now["view"] ?? "") place \(now["place"] ?? "") card \(now["card"] ?? "") song \(now["song"] ?? "") paused \(now["paused"] ?? "") typing \(now["typing"] ?? "")")
  }

  func at(_ x: Double, _ y: Double) -> XCUICoordinate {
    app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y))
  }

  func drag(_ x: Double, _ y: Double, _ tx: Double, _ ty: Double, _ speed: XCUIGestureVelocity = .fast) {
    at(x, y).press(forDuration: 0.05, thenDragTo: at(tx, ty), withVelocity: speed, thenHoldForDuration: 0)
  }

  @discardableResult
  func touch(_ selector: String, _ words: String = "", wait: Double = 20) -> Bool {
    let end = Date().addingTimeInterval(wait)
    while Date() < end {
      let spot = ask("spot(\(quoted(selector)), \(quoted(words)))", 5).split(separator: " ").compactMap { Double($0) }
      if spot.count == 2 {
        at(spot[0], spot[1]).tap()
        tools.note("touch \(selector) \(words) at \(spot[0]) \(spot[1])")
        return true
      }
      sleep(1)
    }
    tools.note("miss \(selector) \(words)")
    return false
  }

  func write(_ word: String, _ picture: String) {
    until(12, "keyboard") { $0["typing"] as? Bool == true }
    sleep(1)
    tools.shot(picture)
    for letter in word {
      let key = app.keyboards.keys.matching(NSPredicate(format: "label ==[c] %@", String(letter))).firstMatch
      guard key.waitForExistence(timeout: 4) else {
        tools.note("no key \(letter)")
        break
      }
      key.tap()
    }
    sleep(1)
    let written = ask("document.activeElement.value")
    tools.note("written \(written)")
    guard written.lowercased() != word else { return }
    tools.note("set " + ask("(f => { f.value = \(quoted(word)); f.dispatchEvent(new Event('input', { bubbles: true })); return f.value; })(document.activeElement)"))
  }

  func enter() {
    at(345, 752).tap()
    if !until(5, "keyboard closed by its key", { $0["typing"] as? Bool == false }) { _ = ask("document.activeElement.blur()") }
  }

  @discardableResult
  func card(_ open: Bool, _ picture: String) -> Bool {
    let right = until(6, "card open \(open)") { $0["card"] as? Bool == open }
    see(picture)
    return right
  }

  func start(_ site: String? = nil) {
    app.terminate()
    app.launchEnvironment["CRYSTALFY_EVAL"] = (try? String(contentsOfFile: "/tmp/app.js", encoding: .utf8)) ?? ""
    app.launchEnvironment["CRYSTALFY_SITE"] = site.map { "http://localhost:8099/\($0)/" }
    app.launch()
  }

  func alive() {
    for _ in 0..<20 where ask("Crystal.version", 4).isEmpty { tools.note("not alive yet") }
  }

  func lockButton(_ labels: [String], _ name: String, _ wanted: (([String: Any]) -> Bool)) {
    for _ in 0..<4 {
      let button = home.buttons.matching(NSPredicate(format: "label IN %@", labels)).firstMatch
      let there = button.waitForExistence(timeout: 8)
      tools.note("lock screen \(name): \(there ? button.label : "none")")
      if there { button.tap() } else { tools.lock() }
      sleep(6)
      let now = last()
      tools.note("lock screen after \(name): paused \(now["paused"] ?? "") song \(now["song"] ?? "") time \(now["time"] ?? "")")
      if wanted(now) { return tools.shot("lock-\(name)", home) }
    }
    tools.shot("lock-\(name)", home)
    XCTFail("lock screen \(name)")
  }

  func beat(_ name: String) {
    let from = last()
    sleep(8)
    let to = last()
    tools.note("\(name): \(from["song"] ?? "") \(from["time"] ?? "") -> \(to["song"] ?? "") \(to["time"] ?? "") paused \(to["paused"] ?? "") hidden \(to["hidden"] ?? "")")
  }

  func round(_ way: String) {
    tools.note("ROUND \(way) song \(last()["song"] ?? "")")
    beat("\(way) in front")
    XCUIDevice.shared.press(.home)
    sleep(12)
    beat("\(way) behind")
    tools.lock()
    sleep(40)
    tools.wake("\(way)-1")
    beat("\(way) locked")
    lockButton(["Приостановить", "Пауза"], "\(way)-pause") { $0["paused"] as? Bool == true }
    tools.lock()
    sleep(60)
    tools.wake("\(way)-2")
    lockButton(["Воспроизвести", "Играть", "Воспроизведение"], "\(way)-play") { $0["paused"] as? Bool == false }
    beat("\(way) played again")
    let song = last()["song"] as? String
    lockButton(["Следующая дорожка"], "\(way)-next") { $0["song"] as? String != song }
    beat("\(way) next song")
    comeBack(way)
  }
  func comeBack(_ way: String) {
    app.activate()
    sleep(8)
    let from = last()["time"] as? Int ?? 0
    beat("\(way) back in front")
    let now = last()
    tools.shot("back-\(way)", home)
    XCTAssertTrue(now["paused"] as? Bool == false, "paused after the return")
    XCTAssertTrue(now["time"] as? Int ?? 0 != from, "silent after the return")
    touch("#playBtn")
    XCTAssertTrue(until(20, "pause after the return") { $0["paused"] as? Bool == true })
    sleep(3)
    touch("#playBtn")
    XCTAssertTrue(until(20, "play after the return") { $0["paused"] as? Bool == false })
    beat("\(way) back again")
  }

  func testFresh() {
    continueAfterFailure = true
    start()
    alive()
    _ = ask("calm()")
    tools.note("songs " + ask("song('кино')", 60))
    until(60, "music") { $0["paused"] as? Bool == false && ($0["time"] as? Int ?? 0) > 2 }
    sleep(6)
    tools.lock()
    sleep(4)
    tools.wake("fresh")
    let button = home.buttons.matching(NSPredicate(format: "label IN %@", ["Приостановить", "Пауза"])).firstMatch
    let there = button.waitForExistence(timeout: 5)
    if there { button.tap() }
    sleep(4)
    tools.note("FRESH card \(there ? "yes" : "NO") paused after a press \(last()["paused"] ?? "") time \(last()["time"] ?? "")")
    XCTAssertTrue(there)
  }

  func testAwake() {
    continueAfterFailure = true
    start()
    alive()
    tools.note(ask("calm()"))
    if ask("document.querySelectorAll('.onb').length") == "1" {
      touch(".genre", "Лоу-фай")
      touch(".onb [data-next]")
      sleep(2)
      touch(".onb [data-done]")
      sleep(6)
    }
    tools.note("songs " + ask("song('кино')", 60))
    until(60, "music") { $0["paused"] as? Bool == false && ($0["time"] as? Int ?? 0) > 2 }
    round("order")
    start()
    alive()
    _ = ask("calm()")
    tools.note("windows open " + ask("document.querySelectorAll('.modal').length"))
    touch("#playBtn")
    XCTAssertTrue(until(30, "music") { $0["paused"] as? Bool == false })
    round("touch")
    tools.note("done")
  }

  func away(_ name: String) {
    beat("\(name) in front")
    XCUIDevice.shared.press(.home)
    sleep(15)
    beat("\(name) behind")
    tools.lock()
    sleep(25)
    beat("\(name) locked")
    tools.wake(name)
    lockButton(["Приостановить", "Пауза"], "\(name)-pause") { $0["paused"] as? Bool == true }
    sleep(12)
    lockButton(["Воспроизвести", "Играть", "Воспроизведение"], "\(name)-play") { $0["paused"] as? Bool == false }
    beat("\(name) played again")
    app.activate()
    sleep(5)
    beat("\(name) back in front")
  }

  func testTone() {
    continueAfterFailure = true
    start()
    alive()
    tools.note(ask("calm()"))
    tools.note("session " + ask("[navigator.audioSession?.type, navigator.audioSession.type = 'playback', navigator.vendor, typeof ManagedMediaSource, typeof AudioContext].join(' ')"))
    tools.note("songs " + ask("song('кино')", 60))
    until(60, "music") { $0["paused"] as? Bool == false && ($0["time"] as? Int ?? 0) > 2 }
    away("cloud")
    tools.note("own songs " + ask("own('lofi')", 60))
    until(60, "own music") { $0["paused"] as? Bool == false && $0["engine"] as? String == "" && ($0["time"] as? Int ?? 0) > 2 }
    away("own")
    tools.note("done")
  }

  func testCards() {
    continueAfterFailure = true
    var fresh = true
    for way in ["order", "touch"] {
      for rule in ["now", "none", "old", "late", "hidden", "early"] {
        if fresh {
          start()
          alive()
          tools.note("songs " + ask("song('кино')", 60))
          until(60, "music") { $0["paused"] as? Bool == false && ($0["time"] as? Int ?? 0) > 2 }
          fresh = false
        }
        _ = ask("localStorage.rule = '\(rule)'")
        sleep(2)
        start()
        alive()
        _ = ask("calm()")
        tools.note("TRY \(rule) \(way) rule \(ask("localStorage.rule")) song \(last()["song"] ?? "")")
        if way == "order" { _ = ask("song('кино')", 60) } else { touch("#playBtn") }
        until(40, "music") { $0["paused"] as? Bool == false }
        sleep(9)
        tools.lock()
        sleep(4)
        tools.wake("card-\(way)-\(rule)")
        let button = home.buttons.matching(NSPredicate(format: "label IN %@", ["Приостановить", "Пауза"])).firstMatch
        let there = button.waitForExistence(timeout: 5)
        if there { button.tap() }
        sleep(3)
        tools.note("CARD \(rule) \(way) \(there ? "yes" : "NO") paused after a press \(last()["paused"] ?? "") time \(last()["time"] ?? "")")
      }
    }
    tools.note("done")
  }

  func testLock() {
    continueAfterFailure = true
    start()
    alive()
    tools.note(ask("calm()"))
    tools.note("part of a file: " + ask("fetch('/assets/silence.m4a', { headers: { Range: 'bytes=2-5' } }).then(async r => [r.status, r.headers.get('content-range'), (await r.arrayBuffer()).byteLength].join(' '))"))
    tools.note("songs " + ask("song('кино')", 60))
    until(60, "music") { $0["paused"] as? Bool == false && ($0["time"] as? Int ?? 0) > 2 }
    beat("in front")
    tools.shot("lock-0-plays")
    touch(".dock [data-view=search]")
    sleep(3)
    touch(".dock [data-view=home]")
    sleep(3)
    XCUIDevice.shared.press(.home)
    tools.note("home pressed")
    sleep(12)
    tools.shot("lock-0-home")
    beat("behind")
    tools.lock()
    sleep(4)
    tools.wake("lock-1")
    beat("locked")
    lockButton(["Приостановить", "Пауза"], "pause") { $0["paused"] as? Bool == true }
    sleep(45)
    tools.wake("lock-2")
    lockButton(["Воспроизвести", "Играть", "Воспроизведение"], "play") { $0["paused"] as? Bool == false }
    beat("played again")
    let song = last()["song"] as? String
    lockButton(["Следующая дорожка"], "next") { $0["song"] as? String != song }
    beat("next song")
    tools.shot("lock-9", home)
    tools.note("done")
  }

  func testApp() {
    continueAfterFailure = true
    start()
    alive()
    tools.note(ask("calm()"))
    if ask("document.querySelectorAll('.onb').length") == "1" {
      see("app-01-genres")
      touch(".genre", "Лоу-фай")
      touch(".onb [data-next]")
      see("app-02-artists")
      touch(".onb [data-done]")
      sleep(8)
    }
    see("app-03-home")
    drag(200, 600, 200, 250)
    see("app-04-home-down")
    touch(".dock [data-view=search]")
    see("app-05-search")
    touch("#search")
    write("кино", "app-06-keys")
    sleep(6)
    see("app-07-results-keys")
    enter()
    see("app-08-results")
    touch("#view tr.row")
    let once = until(25, "music after one touch") { $0["paused"] as? Bool == false && ($0["time"] as? Int ?? 0) > 1 }
    tools.note("one touch plays \(once) engine \(last()["engine"] ?? "") time \(last()["time"] ?? "")")
    card(true, "app-09-card")
    drag(330, 330, 120, 330)
    sleep(6)
    see("app-10-next")
    drag(200, 130, 200, 200, .slow)
    card(true, "app-11-pulled-a-little")
    drag(200, 130, 200, 560)
    card(false, "app-12-closed")
    drag(150, 716, 150, 300)
    card(true, "app-13-opened-by-swipe")
    drag(200, 130, 200, 560)
    if !card(false, "app-13-closed-again") { _ = ask("Crystal.card.close()") }
    touch(".dock [data-view=library]")
    see("app-14-library")
    touch("#view *", "Любимые треки")
    see("app-15-playlist")
    drag(2, 420, 300, 430)
    see("app-16-back")
    touch(".dock [data-more]")
    see("app-17-menu")
    touch("#newPlaylist")
    see("app-18-window")
    touch(".modal input:not([type=file])")
    write("ночь", "app-19-window-keys")
    see("app-20-written")
    touch(".modal button", "Создать")
    sleep(1)
    see("app-21-made")
    touch(".dock [data-more]")
    touch(".sidebar [data-view=themes]")
    see("app-22-themes")
    touch(".bar-back")
    see("app-23-menu-again")
    touch(".dock [data-view=home]")
    see("app-24-home")
    tools.note("ring " + ask("Crystal.chime.ring('message')"))
    tools.note("done")
  }

  func version(_ name: String, _ wanted: String, _ limit: Double = 30) {
    until(limit, "version \(wanted)") { $0["version"] as? String == wanted }
    tools.shot(name)
    let now = last()["version"] as? String ?? "none"
    tools.note("\(name) version \(now)")
    XCTAssertEqual(now, wanted, name)
  }

  func testRenew() {
    continueAfterFailure = true
    start("fresh")
    alive()
    let own = ask("Crystal.version")
    tools.note("own version \(own)")
    for _ in 0..<20 where ask("document.querySelectorAll('.knock').length") != "1" { sleep(1) }
    sleep(1)
    tools.shot("renew-1-offer")
    if !touch(".knock button", "Перезапустить") { XCTFail("nothing was offered") }
    version("renew-2-new", "9.9.9")
    start("broken")
    alive()
    version("renew-3-kept", "9.9.9")
    if !touch(".knock button", "Перезапустить", wait: 30) { XCTFail("the second version was not offered") }
    sleep(6)
    tools.shot("renew-4-broken")
    version("renew-5-back", own)
    for turn in 1...3 {
      start("fresh")
      sleep(turn == 3 ? 6 : 3)
    }
    version("renew-6-own", own)
  }
}
