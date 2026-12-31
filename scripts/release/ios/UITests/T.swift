import CoreLocation
import XCTest

/// Drives the installed NomSpin app in the simulator with real taps, against the real website and services.
/// Emoji and Chinese show as "?" boxes here: a simulator font fault, fine on a real iPhone.
final class T: XCTestCase {
  let a = XCUIApplication(bundleIdentifier: "com.where2eat.roulette")
  let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  override func setUp() { continueAfterFailure = true }
  func check(_ name: String, _ ok: Bool) { print("SMOKE \(ok ? "PASS" : "FAIL") \(name)"); if !ok { shot("failed-" + name.prefix(20).replacingOccurrences(of: "/", with: "-")); XCTFail(name) } }
  func shot(_ n: String) {
    let dir = ProcessInfo.processInfo.environment["SHOTS"] ?? NSTemporaryDirectory()
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir + "/ios-" + n + ".png"))
  }
  func find(_ q: XCUIElementQuery, _ s: String) -> XCUIElement { q.matching(NSPredicate(format: "label CONTAINS[c] %@", s)).firstMatch }
  /// Buttons, including the on/off ones (stars, Nearby/Favorites), which iOS lists as another type.
  var buttons: XCUIElementQuery {
    let kinds: [XCUIElement.ElementType] = [.button, .toggle, .switch]
    return a.descendants(matching: .any).matching(NSPredicate(format: "elementType IN %@", kinds.map { $0.rawValue }))
  }
  func text(_ s: String, _ wait: TimeInterval = 10) -> Bool { find(a.staticTexts, s).waitForExistence(timeout: wait) }
  func tap(_ s: String, _ wait: TimeInterval = 8) -> Bool {
    let b = find(buttons, s)
    guard b.waitForExistence(timeout: wait) else { return false }
    for _ in 0..<6 { if b.isHittable { b.tap(); return true }; a.swipeUp(velocity: .slow) }
    return false
  }
  func launch(_ lang: String = "en-US") { a.terminate(); a.launchArguments = ["-AppleLanguages", "(\(lang))"]; a.launch() }
  /// Answers the iPhone's own location question, whichever language the simulator uses.
  func location(allow: Bool) -> Bool {
    let alert = sb.alerts.firstMatch
    guard alert.waitForExistence(timeout: 15) else { return false }
    let words = allow ? ["While Using", "使用App时", "使用 App 时"] : ["Don’t Allow", "不允许"]
    for w in words { let b = find(alert.buttons, w); if b.exists { b.tap(); return true } }
    return false
  }
  var stars: XCUIElementQuery { buttons.matching(NSPredicate(format: "label BEGINSWITH 'Favorite: ' OR label BEGINSWITH '收藏 '")) }
  func spin(_ button: String = "SPIN", _ result: String = "Tonight's pick") -> Bool { a.swipeDown(velocity: .fast); return tap(button) && text(result, 15) }
  func closeShareSheet() {
    // Swiped away like a person does: a tap above it does not always close it, and then it swallows the next tap.
    let sheet = a.otherElements["ActivityListView"]
    for _ in 0..<4 {
      sleep(1); if sheet.exists { sheet.swipeDown(velocity: .fast) }
      if sheet.waitForNonExistence(timeout: 3) { return }
    }
    check("share sheet closes", false)
  }
  func sheet() -> Bool { a.otherElements["ActivityListView"].waitForExistence(timeout: 12) }

  // Runs in alphabetical order. A: fresh install, location refused.
  func testALocationRefused() {
    launch()
    check("asks for location", location(allow: false))
    check("location refused: says it uses a demo location", text("demo location", 15))
    check("location refused: the wheel still has places", stars.firstMatch.waitForExistence(timeout: 40)); shot("1-refused")
  }
  func testBMain() {
    a.resetAuthorizationStatus(for: .location)
    launch()
    check("asks again after a reset, allowed", location(allow: true))
    let listed = stars.element(boundBy: 3).waitForExistence(timeout: 40)
    check("lists real places nearby", listed); shot("2-home")
    guard listed else { return }
    check("no demo or backup warning", !find(a.staticTexts, "demo").exists)
    let settings = a.buttons["Settings"].firstMatch
    check("header is clear of the status bar", settings.exists && settings.frame.minY > 50)
    check("Google map with pins is in the app", find(a.buttons, "1. ").waitForExistence(timeout: 15))
    let n = stars.count
    check("fewer places with the − button at the top", tap("Fewer places")); sleep(1)
    check("the wheel has one place less", stars.count == n - 1)
    let first = stars.element(boundBy: 0).label // after −, which may take any place off
    stars.element(boundBy: 0).tap(); stars.element(boundBy: 1).tap()
    check("star saves favorites", find(buttons, "Favorites (2)").waitForExistence(timeout: 5))

    check("add a place opens", tap("Add a place") && a.textFields.firstMatch.waitForExistence(timeout: 5))
    a.textFields.firstMatch.tap(); a.typeText("Smoke Noodles"); shot("3-add")
    let add = a.buttons["Add"].firstMatch
    check("Add button can be reached with the keyboard open", add.exists && add.isHittable)
    a.typeText("\n")
    check("added place is on the list", text("Smoke Noodles", 5) && find(buttons, "Favorites (3)").exists)

    a.swipeDown(velocity: .fast)
    check("favorites wheel opens", tap("Favorites (3)")); sleep(1)
    check("favorites wheel holds the saved places", stars.count == 3 && find(buttons, first).exists); shot("4-favorites")
    check("spin picks a favorite", spin()); sleep(1); shot("5-winner")
    let map = find(a.links, "Open in Google Maps")
    check("winner pops up fully on screen", map.exists && map.isHittable && a.buttons["Close"].firstMatch.isHittable)
    check("winner can open Google Maps", find(a.links, "Open in Google Maps").exists)
    check("share opens with the picture", { let b = a.buttons["📤 Share"].firstMatch; guard b.waitForExistence(timeout: 5) else { return false }; b.tap(); return true }() && find(a.buttons, "Send picture").waitForExistence(timeout: 8)); sleep(1); shot("6-share")
    check("picture opens the iPhone share sheet", tap("Send picture") && sheet()); sleep(1); shot("7-sheet")
    closeShareSheet()
    check("text opens the iPhone share sheet", tap("Send as text") && sheet())
    closeShareSheet()

    launch()
    check("group veto starts", tap("Group veto") && text("Person 1 of 4", 5)); sleep(1); shot("10-veto")
    check("a veto takes a place off and passes the turn on", tap("Veto ") && text("Person 2 of 4", 5))
    check("veto can be stopped", tap("Stop") && text("1 vetoed", 5))
    check("share this list opens with its QR code", { a.swipeDown(velocity: .fast); return tap("Favorites (3)") && tap("Share this list") && a.images.firstMatch.waitForExistence(timeout: 5) }()); sleep(1); shot("11-share-list")
    check("the list link opens the iPhone share sheet", tap("Send link") && sheet())
    closeShareSheet()
    let code = Data("[[\"g:smoke1\",\"Shared Smoke Cafe\"]]".utf8).base64EncodedString().replacingOccurrences(of: "=", with: "")
    a.open(URL(string: "nomspin://open#list=" + code)!)
    check("a shared list opens in the app", text("1 place shared with you", 10) && text("Shared Smoke Cafe", 3)); shot("12-received")
    check("shared places are added", tap("Add to my favorites") && find(buttons, "Favorites (4)").waitForExistence(timeout: 5))
    a.terminate(); a.open(URL(string: "nomspin://open#list=" + code)!)
    check("a shared list also opens when the app was closed", text("Shared Smoke Cafe", 15) && (tap("取消", 2) || tap("Cancel", 2))) // in the phone's own language

    launch()
    check("same spot again: the list is there at once", stars.firstMatch.waitForExistence(timeout: 4) && text("List saved", 3))
    check("favorites are still there after closing the app", find(buttons, "Favorites (4)").waitForExistence(timeout: 20))
    // Bishan, 8 km away: the settings count for favorites too.
    XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: 1.3508, longitude: 103.8485))
    launch(); sleep(4)
    check("moved away: favorites there are left out, and it says so", tap("Favorites (1)", 20) && text("1 of your 4 favorites", 5) && find(a.descendants(matching: .any), "left out by your settings").waitForExistence(timeout: 20)); shot("13-moved")
    check("moved away: the added and shared places' rules hold", stars.count >= 1 && !find(buttons, first).exists)
    XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: 1.2834, longitude: 103.8607))
    launch(); sleep(4)
    check("back again: the favorites are on the wheel", tap("Favorites (4)", 20) && find(buttons, first).waitForExistence(timeout: 20))
    check("settings open", tap("Settings") && text("Spin Settings") && a.buttons["Save"].firstMatch.isHittable); shot("8-settings")
  }
  // Run on its own by ios.sh, on a copy of the app that can't reach Google: everything has to come from Apple Maps.
  func testDGoogleDown() {
    launch()
    check("Google down: says the places come from Apple Maps", text("come from Apple Maps", 40)); shot("14-apple")
    check("Google down: the wheel has places", stars.count > 9)
    check("Google down: no demo places", !find(a.staticTexts, "demo").exists)
    check("Google down: all wheel sizes work, so there are plenty of places", { for _ in 0..<14 { if !tap("More places", 3) { return false } }; return stars.count == 30 }())
    check("Google down: spin works", spin()); sleep(1); shot("15-apple-winner")
    check("Google down: the winner opens in Apple Maps", find(a.links, "Open in Apple Maps").exists)
    check("Google down: winner window closes", { let b = a.buttons["Close"].firstMatch; b.tap(); return b.waitForNonExistence(timeout: 5) }())
    let pin = a.buttons.matching(NSPredicate(format: "label MATCHES '[0-9]+\\\\. .+'"))
    check("Google down: Apple map shows with numbered pins", pin.firstMatch.waitForExistence(timeout: 20) && pin.count == 30)
    a.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.42)).press(forDuration: 0.05, thenDragTo: a.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08))); sleep(1)
    // Zoomed in, the winner is in the middle and the other pins are further apart.
    let spread = { () -> CGFloat in let x = pin.allElementsBoundByIndex.map { $0.frame.midX }; return (x.max() ?? 0) - (x.min() ?? 0) }
    let before = spread()
    check("Google down: zooming in works", { guard tap("Zoom in") else { return false }; for _ in 0..<10 { sleep(1); if spread() > before * 1.5 { return true } }; print("spread \(before) -> \(spread())"); return false }()); shot("16-apple-map")
    let inside = pin.allElementsBoundByIndex.max { $0.frame.width < $1.frame.width } // the winner: biggest, on top and in the middle
    check("Google down: a pin shows the place", { guard let inside else { return false }; inside.tap(); return find(a.links, "Open in Apple Maps").waitForExistence(timeout: 5) }()); shot("17-apple-pin")
    a.terminate(); launch()
    check("Google down: it isn't kept, so Google is tried again next time", text("come from Apple Maps", 40) && !find(a.staticTexts, "List saved").exists)
  }
  func testCChinese() {
    launch("zh-Hans")
    check("an iPhone in Chinese gets the Chinese app", find(a.buttons, "开转").waitForExistence(timeout: 20))
    check("Chinese: lists real places", stars.firstMatch.waitForExistence(timeout: 40)); check("Chinese: winner shown", spin("开转", "今晚就吃这家")); shot("9-chinese")
  }
}
