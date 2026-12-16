import Foundation
import Network

enum LocalWebServerError: Error, LocalizedError {
    case missingRootDirectory(String)
    case listenerFailed(String)
    case startupTimedOut

    var errorDescription: String? {
        switch self {
        case .missingRootDirectory(let path):
            return "Web root directory not found: \(path)"
        case .listenerFailed(let reason):
            return "Local web server failed to start: \(reason)"
        case .startupTimedOut:
            return "Local web server timed out while binding port"
        }
    }
}

final class LocalWebServer: @unchecked Sendable {
    static let preferredPort: UInt16 = 18475

    private let rootDirectory: URL
    private let canonicalRootPath: String
    private let queue = DispatchQueue(label: "org.oraiapp.local-web-server", qos: .userInitiated)
    private var listener: NWListener?
    private var connections: [ObjectIdentifier: NWConnection] = [:]
    private var boundPortValue: UInt16 = 0

    var port: UInt16 {
        queue.sync { boundPortValue }
    }

    var baseURL: URL? {
        let currentPort = port
        guard currentPort > 0 else { return nil }
        return URL(string: "http://127.0.0.1:\(currentPort)")
    }

    init(rootDirectory: URL) throws {
        var isDir: ObjCBool = false
        let canonical = rootDirectory.standardizedFileURL.resolvingSymlinksInPath()
        guard FileManager.default.fileExists(atPath: canonical.path, isDirectory: &isDir), isDir.boolValue else {
            throw LocalWebServerError.missingRootDirectory(canonical.path)
        }
        self.rootDirectory = canonical
        self.canonicalRootPath = canonical.path.hasSuffix("/")
            ? String(canonical.path.dropLast())
            : canonical.path
    }

    deinit {
        stop()
    }

    @discardableResult
    func start(preferredPort: UInt16 = LocalWebServer.preferredPort) throws -> UInt16 {
        stop()

        do {
            let assigned = try startListener(on: preferredPort)
            return assigned
        } catch {
            // Preferred port busy or unavailable - fallback automatically to ephemeral port on 127.0.0.1
            return try startListener(on: nil)
        }
    }

    func stop() {
        queue.sync {
            listener?.stateUpdateHandler = nil
            listener?.newConnectionHandler = nil
            listener?.cancel()
            listener = nil
            boundPortValue = 0

            for connection in connections.values {
                connection.cancel()
            }
            connections.removeAll()
        }
    }

    private func startListener(on port: UInt16?) throws -> UInt16 {
        let parameters = NWParameters.tcp
        let nwPort: NWEndpoint.Port = port.flatMap { NWEndpoint.Port(rawValue: $0) } ?? .any
        parameters.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: nwPort)

        let newListener = try NWListener(using: parameters)
        let semaphore = DispatchSemaphore(value: 0)
        let startupBox = StartupResultBox()

        newListener.newConnectionHandler = { [weak self] connection in
            self?.handleNewConnection(connection)
        }

        newListener.stateUpdateHandler = { [weak self] state in
            switch state {
            case .ready:
                let resolvedPort = newListener.port?.rawValue ?? port ?? 0
                self?.boundPortValue = resolvedPort
                if startupBox.complete(with: .success(resolvedPort)) {
                    semaphore.signal()
                }
            case .failed(let error):
                newListener.cancel()
                if startupBox.complete(with: .failure(LocalWebServerError.listenerFailed(error.localizedDescription))) {
                    semaphore.signal()
                }
            case .cancelled:
                if startupBox.complete(with: .failure(LocalWebServerError.listenerFailed("Listener cancelled"))) {
                    semaphore.signal()
                }
            default:
                break
            }
        }

        queue.sync {
            self.listener = newListener
            newListener.start(queue: self.queue)
        }

        let waitResult = semaphore.wait(timeout: .now() + 3.0)
        if waitResult == .timedOut {
            stop()
            throw LocalWebServerError.startupTimedOut
        }

