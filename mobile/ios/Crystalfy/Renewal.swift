import CryptoKit
import Foundation

@MainActor
final class Renewal {
    private struct Release: Decodable {
        let version: String
        let made: Int
        let shell: Int
        let sha256: String
    }

    private static let shell = 1
    private static let attempts = 3
    private static let own = Bundle.main.bundleURL.appendingPathComponent("app").standardizedFileURL
    private static let born = Int(Bundle.main.object(forInfoDictionaryKey: "CrystalfyMade") as? String ?? "") ?? 0
    nonisolated private static let home = URL.applicationSupportDirectory.appendingPathComponent("player").standardizedFileURL
    private static let site: URL = {
        #if DEBUG
        if let other = ProcessInfo.processInfo.environment["CRYSTALFY_SITE"].flatMap(URL.init(string:)) { return other }
        #endif
        return URL(string: "https://raw.githubusercontent.com/crystaldiscordCEO/crystaldiscord/gh-pages/play/")!
    }()

    private let memory = UserDefaults.standard
    private var root = own
    private(set) var proven = true

    func begin() -> URL {
        let made = memory.integer(forKey: "player.made")
        let started = memory.integer(forKey: "player.started")
        let fresh = Self.home.appendingPathComponent(String(made))
        let whole = FileManager.default.fileExists(atPath: fresh.appendingPathComponent("index.html").path)
        proven = !(whole && made > Self.born && started < Self.attempts)
        root = proven ? Self.own : fresh
        if !proven { memory.set(started + 1, forKey: "player.started") }
        sweep()
        return root
    }

    func settle() {
        guard !proven else { return }
        proven = true
        memory.set(0, forKey: "player.started")
    }

    func fallBack() -> URL {
        proven = true
        root = Self.own
        return root
    }

    func check() async throws -> [String: Any]? {
        let release = try JSONDecoder().decode(Release.self, from: try await Net.data(Self.site.appendingPathComponent("player.json")))
        guard release.made > max(Self.born, memory.integer(forKey: "player.seen")) else { return nil }
        guard release.shell <= Self.shell else { return ["version": release.version, "file": true] }
        let packed = try await Net.data(Self.site.appendingPathComponent("player.bin"))
        let now = root
        let new = try await Task.detached(priority: .utility) { try Self.unpack(packed, release, beside: now) }.value
        memory.set(release.made, forKey: "player.seen")
        guard new else { return nil }
        memory.set(release.made, forKey: "player.made")
        memory.set(0, forKey: "player.started")
        return ["version": release.version]
    }

    nonisolated private static func unpack(_ packed: Data, _ release: Release, beside now: URL) throws -> Bool {
        guard SHA256.hash(data: packed).map({ String(format: "%02x", $0) }).joined() == release.sha256 else { throw Failure("the new version is damaged") }
        let files = try JSONDecoder().decode([String: Data].self, from: try (packed as NSData).decompressed(using: .zlib) as Data)
        guard files["index.html"] != nil else { throw Failure("the new version is empty") }
        if files.allSatisfy({ (try? Data(contentsOf: now.appendingPathComponent($0.key))) == $0.value }) { return false }
        let disk = FileManager.default
        let draft = home.appendingPathComponent("draft")
        let ready = home.appendingPathComponent(String(release.made))
        try? disk.removeItem(at: draft)
        for (name, data) in files {
            let file = draft.appendingPathComponent(name).standardizedFileURL
            guard file.path.hasPrefix(draft.path + "/") else { throw Failure("wrong file name") }
            try disk.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: file)
        }
        try? disk.removeItem(at: ready)
        try disk.moveItem(at: draft, to: ready)
        return true
    }

    private func sweep() {
        let all = (try? FileManager.default.contentsOfDirectory(at: Self.home, includingPropertiesForKeys: nil)) ?? []
        for folder in all where folder.lastPathComponent != root.lastPathComponent { try? FileManager.default.removeItem(at: folder) }
    }
}
