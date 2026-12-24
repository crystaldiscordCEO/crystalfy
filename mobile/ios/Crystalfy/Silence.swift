import AVFoundation
import UIKit

@MainActor
final class Silence {
    private let sound = Sound()
    private var sounding = false
    private var grace = UIBackgroundTaskIdentifier.invalid

    func hold(_ on: Bool) {
        guard on else {
            sounding = false
            return sound.stop()
        }
        if !sounding, grace == .invalid {
            grace = UIApplication.shared.beginBackgroundTask(withName: "music") { [weak self] in self?.letGo() }
        }
        sound.play { [weak self] playing in
            self?.sounding = playing
            self?.letGo()
        }
    }

    private func letGo() {
        guard grace != .invalid else { return }
        UIApplication.shared.endBackgroundTask(grace)
        grace = .invalid
    }
}

private final class Sound: @unchecked Sendable {
    private static let second: Data = {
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
        return data
    }()

    private let line = DispatchQueue(label: "app.crystalfy.silence", qos: .userInitiated)
    private var player: AVAudioPlayer?

    func play(_ done: @escaping @MainActor (Bool) -> Void) {
        line.async { [self] in
            if player?.isPlaying != true { start() }
            let playing = player?.isPlaying == true
            Task { @MainActor in done(playing) }
        }
    }

    func stop() {
        line.async { [self] in
            guard let old = player else { return }
            player = nil
            old.stop()
            try? AVAudioSession.sharedInstance().setActive(false)
        }
    }

    private func start() {
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
            let fresh = try AVAudioPlayer(data: Self.second)
            fresh.numberOfLoops = -1
            fresh.play()
            player = fresh
        } catch {
            print("audio session", error)
        }
    }
}
