//! Client HTTP(S) minimal pour les connexions OAuth et les serveurs MCP à distance.
//!
//! Windows : WinHTTP (proxy et certificats du PC). macOS et Linux : `/usr/bin/curl`. Aucune autre
//! dépendance. Seules les adresses `https://` sont appelées, sauf les adresses de test sur ce
//! PC (`http://127.0.0.1`, `http://localhost`, `http://[::1]`). Les redirections ne sont pas
//! suivies par `request` (seul `get` les suit, jusqu'à 5).

use std::io::Read;
use std::time::Duration;

/// Réponse HTTP : code, en-têtes (noms en minuscules) et corps lisible au fil de l'eau.
pub struct Reply {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Box<dyn Read + Send>,
}

/// Adresse locale de test : `http://127.0.0.1[:port]`, `http://localhost[:port]`, `http://[::1][:port]`.
fn allowed_loopback(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') {
        return false;
    }
    let host = if let Some(inner) = authority.strip_prefix('[') {
        inner.split(']').next().unwrap_or("")
    } else {
        authority.split(':').next().unwrap_or("")
    };
    matches!(host.to_ascii_lowercase().as_str(), "127.0.0.1" | "localhost" | "::1")
}

fn check_url(url: &str) -> Result<(), String> {
    if url.starts_with("https://") || allowed_loopback(url) {
        Ok(())
    } else {
        Err("refused address: only https:// addresses are allowed".into())
    }
}

fn is_loopback(url: &str) -> bool {
    url.starts_with("http://")
}

/// Découpe une adresse `https://hôte[:port][/chemin]` (ou http local) en hôte, port, chemin et TLS.
fn parts(url: &str) -> Result<(String, u16, String, bool), String> {
    let (secure, rest, default_port) = if let Some(rest) = url.strip_prefix("https://") {
        (true, rest, 443u16)
    } else if let Some(rest) = url.strip_prefix("http://") {
        (false, rest, 80u16)
    } else {
        return Err("refused address: only https:// addresses are allowed".into());
    };
    let (authority, tail) = match rest.find(['/', '?', '#']) {
        Some(cut) => (&rest[..cut], &rest[cut..]),
        None => (rest, ""),
    };
    if authority.is_empty() || authority.contains('@') {
        return Err("invalid address".into());
    }
    let (host, port) = if let Some(inner) = authority.strip_prefix('[') {
        let Some((host, after)) = inner.split_once(']') else {
            return Err("invalid address".into());
        };
        let port = match after.strip_prefix(':') {
            Some(p) => p.parse::<u16>().map_err(|_| "invalid port".to_owned())?,
            None => default_port,
        };
        (host.to_owned(), port)
    } else if let Some((host, port)) = authority.rsplit_once(':') {
        (
            host.to_owned(),
            port.parse::<u16>().map_err(|_| "invalid port".to_owned())?,
        )
    } else {
        (authority.to_owned(), default_port)
    };
    if host.is_empty() {
        return Err("invalid address".into());
    }
    let path = if tail.is_empty() {
        "/".to_owned()
    } else if tail.starts_with('?') || tail.starts_with('#') {
        format!("/{}", tail.split('#').next().unwrap_or(tail))
    } else {
        tail.split('#').next().unwrap_or(tail).to_owned()
    };
    Ok((host, port, path, secure))
}

/// Première valeur d'un en-tête (nom en minuscules).
pub fn header<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_str())
}

