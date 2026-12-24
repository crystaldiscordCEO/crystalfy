import Foundation
import Network

final class LocalServer {
    static let port: UInt16 = 47653
    static let origin = "http://localhost:\(port)"

    private static let types = [
        "html": "text/html; charset=utf-8",
        "js": "text/javascript; charset=utf-8",
        "css": "text/css; charset=utf-8",
        "txt": "text/plain; charset=utf-8",
        "json": "application/json",
        "svg": "image/svg+xml",
        "png": "image/png",
        "jpg": "image/jpeg",
        "gif": "image/gif",
        "webp": "image/webp",
        "woff2": "font/woff2",
        "m4a": "audio/mp4",
        "mp3": "audio/mpeg"
    ]

    private var root = URL(fileURLWithPath: "/nowhere")
    private let queue = DispatchQueue(label: "crystalfy.server")
    private var listener: NWListener?

    func use(_ folder: URL) {
        queue.sync { root = folder }
    }

    func start(_ ready: @escaping () -> Void = {}) {
        queue.async { self.listen(ready, tries: 20) }
    }

    private func listen(_ ready: @escaping () -> Void, tries: Int) {
        listener?.cancel()
        let options = NWParameters.tcp
        options.allowLocalEndpointReuse = true
        options.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: Self.port)!)
        guard let next = try? NWListener(using: options) else { return }
        listener = next
        next.newConnectionHandler = { [weak self] link in self?.serve(link) }
        next.stateUpdateHandler = { [weak self, weak next] state in
            guard let self, let next, self.listener === next else { return }
            switch state {
            case .ready:
                DispatchQueue.main.async(execute: ready)
            case .failed(let error):
                print("server", error)
                guard tries > 0 else { return }
                self.queue.asyncAfter(deadline: .now() + 0.25) { self.listen(ready, tries: tries - 1) }
            default:
                break
            }
        }
        next.start(queue: queue)
    }

    private func serve(_ link: NWConnection) {
        link.start(queue: queue)
        read(link, Data())
    }

    private func read(_ link: NWConnection, _ before: Data) {
        link.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] part, _, done, error in
            guard let self, let part, error == nil else { link.cancel(); return }
            let data = before + part
            if data.range(of: Data("\r\n\r\n".utf8)) != nil {
                self.answer(link, data)
            } else if done || data.count > 65536 {
                link.cancel()
            } else {
                self.read(link, data)
            }
        }
    }

    private func answer(_ link: NWConnection, _ request: Data) {
        let lines = String(decoding: request, as: UTF8.self).components(separatedBy: "\r\n")
        let line = lines[0].split(separator: " ")
        guard line.count == 3, line[0] == "GET", let path = URLComponents(string: String(line[1]))?.path else {
            send(link, "405 Method Not Allowed", "text/plain", Data())
            return
        }
        let file = root.appendingPathComponent(path == "/" ? "index.html" : path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let body = try? Data(contentsOf: file) else {
            send(link, "404 Not Found", "text/plain", Data())
            return
        }
        let type = Self.types[file.pathExtension] ?? "application/octet-stream"
        if let part = Self.part(of: body.count, lines) {
            send(link, "206 Partial Content", type, body.subdata(in: part), "Content-Range: bytes \(part.lowerBound)-\(part.upperBound - 1)/\(body.count)\r\n")
        } else {
            send(link, "200 OK", type, body)
        }
    }

    private static func part(of size: Int, _ lines: [String]) -> Range<Int>? {
        let name = "range: bytes="
        guard let ask = lines.first(where: { $0.lowercased().hasPrefix(name) }) else { return nil }
        let ends = ask.dropFirst(name.count).split(separator: "-", omittingEmptySubsequences: false)
        guard ends.count == 2, let from = Int(ends[0]) else { return nil }
        let to = min(Int(ends[1]) ?? size - 1, size - 1)
        return from >= 0 && from <= to ? from ..< to + 1 : nil
    }

    private func send(_ link: NWConnection, _ status: String, _ type: String, _ body: Data, _ more: String = "") {
        let head = "HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\n\(more)Accept-Ranges: bytes\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n"
        link.send(content: Data(head.utf8) + body, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in link.cancel() })
    }
}
