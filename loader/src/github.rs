//! GitHub côté Windows : connexion du compte, installation du serveur MCP GitHub officiel et
//! enregistrement dans `mcp.json`. La page envoie `fsplus:github:<json>` (`{"id", "op"}` avec
//! `op` : `status`, `connect`, `disconnect` ou `open`) ; chaque demande reçoit
//! `fsplus:github:<json>` (`{"id", "ok": true, "value": ...}` ou `{"id", "ok": false, "error"}`).
//! Le jeton n'est écrit que dans l'environnement du serveur, dans `mcp.json`.

use serde_json::{json, Value};
use std::ffi::c_void;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::Networking::WinHttp::*;
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

/// Version du serveur MCP GitHub officiel installé par FS Plus.
const RELEASE: &str = "v2.4.2";
const MAX_ZIP: usize = 48 << 20;
const MAX_JSON: usize = 1 << 20;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Réponses qui attendent le fil de la fenêtre, seul autorisé à parler à la page.
static ANSWERS: Mutex<Vec<String>> = Mutex::new(Vec::new());

pub fn answers() -> Vec<String> {
    ANSWERS
        .lock()
        .map(|mut answers| std::mem::take(&mut *answers))
        .unwrap_or_default()
}

fn data_dir() -> Option<PathBuf> {
    crate::log::dir()
}

/// Demande de la page : `{"id": 1, "op": "status" | "connect" | "disconnect" | "open", ...}`.
pub fn run(message: &str) {
    let Ok(request) = serde_json::from_str::<Value>(message) else {
        return;
    };
    let Some(id) = request["id"]
        .as_u64()
        .and_then(|value| u32::try_from(value).ok())
    else {
        return;
    };
    std::thread::spawn(move || {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| perform(&request)))
            .unwrap_or_else(|_| Err("Internal error.".into()));
        let value = match result {
            Ok(value) => json!({ "id": id, "ok": true, "value": value }),
            Err(error) => json!({ "id": id, "ok": false, "error": error }),
        };
        crate::log::line(&format!(
            "github : {}",
            if value["ok"] == json!(true) {
                "ok"
            } else {
                "échec"
            }
        ));
        if let Ok(mut answers) = ANSWERS.lock() {
            answers.push(value.to_string());
        }
        crate::window::github_answered();
    });
}

fn perform(request: &Value) -> Result<Value, String> {
    let dir = data_dir().ok_or_else(|| "FS Plus folder not found.".to_owned())?;
    match request["op"].as_str().unwrap_or("") {
        "status" => Ok(work_core::mcp::github_status(&dir)),
        "connect" => connect(&dir, request["token"].as_str().unwrap_or("")),
        "disconnect" => {
            work_core::mcp::github_remove(&dir)?;
            Ok(work_core::mcp::github_status(&dir))
        }
        "open" => {
            open(request["url"].as_str().unwrap_or(""))?;
            Ok(json!({}))
        }
        other => Err(format!("Unknown GitHub command \"{other}\".")),
    }
}

fn connect(dir: &Path, token: &str) -> Result<Value, String> {
    let token = token.trim();
    if !valid_token(token) {
        return Err("invalid token".into());
    }
    let login = verify(token)?;
    let binary = install(dir)?;
    work_core::mcp::github_save(dir, &login, &binary, token)?;
    Ok(work_core::mcp::github_status(dir))
}

/// Un jeton GitHub : caractères visibles, sans guillemet ni barre oblique inverse, 512 au plus.
fn valid_token(token: &str) -> bool {
    !token.is_empty()
        && token.len() <= 512
        && token
            .bytes()
            .all(|b| b.is_ascii_graphic() && b != b'"' && b != b'\\')
}

/// Demande le compte GitHub du jeton. Réponse : le login.
fn verify(token: &str) -> Result<String, String> {
    let headers = format!(
        "User-Agent: FS-Plus\r\nAccept: application/vnd.github+json\r\nX-GitHub-Api-Version: 2022-11-28\r\nAuthorization: Bearer {token}\r\n"
    );
    let (status, body) = http_get("https://api.github.com/user", MAX_JSON, Some(&headers))
        .map_err(|e| format!("network: {e}"))?;
    if status == 401 || status == 403 {
        return Err("bad credentials".into());
    }
    if status != 200 {
        return Err(format!("GitHub answered {status}"));
    }
    let value: Value =
        serde_json::from_slice(&body).map_err(|_| "invalid answer from GitHub".to_owned())?;
    let login = value
        .get("login")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|login| !login.is_empty())
        .ok_or_else(|| "invalid answer from GitHub".to_owned())?;
    Ok(login.to_owned())
}