        switch startupBox.result {
        case .success(let resolvedPort) where resolvedPort > 0:
            return resolvedPort
        case .failure(let error):
            stop()
            throw error
        default:
            stop()
            throw LocalWebServerError.listenerFailed("Unable to determine bound port")
        }
    }

    private func handleNewConnection(_ connection: NWConnection) {
        let identifier = ObjectIdentifier(connection)
        connections[identifier] = connection

        connection.stateUpdateHandler = { [weak self] state in
            switch state {
            case .failed, .cancelled:
                self?.connections.removeValue(forKey: identifier)
            default:
                break
            }
        }

        connection.start(queue: queue)
        receiveRequestData(on: connection, accumulated: Data())
    }

    private func receiveRequestData(on connection: NWConnection, accumulated: Data) {
        let maxHeaderBytes = 65_536
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16_384) { [weak self] content, _, isComplete, error in
            guard let self else {
                connection.cancel()
                return
            }

            if error != nil {
                connection.cancel()
                return
            }

            var buffer = accumulated
            if let content, !content.isEmpty {
                buffer.append(content)
            }

            if buffer.count > maxHeaderBytes {
                self.sendResponse(
                    on: connection,
                    statusCode: 431,
                    reasonPhrase: "Request Header Fields Too Large",
                    contentType: "text/plain; charset=utf-8",
                    body: Data("Request headers too large".utf8),
                    headOnly: false
                )
                return
            }

            let headerSeparator = Data("\r\n\r\n".utf8)
            if buffer.range(of: headerSeparator) != nil {
                self.processHTTPRequest(buffer, on: connection)
                return
            }

            if isComplete {
                if !buffer.isEmpty {
                    self.processHTTPRequest(buffer, on: connection)
                } else {
                    connection.cancel()
                }
                return
            }

            self.receiveRequestData(on: connection, accumulated: buffer)
        }
    }

    private func processHTTPRequest(_ requestData: Data, on connection: NWConnection) {
        guard let requestString = String(data: requestData, encoding: .utf8) ?? String(data: requestData, encoding: .isoLatin1),
              let firstLine = requestString.components(separatedBy: "\r\n").first else {
            sendResponse(
                on: connection,
                statusCode: 400,
                reasonPhrase: "Bad Request",
                contentType: "text/plain; charset=utf-8",
                body: Data("Bad Request".utf8),
                headOnly: false
            )
            return
        }

        let headers = requestString.components(separatedBy: "\r\n").dropFirst()
        let hosts = headers.prefix(while: { !$0.isEmpty }).filter { $0.lowercased().hasPrefix("host:") }
        guard hosts.count == 1, let host = hosts.first,
              host.dropFirst(5).trimmingCharacters(in: .whitespaces) == "127.0.0.1:\(boundPortValue)" else {
            sendResponse(on: connection, statusCode: 400, reasonPhrase: "Bad Request",
                         contentType: "text/plain", body: Data(), headOnly: true)
            return
        }

        let parts = firstLine.split(separator: " ", omittingEmptySubsequences: true)
        guard parts.count >= 2 else {
            sendResponse(
                on: connection,
                statusCode: 400,
                reasonPhrase: "Bad Request",
                contentType: "text/plain; charset=utf-8",
                body: Data("Malformed request line".utf8),
                headOnly: false
            )
            return
        }

        let method = String(parts[0]).uppercased()
        guard method == "GET" || method == "HEAD" else {
            sendResponse(
                on: connection,
                statusCode: 405,
                reasonPhrase: "Method Not Allowed",
                contentType: "text/plain; charset=utf-8",
                body: Data("Method Not Allowed".utf8),
                headOnly: false
            )
            return
        }

        let headOnly = (method == "HEAD")
        let rawTarget = String(parts[1])
        let pathWithoutFragment = rawTarget.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? rawTarget
        let rawPath = pathWithoutFragment.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? pathWithoutFragment

        guard let decodedPath = rawPath.removingPercentEncoding,
              !decodedPath.contains("\0"),
              !decodedPath.contains("\\"),
              decodedPath.hasPrefix("/") else {
            sendResponse(
                on: connection,
                statusCode: 400,
                reasonPhrase: "Bad Request",
                contentType: "text/plain; charset=utf-8",
                body: Data("Invalid request path".utf8),
                headOnly: headOnly
            )
            return
        }

        // Explicitly reject raw path traversal segments before resolving
        let rawSegments = decodedPath.split(separator: "/", omittingEmptySubsequences: true)
        if rawSegments.contains("..") {
            sendResponse(
                on: connection,
                statusCode: 403,
                reasonPhrase: "Forbidden",
                contentType: "text/plain; charset=utf-8",
                body: Data("Forbidden".utf8),
                headOnly: headOnly
            )
            return
        }

        let relativePath = String(decodedPath.dropFirst())
        let candidateURL: URL
        if relativePath.isEmpty {
            candidateURL = rootDirectory.appendingPathComponent("index.html")
        } else {
            candidateURL = rootDirectory.appendingPathComponent(relativePath)
        }

        guard let safeFileURL = resolveSafeFile(candidateURL, originalRelativePath: relativePath) else {
            let statusCode = isInsideRoot(candidateURL) ? 404 : 403
            let reason = statusCode == 403 ? "Forbidden" : "Not Found"
            sendResponse(
                on: connection,
                statusCode: statusCode,
                reasonPhrase: reason,
                contentType: "text/plain; charset=utf-8",
                body: Data(reason.utf8),
                headOnly: headOnly
            )
            return
        }

        do {
            let fileData = try Data(contentsOf: safeFileURL)
            let mimeType = Self.mimeType(for: safeFileURL.pathExtension)
            sendResponse(
                on: connection,
                statusCode: 200,
                reasonPhrase: "OK",
                contentType: mimeType,
                body: fileData,
                headOnly: headOnly
            )
        } catch {
            sendResponse(
                on: connection,
                statusCode: 500,
                reasonPhrase: "Internal Server Error",
                contentType: "text/plain; charset=utf-8",
                body: Data("Internal Server Error".utf8),
                headOnly: headOnly
            )
        }
    }

    private func isInsideRoot(_ url: URL) -> Bool {
        let canonical = url.standardizedFileURL.resolvingSymlinksInPath().path
        return canonical == canonicalRootPath || canonical.hasPrefix(canonicalRootPath + "/")
    }

    private func resolveSafeFile(_ candidateURL: URL, originalRelativePath: String) -> URL? {
        guard isInsideRoot(candidateURL) else {
            return nil
        }

        let canonicalCandidate = candidateURL.standardizedFileURL.resolvingSymlinksInPath()
        var isDir: ObjCBool = false

        if FileManager.default.fileExists(atPath: canonicalCandidate.path, isDirectory: &isDir) {
            if isDir.boolValue {
                let nestedIndex = canonicalCandidate.appendingPathComponent("index.html").standardizedFileURL.resolvingSymlinksInPath()
                var nestedDir: ObjCBool = false
                if isInsideRoot(nestedIndex),
                   FileManager.default.fileExists(atPath: nestedIndex.path, isDirectory: &nestedDir),
                   !nestedDir.boolValue {
                    return nestedIndex
                }
            } else {
                return canonicalCandidate
            }
        }

        // SPA fallback to index.html for extensionless client-side routes
        let requestedExtension = URL(fileURLWithPath: originalRelativePath).pathExtension
        if requestedExtension.isEmpty {
            let fallbackIndex = rootDirectory.appendingPathComponent("index.html").standardizedFileURL.resolvingSymlinksInPath()
            var fallbackDir: ObjCBool = false
            if isInsideRoot(fallbackIndex),
               FileManager.default.fileExists(atPath: fallbackIndex.path, isDirectory: &fallbackDir),
               !fallbackDir.boolValue {
                return fallbackIndex
            }
        }

        return nil
    }

    private func sendResponse(
        on connection: NWConnection,
        statusCode: Int,
        reasonPhrase: String,
        contentType: String,
        body: Data,
        headOnly: Bool
    ) {
        let headerString = [
            "HTTP/1.1 \(statusCode) \(reasonPhrase)",
            "Content-Type: \(contentType)",
            "Content-Length: \(body.count)",
            "Cache-Control: no-cache",
            "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com https://services.swpc.noaa.gov; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            "Referrer-Policy: no-referrer",
            "Cross-Origin-Resource-Policy: same-origin",
            "X-Content-Type-Options: nosniff",
            "Connection: close",
            "",
            ""
        ].joined(separator: "\r\n")

        var payload = Data(headerString.utf8)
        if !headOnly {
            payload.append(body)
        }

        connection.send(content: payload, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }

    private static func mimeType(for pathExtension: String) -> String {
        switch pathExtension.lowercased() {
        case "html", "htm":
            return "text/html; charset=utf-8"
        case "js", "mjs":
            return "application/javascript; charset=utf-8"
        case "css":
            return "text/css; charset=utf-8"
        case "svg":
            return "image/svg+xml"
        case "png":
            return "image/png"
        case "jpg", "jpeg":
            return "image/jpeg"
        case "webp":
            return "image/webp"
        case "ico":
            return "image/x-icon"
        case "json":
            return "application/json; charset=utf-8"
        case "woff2":
            return "font/woff2"
        case "woff":
            return "font/woff"
        case "ttf":
            return "font/ttf"
        case "wasm":
            return "application/wasm"
        case "mp3":
            return "audio/mpeg"
        case "wav":
            return "audio/wav"
        case "ogg":
            return "audio/ogg"
        case "txt":
            return "text/plain; charset=utf-8"
        default:
            return "application/octet-stream"
        }
    }
}

private final class StartupResultBox: @unchecked Sendable {
    private let lock = NSLock()
    private var completed = false
    private(set) var result: Result<UInt16, Error>?

    func complete(with value: Result<UInt16, Error>) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard !completed else { return false }
        completed = true
        result = value
        return true
    }
}
