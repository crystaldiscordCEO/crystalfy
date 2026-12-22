import Foundation

enum Net {
    private static let hosts: Set<String> = [
        "api.soundcloud.com",
        "secure.soundcloud.com",
        "soundcloud.com",
        "on.soundcloud.com",
        "open.spotify.com",
        "spotify.link",
        "music.apple.com",
        "api.music.yandex.net",
        "musicbrainz.org",
        "www.youtube.com"
    ]

    private static let session: URLSession = {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
        let setup = URLSessionConfiguration.ephemeral
        setup.timeoutIntervalForRequest = 15
        setup.httpAdditionalHeaders = ["User-Agent": "Crystalfy/\(version) (+https://github.com/crystaldiscordCEO/crystalfy)"]
        return URLSession(configuration: setup)
    }()

    static func fetch(_ args: [String: Any]) async throws -> [String: Any] {
        guard let url = URL(string: args["url"] as? String ?? ""), url.scheme == "https", let host = url.host, hosts.contains(host) else {
            throw Failure("host is not allowed")
        }
        var request = URLRequest(url: url)
        request.httpMethod = args["method"] as? String ?? "GET"
        for (name, value) in args["headers"] as? [String: String] ?? [:] { request.setValue(value, forHTTPHeaderField: name) }
        if let body = args["body"] as? String, !body.isEmpty { request.httpBody = Data(body.utf8) }
        let (data, response) = try await session.data(for: request)
        let answer = response as? HTTPURLResponse
        return [
            "status": answer?.statusCode ?? 0,
            "url": response.url?.absoluteString ?? url.absoluteString,
            "contentType": answer?.value(forHTTPHeaderField: "Content-Type") ?? "",
            "body": String(decoding: data, as: UTF8.self)
        ]
    }

    static func data(_ url: URL) async throws -> Data {
        try await session.data(from: url).0
    }
}

struct Failure: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}