/// Installe le serveur MCP GitHub officiel dans `<données FS Plus>/mcp/github` s'il manque.
fn install(dir: &Path) -> Result<PathBuf, String> {
    let folder = dir.join("mcp").join("github");
    let target = folder.join("github-mcp-server.exe");
    if let Ok(meta) = std::fs::metadata(&target) {
        if meta.len() > 0 {
            return Ok(target);
        }
    }
    std::fs::create_dir_all(&folder).map_err(|e| format!("install: {e}"))?;
    let asset = if cfg!(target_arch = "aarch64") {
        "github-mcp-server_Windows_arm64.zip"
    } else {
        "github-mcp-server_Windows_x86_64.zip"
    };
    let url =
        format!("https://github.com/github/github-mcp-server/releases/download/{RELEASE}/{asset}");
    let (status, data) = http_get(&url, MAX_ZIP, None).map_err(|e| format!("download: {e}"))?;
    if status != 200 {
        return Err(format!("download: GitHub answered {status}"));
    }
    let zip = folder.join("server.zip");
    std::fs::write(&zip, &data).map_err(|e| format!("download: {e}"))?;
    let pkg = folder.join("pkg");
    let _ = std::fs::remove_dir_all(&pkg);
    std::fs::create_dir_all(&pkg).map_err(|e| format!("extract: {e}"))?;
    let extracted = extract(&zip, &pkg);
    let _ = std::fs::remove_file(&zip);
    if let Err(e) = extracted {
        let _ = std::fs::remove_dir_all(&pkg);
        return Err(e);
    }
    let found = find_exe(&pkg, 0).ok_or_else(|| {
        let _ = std::fs::remove_dir_all(&pkg);
        "extract: github-mcp-server.exe not found in the archive".to_owned()
    })?;
    let _ = std::fs::remove_file(&target);
    let placed = std::fs::rename(&found, &target).or_else(|_| {
        std::fs::copy(&found, &target)
            .map(|_| ())
            .map_err(|e| format!("install: {e}"))
    });
    let _ = std::fs::remove_dir_all(&pkg);
    placed?;
    Ok(target)
}

/// Décompresse l'archive avec `tar.exe` (Windows 10 1803 et plus), sinon avec PowerShell.
fn extract(zip: &Path, folder: &Path) -> Result<(), String> {
    let tar = Command::new("tar.exe")
        .arg("-xf")
        .arg(zip)
        .arg("-C")
        .arg(folder)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    if tar.map(|status| status.success()).unwrap_or(false) {
        return Ok(());
    }
    let quote = |path: &Path| path.to_string_lossy().replace('\'', "''");
    let script = format!(
        "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
        quote(zip),
        quote(folder)
    );
    let status = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("extract: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("extract: the archive could not be unpacked".into())
    }
}

fn find_exe(folder: &Path, depth: u32) -> Option<PathBuf> {
    let entries = std::fs::read_dir(folder).ok()?;
    let mut folders = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file()
            && path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.eq_ignore_ascii_case("github-mcp-server.exe"))
        {
            return Some(path);
        }
        if path.is_dir() && depth < 3 {
            folders.push(path);
        }
    }
    folders
        .into_iter()
        .find_map(|path| find_exe(&path, depth + 1))
}

/// Ouvre une page GitHub dans le navigateur.
fn open(url: &str) -> Result<(), String> {
    if !url.starts_with("https://github.com/") {
        return Err("address refused".into());
    }
    unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &HSTRING::from(url),
            None,
            None,
            SW_SHOWNORMAL,
        );
    }
    Ok(())
}

struct Handle(*mut c_void);

impl Handle {
    fn new(handle: *mut c_void) -> Result<Self, String> {
        if handle.is_null() {
            return Err(windows::core::Error::from_thread().to_string());
        }
        Ok(Self(handle))
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        let _ = unsafe { WinHttpCloseHandle(self.0) };
    }
}

