import AVFoundation
import UIKit

@MainActor
final class Silence: NSObject {
    private static let glance: TimeInterval = 2
    private static let plenty: TimeInterval = 3600
    private static let sure = 8

    private var session: AVAudioSession { .sharedInstance() }
    private var wanted = false
    private var started = false
    private var calm = 0
    private var clock: Timer?
    private var grace = UIBackgroundTaskIdentifier.invalid

    private lazy var player: AVAudioPlayer? = {
        let rate = 8000
        let size = rate * 2
        var data = Data("RIFF".utf8)
        func add<T: FixedWidthInteger>(_ value: T) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        add(UInt32(36 + size))
        data.append(Data("WAVEfmt ".utf8))
        add(UInt32(16))
        add(UInt16(1))
        add(UInt16(1))
        add(UInt32(rate))
        add(UInt32(rate * 2))
        add(UInt16(2))
        add(UInt16(16))
        data.append(Data("data".utf8))
        add(UInt32(size))
        data.append(Data(count: size))
        let made = try? AVAudioPlayer(data: data)
        made?.numberOfLoops = -1
        return made
    }()

    override init() {
        super.init()
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(leave), name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(watch), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(rest), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    func hold(_ on: Bool) {
        wanted = on
        if !on { rest() } else if UIApplication.shared.applicationState == .background { watch() }
    }

    @objc private func leave() {
        guard wanted, grace == .invalid else { return }
        grace = UIApplication.shared.beginBackgroundTask(withName: "music") { [weak self] in self?.letGo() }
    }

    @objc private func watch() {
        guard wanted, clock == nil else { return }
        leave()
        calm = 0
        clock = Timer.scheduledTimer(timeInterval: Self.glance, target: self, selector: #selector(look), userInfo: nil, repeats: true)
    }

    @objc private func look() {
        if started, player?.isPlaying == true { return letGo() }
        guard UIApplication.shared.backgroundTimeRemaining > Self.plenty else { return start() }
        calm += 1
        if calm == Self.sure { letGo() }
    }

    private func start() {
        started = true
        do {
            try session.setCategory(.playback, options: .mixWithOthers)
            player?.play()
        } catch {
            print("audio session", error)
        }
    }

    @objc private func rest() {
        clock?.invalidate()
        clock = nil
        letGo()
        guard started else { return }
        started = false
        player?.stop()
        try? session.setActive(false)
        try? session.setCategory(.playback)
    }

    private func letGo() {
        guard grace != .invalid else { return }
        UIApplication.shared.endBackgroundTask(grace)
        grace = .invalid
    }
}
