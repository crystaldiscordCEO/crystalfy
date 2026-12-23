import XCTest

final class SafariTests: XCTestCase {
  let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
  let files = XCUIApplication(bundleIdentifier: "com.apple.DocumentsApp")
  let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  let folder = "/tmp/shots"

  func shot(_ name: String, _ app: XCUIApplication? = nil) {
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(folder)/\(name).png"))
    if let app { try? app.debugDescription.write(toFile: "\(folder)/\(name).txt", atomically: true, encoding: .utf8) }
  }

  @discardableResult
  func tap(_ app: XCUIApplication, _ names: [String], part: Bool = false, wait: Double = 6) -> Bool {
    let rule = part ? "label CONTAINS[c] %@" : "label ==[c] %@"
    let end = Date().addingTimeInterval(wait)
    while Date() < end {
      for name in names {
        for kind in [app.buttons, app.links, app.cells, app.staticTexts, app.otherElements] {
          let hit = kind.matching(NSPredicate(format: rule, name)).firstMatch
          if hit.exists && hit.isHittable {
            hit.tap()
            print("TAP", name)
            return true
          }
        }
      }
      usleep(400_000)
    }
    print("MISS", names)
    return false
  }

  func open(_ address: String) {
    XCUIDevice.shared.system.open(URL(string: address)!)
    _ = safari.wait(for: .runningForeground, timeout: 30)
  }

  func testDownload() {
    open("https://crystaldiscordceo.github.io/crystaldiscord/music.html")
    sleep(12)
    tap(safari, ["Продолжить", "Continue", "Не сейчас", "Not Now"], wait: 2)
    shot("1-page", safari)
    tap(safari, ["Скачать для iPhone", "Download for iPhone"], part: true, wait: 10)
    sleep(3)
    shot("2-tapped", safari)
    tap(safari, ["Загрузить", "Download"], wait: 6)
    sleep(2)
    shot("3-loading", safari)
    sleep(8)
    shot("4-loaded", safari)

    files.launch()
    sleep(4)
    tap(files, ["Продолжить", "Continue"], wait: 2)
    shot("5-files", files)
    if !tap(files, ["Crystalfy", "Crystalfy.ipa", "Crystalfy, ipa"], part: true, wait: 3) {
      tap(files, ["Обзор", "Browse"], wait: 3)
      sleep(1)
      tap(files, ["На iPhone", "On My iPhone"], part: true, wait: 3)
      sleep(1)
      tap(files, ["Загрузки", "Downloads"], part: true, wait: 3)
      sleep(1)
      shot("6-downloads", files)
      tap(files, ["Crystalfy"], part: true, wait: 4)
    }
    sleep(4)
    shot("7-opened", files)
    shot("8-screen", home)
  }

  func testDirect() {
    open("https://github.com/crystaldiscordCEO/crystalfy/raw/updates/Crystalfy.ipa")
    sleep(5)
    shot("direct-1", safari)
    tap(safari, ["Загрузить", "Download"], wait: 6)
    sleep(8)
    shot("direct-2", safari)
  }
}