/// Téléchargement avec les services de Windows (proxy et certificats du PC), en suivant les
/// redirections. Réponse : code HTTP et contenu.
fn http_get(url: &str, limit: usize, headers: Option<&str>) -> Result<(u32, Vec<u8>), String> {
    let mut current = url.to_owned();
    for _ in 0..6 {
        let (status, body, location) = http_once(&current, limit, headers)?;
        if matches!(status, 301 | 302 | 303 | 307 | 308) {
            let Some(next) = location else {
                return Err(format!("redirection sans adresse (réponse {status})"));
            };
            current = if next.starts_with("https://") {
                next
            } else if next.starts_with('/') {
                let base = current
                    .split_once("://")
                    .and_then(|(_, rest)| rest.split_once('/'))
                    .map(|(host, _)| host)
                    .unwrap_or("");
                format!("https://{base}{next}")
            } else {
                return Err("redirection refusée".into());
            };
            continue;
        }
        return Ok((status, body));
    }
    Err("trop de redirections".into())
}

fn http_once(
    url: &str,
    limit: usize,
    headers: Option<&str>,
) -> Result<(u32, Vec<u8>, Option<String>), String> {
    let (host, path) = match url.strip_prefix("https://") {
        Some(rest) => match rest.split_once('/') {
            Some((host, path)) => (host, path),
            None => (rest, ""),
        },
        None => return Err("adresse refusée".into()),
    };
    let (host, port) = match host.split_once(':') {
        Some((host, port)) => (host, port.parse().map_err(|_| "port invalide")?),
        None => (host, 443),
    };
    let text = |e: windows::core::Error| format!("{e}");
    let none = PCWSTR::null();
    unsafe {
        let session = Handle::new(WinHttpOpen(
            w!("FS Plus"),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            none,
            none,
            0,
        ))?;
        WinHttpSetTimeouts(session.0, 10_000, 10_000, 10_000, 60_000).map_err(text)?;
        let connection = Handle::new(WinHttpConnect(session.0, &HSTRING::from(host), port, 0))?;
        let request = Handle::new(WinHttpOpenRequest(
            connection.0,
            w!("GET"),
            &HSTRING::from(format!("/{path}")),
            none,
            none,
            std::ptr::null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        let extra: Vec<u16> = headers.unwrap_or("").encode_utf16().collect();
        let given = headers.map(|_| extra.as_slice());
        WinHttpSendRequest(request.0, given, None, 0, 0, 0).map_err(text)?;
        WinHttpReceiveResponse(request.0, std::ptr::null_mut()).map_err(text)?;
        let (mut code, mut size) = (0u32, 4u32);
        WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            none,
            Some(&mut code as *mut _ as *mut _),
            &mut size,
            std::ptr::null_mut(),
        )
        .map_err(text)?;
        // Adresse de redirection éventuelle.
        let mut location = None;
        if matches!(code, 301 | 302 | 303 | 307 | 308) {
            let mut buffer = vec![0u16; 2048];
            let mut bytes = (buffer.len() * 2) as u32;
            if WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_LOCATION,
                none,
                Some(buffer.as_mut_ptr() as *mut _),
                &mut bytes,
                std::ptr::null_mut(),
            )
            .is_ok()
            {
                let chars = (bytes as usize / 2).min(buffer.len());
                let value = String::from_utf16_lossy(&buffer[..chars]);
                let value = value.trim_end_matches('\0').trim().to_owned();
                if !value.is_empty() {
                    location = Some(value);
                }
            }
        }
        let mut data = Vec::new();
        let mut chunk = vec![0u8; 64 << 10];
        loop {
            let mut read = 0u32;
            WinHttpReadData(
                request.0,
                chunk.as_mut_ptr() as *mut _,
                chunk.len() as u32,
                &mut read,
            )
            .map_err(text)?;
            if read == 0 {
                break;
            }
            data.extend_from_slice(&chunk[..read as usize]);
            if data.len() > limit {
                return Err("fichier trop gros".into());
            }
        }
        Ok((code, data, location))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_plain_tokens() {
        assert!(valid_token("ghp_abc123"));
        assert!(valid_token("github_pat_11ABCDEF_abc-123"));
        assert!(!valid_token(""));
        assert!(!valid_token("bad token"));
        assert!(!valid_token("bad\r\ntoken"));
        assert!(!valid_token("quote\"token"));
        assert!(!valid_token(&"a".repeat(513)));
    }
}
