import MediaPlayer
import UIKit

@MainActor
final class NowPlaying {
    private let press: (String, Double?) -> Void
    private var artUrl = ""
    private var art: MPMediaItemArtwork?
    private var song: [String: Any] = [:]

    init(press: @escaping (String, Double?) -> Void) {
        self.press = press
        let center = MPRemoteCommandCenter.shared()
        let buttons: [(MPRemoteCommand, String)] = [
            (center.playCommand, "play"),
            (center.pauseCommand, "pause"),
            (center.togglePlayPauseCommand, "toggle"),
            (center.nextTrackCommand, "next"),
            (center.previousTrackCommand, "prev")
        ]
        for (command, name) in buttons {
            command.isEnabled = true
            command.addTarget { _ in
                press(name, nil)
                return .success
            }
        }
        center.changePlaybackPositionCommand.addTarget { event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            press("seek", event.positionTime)
            return .success
        }
    }

    func show(_ next: [String: Any]) {
        song = next
        loadArt(next["art"] as? String ?? "")
        paint()
    }

    private func paint() {
        let playing = song["playing"] as? Bool ?? false
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: song["title"] as? String ?? "",
            MPMediaItemPropertyArtist: song["artist"] as? String ?? "",
            MPMediaItemPropertyPlaybackDuration: song["duration"] as? Double ?? 0,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: song["position"] as? Double ?? 0,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0
        ]
        if let art { info[MPMediaItemPropertyArtwork] = art }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        MPNowPlayingInfoCenter.default().playbackState = playing ? .playing : .paused
    }

    private func loadArt(_ address: String) {
        guard address != artUrl else { return }
        artUrl = address
        art = nil
        guard let url = URL(string: address), url.scheme == "https" else { return }
        Task {
            guard let data = try? await Net.data(url), let image = UIImage(data: data), address == artUrl else { return }
            art = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
            paint()
        }
    }
}
