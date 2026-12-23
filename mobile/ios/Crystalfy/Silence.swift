import AVFoundation

final class Silence {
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

    func hold(_ on: Bool) {
        if on { player?.play() } else { player?.pause() }
    }
}