/// Requête HTTP(S). `method` vaut `"POST"` ou `"GET"` ; `body` est envoyé pour un POST.
/// Ne suit pas les redirections. `timeout` est le budget total.
pub fn request(
    method: &str,
    url: &str,
    headers: &[(String, String)],
    body: Option<&[u8]>,
    timeout: Duration,
) -> Result<Reply, String> {
    #[cfg(windows)]
    {
        check_url(url)?;
        let (host, port, path, secure) = parts(url)?;
        let timeout_ms = (timeout.as_millis().min(i32::MAX as u128) as i32).max(1_000);
        let reply = win::open(&host, port, &path, secure, method, headers, body, timeout_ms, url)?;
        let status = reply.status;
        let headers = reply.headers.clone();
        Ok(Reply {
            status,
            headers,
            body: Box::new(reply),
        })
    }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        curl::request(method, url, headers, body, timeout)
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = (method, url, headers, body, timeout);
        Err("unsupported platform".into())
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Networking::WinHttp::*;

    struct Handle(*mut core::ffi::c_void);

    impl Handle {
        fn new(ptr: *mut core::ffi::c_void, what: &str) -> Result<Self, String> {
            if ptr.is_null() {
                Err(format!("network error: {what} ({})", windows::core::Error::from_thread()))
            } else {
                Ok(Self(ptr))
            }
        }
    }

    impl Drop for Handle {
        fn drop(&mut self) {
            let _ = unsafe { WinHttpCloseHandle(self.0) };
        }
    }

    pub(super) fn error_text(error: &windows::core::Error, step: &str) -> String {
        let code = (error.code().0 as u32) & 0xffff;
        if code == 12_002 {
            format!("timeout: {step}")
        } else {
            format!("network error: {step} ({error})")
        }
    }

    pub(super) struct WinReply {
        request: Handle,
        _connection: Handle,
        _session: Handle,
        pub(super) status: u16,
        pub(super) headers: Vec<(String, String)>,
        done: bool,
    }

    // WinHTTP handles are usable from another thread as long as calls are serialized; the body
    // reader is only used by the thread that made the request.
    unsafe impl Send for WinReply {}

    impl Read for WinReply {
        fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
            if self.done || out.is_empty() {
                return Ok(0);
            }
            let mut read = 0u32;
            let want = out.len().min(u32::MAX as usize) as u32;
            match unsafe {
                WinHttpReadData(
                    self.request.0,
                    out.as_mut_ptr() as *mut core::ffi::c_void,
                    want,
                    &mut read,
                )
            } {
                Ok(()) => {
                    if read == 0 {
                        self.done = true;
                    }
                    Ok(read as usize)
                }
                Err(error) => {
                    self.done = true;
                    Err(std::io::Error::new(
                        std::io::ErrorKind::Other,
                        error_text(&error, "reading the answer"),
                    ))
                }
            }
        }
    }

    fn parse_headers(raw: &str) -> Vec<(String, String)> {
        let mut headers = Vec::new();
        for line in raw.replace("\r\n", "\n").split('\n').skip(1) {
            if let Some((name, value)) = line.split_once(':') {
                let name = name.trim().to_ascii_lowercase();
                if !name.is_empty() {
                    headers.push((name, value.trim().to_owned()));
                }
            }
        }
        headers
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn open(
        host: &str,
        port: u16,
        path: &str,
        secure: bool,
        method: &str,
        headers: &[(String, String)],
        body: Option<&[u8]>,
        timeout_ms: i32,
        url: &str,
    ) -> Result<WinReply, String> {
        let none = PCWSTR::null();
        let text = |e: windows::core::Error, step: &str| error_text(&e, step);
        unsafe {
            let access = if is_loopback(url) {
                WINHTTP_ACCESS_TYPE_NO_PROXY
            } else {
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY
            };
            // L'agent de WinHTTP est posé une seule fois, à l'ouverture : un en-tête
            // `user-agent` de la demande le remplace (sinon WinHTTP en envoie deux).
            let agent = headers
                .iter()
                .find(|(key, _)| key.eq_ignore_ascii_case("user-agent"))
                .map(|(_, value)| value.as_str())
                .unwrap_or("FS Plus");
            let session = Handle::new(
                WinHttpOpen(&HSTRING::from(agent), access, none, none, 0),
                "opening WinHTTP",
            )?;
            WinHttpSetTimeouts(session.0, 10_000, 10_000, 10_000, timeout_ms)
                .map_err(|e| text(e, "setting timeouts"))?;
            let connection = Handle::new(
                WinHttpConnect(session.0, &HSTRING::from(host), port, 0),
                "connecting",
            )?;
            let verb = HSTRING::from(method);
            let object = HSTRING::from(path);
            let flags = if secure {
                WINHTTP_FLAG_SECURE
            } else {
                WINHTTP_OPEN_REQUEST_FLAGS(0)
            };
            let request = Handle::new(
                WinHttpOpenRequest(
                    connection.0,
                    &verb,
                    &object,
                    none,
                    none,
                    std::ptr::null(),
                    flags,
                ),
                "creating the request",
            )?;
            let mut head = String::new();
            for (key, value) in headers {
                if key.eq_ignore_ascii_case("user-agent") {
                    continue;
                }
                head.push_str(key);
                head.push_str(": ");
                head.push_str(value);
                head.push_str("\r\n");
            }
            let wide: Vec<u16> = head.encode_utf16().collect();
            let given = if wide.is_empty() {
                None
            } else {
                Some(wide.as_slice())
            };
            let length = body.map(|b| b.len() as u32).unwrap_or(0);
            let payload = body.map(|b| b.as_ptr() as *const core::ffi::c_void);
            WinHttpSendRequest(request.0, given, payload, length, length, 0)
                .map_err(|e| text(e, "sending the request"))?;
            WinHttpReceiveResponse(request.0, std::ptr::null_mut())
                .map_err(|e| text(e, "waiting for the answer"))?;
            let mut code = 0u32;
            let mut size = 4u32;
            WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                none,
                Some(&mut code as *mut _ as *mut core::ffi::c_void),
                &mut size,
                std::ptr::null_mut(),
            )
            .map_err(|e| text(e, "reading the status"))?;
            let mut raw_size = 0u32;
            let _ = WinHttpQueryHeaders::<PCWSTR>(
                request.0,
                WINHTTP_QUERY_RAW_HEADERS_CRLF,
                none,
                None,
                &mut raw_size,
                std::ptr::null_mut(),
            );
            let mut headers_out = Vec::new();
            if raw_size > 0 {
                let mut buffer = vec![0u16; (raw_size as usize / 2) + 2];
                let mut bytes = (buffer.len() * 2) as u32;
                if WinHttpQueryHeaders(
                    request.0,
                    WINHTTP_QUERY_RAW_HEADERS_CRLF,
                    none,
                    Some(buffer.as_mut_ptr() as *mut core::ffi::c_void),
                    &mut bytes,
                    std::ptr::null_mut(),
                )
                .is_ok()
                {
                    let chars = (bytes as usize / 2).min(buffer.len());
                    let raw = String::from_utf16_lossy(&buffer[..chars]);
                    headers_out = parse_headers(&raw);
                }
            }
            Ok(WinReply {
                request,
                _connection: connection,
                _session: session,
                status: code as u16,
                headers: headers_out,
                done: false,
            })
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod curl {
    use super::*;
    use std::io::Write;
    use std::path::PathBuf;
    use std::process::{Child, ChildStdout, Command, Stdio};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_file(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!(
            "fsplus-net-{tag}-{}-{nanos}.tmp",
            std::process::id()
        ))
    }

    fn write_temp(path: &PathBuf, data: &[u8]) -> std::io::Result<()> {
        use std::os::unix::fs::OpenOptionsExt;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(path)?;
        file.write_all(data).inspect_err(|_| {
            let _ = std::fs::remove_file(path);
        })
    }

    struct CurlBody {
        child: Child,
        out: ChildStdout,
        buffered: Vec<u8>,
        pos: usize,
        files: Vec<PathBuf>,
        done: bool,
    }

    impl Read for CurlBody {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            if self.done || buf.is_empty() {
                return Ok(0);
            }
            if self.pos < self.buffered.len() {
                let take = (self.buffered.len() - self.pos).min(buf.len());
                buf[..take].copy_from_slice(&self.buffered[self.pos..self.pos + take]);
                self.pos += take;
                return Ok(take);
            }
            match self.out.read(buf) {
                Ok(0) => {
                    self.done = true;
                    Ok(0)
                }
                Ok(n) => Ok(n),
                Err(e) => {
                    self.done = true;
                    Err(e)
                }
            }
        }
    }

    impl Drop for CurlBody {
        fn drop(&mut self) {
            let _ = self.child.kill();
            let _ = self.child.wait();
            for file in &self.files {
                let _ = std::fs::remove_file(file);
            }
        }
    }

    fn cleanup(files: &[PathBuf]) {
        for file in files {
            let _ = std::fs::remove_file(file);
        }
    }

    pub(super) fn request(
        method: &str,
        url: &str,
        headers: &[(String, String)],
        body: Option<&[u8]>,
        timeout: Duration,
    ) -> Result<Reply, String> {
        check_url(url)?;
        let mut files: Vec<PathBuf> = Vec::new();
        let mut config = String::new();
        for (key, value) in headers {
            let clean = format!("{key}: {value}")
                .replace('\\', "\\\\")
                .replace('"', "\\\"");
            config.push_str(&format!("header = \"{clean}\"\n"));
        }
        let cfg = temp_file("cfg");
        if let Err(e) = write_temp(&cfg, config.as_bytes()) {
            return Err(format!("network error: curl config: {e}"));
        }
        files.push(cfg.clone());
        let mut command = Command::new("/usr/bin/curl");
        #[cfg(target_os = "linux")]
        {
            command.arg("-q"); // Ignorer la configuration curl personnelle.
            if is_loopback(url) {
                command.args(["--noproxy", "*"]);
            }
        }
        let secs = timeout.as_secs().max(1).to_string();
        command
            .args(["-sS", "-N", "--http1.1", "-i", "-A", "FS-Plus", "--max-time", &secs])
            .arg("-K")
            .arg(&cfg)
            .arg("-X")
            .arg(method);
        if let Some(bytes) = body {
            let data = temp_file("body");
            if let Err(e) = write_temp(&data, bytes) {
                cleanup(&files);
                return Err(format!("network error: curl body: {e}"));
            }
            files.push(data.clone());
            command.arg("--data-binary").arg(format!("@{}", data.display()));
        }
        command
            .arg(url)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(e) => {
                cleanup(&files);
                return Err(format!("network error: curl: {e}"));
            }
        };
        let Some(mut out) = child.stdout.take() else {
            let _ = child.kill();
            cleanup(&files);
            return Err("network error: curl has no output".into());
        };
        let mut head = Vec::new();
        let mut byte = [0u8; 1];
        loop {
            match out.read(&mut byte) {
                Ok(0) => break,
                Ok(_) => {
                    head.push(byte[0]);
                    if head.ends_with(b"\r\n\r\n") || head.ends_with(b"\n\n") || head.len() > 65_536 {
                        break;
                    }
                }
                Err(e) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    cleanup(&files);
                    return Err(format!("network error: curl: {e}"));
                }
            }
        }
        let text = String::from_utf8_lossy(&head).replace("\r\n", "\n");
        let mut lines = text.split('\n');
        let status_line = lines.next().unwrap_or("");
        let status = status_line
            .split_whitespace()
            .nth(1)
            .and_then(|code| code.parse::<u16>().ok());
        let Some(status) = status else {
            let _ = child.kill();
            let code = child.wait().ok().and_then(|s| s.code());
            cleanup(&files);
            if code == Some(28) {
                return Err("timeout: curl".into());
            }
            return Err("network error: curl gave no HTTP answer".into());
        };
        let mut list = Vec::new();
        for line in lines {
            if let Some((name, value)) = line.split_once(':') {
                let name = name.trim().to_ascii_lowercase();
                if !name.is_empty() {
                    list.push((name, value.trim().to_owned()));
                }
            }
        }
        let body = Box::new(CurlBody {
            child,
            out,
            buffered: Vec::new(),
            pos: 0,
            files,
            done: false,
        });
        Ok(Reply {
            status,
            headers: list,
            body,
        })
    }
}

fn resolve_location(current: &str, location: &str) -> Result<String, String> {
    let location = location.trim();
    if location.starts_with("https://") || location.starts_with("http://") {
        return Ok(location.to_owned());
    }
    let Some((scheme, rest)) = current.split_once("://") else {
        return Err("network error: bad redirect".into());
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if location.starts_with('/') && !authority.is_empty() {
        Ok(format!("{scheme}://{authority}{location}"))
    } else {
        Err("network error: redirect refused".into())
    }
}

/// GET avec suivi des redirections (jusqu'à 5), corps lu jusqu'à `max` octets.
/// Réponse : code HTTP, en-têtes (noms en minuscules) et corps.
pub fn get(
    url: &str,
    headers: &[(String, String)],
    timeout: Duration,
    max: usize,
) -> Result<(u16, Vec<(String, String)>, Vec<u8>), String> {
    let mut current = url.to_owned();
    for _ in 0..6 {
        let reply = request("GET", &current, headers, None, timeout)?;
        if matches!(reply.status, 301 | 302 | 303 | 307 | 308) {
            let location = header(&reply.headers, "location").unwrap_or("").to_owned();
            if location.is_empty() {
                return Err(format!("network error: redirect without address ({})", reply.status));
            }
            let next = resolve_location(&current, &location)?;
            check_url(&next)?;
            current = next;
            continue;
        }
        let mut data = Vec::new();
        let mut limited = reply.body.take(max as u64 + 1);
        limited
            .read_to_end(&mut data)
            .map_err(|e| format!("network error: {e}"))?;
        if data.len() > max {
            return Err("network error: answer too large".into());
        }
        return Ok((reply.status, reply.headers, data));
    }
    Err("network error: too many redirects".into())
}

/// Lire tout le corps d'une réponse (limité à `max` octets).
pub fn read_all(reply: Reply, max: usize) -> Result<Vec<u8>, String> {
    let mut data = Vec::new();
    let mut limited = reply.body.take(max as u64 + 1);
    limited
        .read_to_end(&mut data)
        .map_err(|e| {
            let text = e.to_string();
            if text.contains("timeout") {
                "timeout: reading the answer".to_owned()
            } else {
                format!("network error: {text}")
            }
        })?;
    if data.len() > max {
        return Err("network error: answer too large".into());
    }
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_addresses() {
        let (host, port, path, secure) = parts("https://mcp.canva.com/mcp").unwrap();
        assert_eq!((host.as_str(), port, path.as_str(), secure), ("mcp.canva.com", 443, "/mcp", true));
        let (host, port, path, secure) = parts("http://127.0.0.1:53682/callback?code=1").unwrap();
        assert_eq!((host.as_str(), port, path.as_str(), secure), ("127.0.0.1", 53682, "/callback?code=1", false));
        let (host, port, _, _) = parts("https://[::1]:8443/x").unwrap();
        assert_eq!((host.as_str(), port), ("::1", 8443));
        assert!(parts("ftp://example.com").is_err());
    }

    #[test]
    fn allows_only_https_and_loopback() {
        assert!(check_url("https://mcp.example.com/mcp").is_ok());
        assert!(check_url("http://127.0.0.1:1234/mcp").is_ok());
        assert!(check_url("http://localhost:1234/").is_ok());
        assert!(check_url("http://[::1]:1234/").is_ok());
        assert!(check_url("http://example.com/").is_err());
        assert!(check_url("http://127.0.0.1@example.com/").is_err());
        assert!(check_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn resolves_redirects() {
        assert_eq!(resolve_location("https://a.fr/x/y", "/z").unwrap(), "https://a.fr/z");
        assert_eq!(
            resolve_location("https://a.fr/x", "https://b.fr/q").unwrap(),
            "https://b.fr/q"
        );
        assert!(resolve_location("https://a.fr/x", "ftp://b.fr").is_err());
    }
}
