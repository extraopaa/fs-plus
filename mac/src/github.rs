//! GitHub sur macOS : connexion du compte, installation du serveur MCP GitHub officiel et
//! enregistrement dans `mcp.json`. La page envoie `fsplus:github:<json>` (`{"id", "op"}` avec
//! `op` : `status`, `connect`, `disconnect` ou `open`) ; chaque demande reçoit
//! `fsplus:github:<json>` (`{"id", "ok": true, "value": ...}` ou `{"id", "ok": false, "error"}`).
//! Le jeton n'est écrit que dans l'environnement du serveur, dans `mcp.json`.

use serde_json::{json, Value};
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

/// Version du serveur MCP GitHub officiel installé par FS Plus.
const RELEASE: &str = "v2.4.2";
const MAX_ARCHIVE: usize = 48 << 20;
const MAX_JSON: usize = 1 << 20;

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
        crate::bridge::send("github", &value.to_string());
        crate::bridge::send("mcp-servers", &crate::mcp::servers_json());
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
    let headers = vec![
        format!("Authorization: Bearer {token}"),
        "Accept: application/vnd.github+json".to_owned(),
        "X-GitHub-Api-Version: 2022-11-28".to_owned(),
    ];
    let (status, body) = curl_get("https://api.github.com/user", MAX_JSON, &headers, 60)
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
    let target = folder.join("github-mcp-server");
    if let Ok(meta) = std::fs::metadata(&target) {
        if meta.len() > 0 {
            return Ok(target);
        }
    }
    std::fs::create_dir_all(&folder).map_err(|e| format!("install: {e}"))?;
    let asset = if cfg!(target_arch = "aarch64") {
        "github-mcp-server_Darwin_arm64.tar.gz"
    } else {
        "github-mcp-server_Darwin_x86_64.tar.gz"
    };
    let url =
        format!("https://github.com/github/github-mcp-server/releases/download/{RELEASE}/{asset}");
    let (status, data) =
        curl_get(&url, MAX_ARCHIVE, &[], 300).map_err(|e| format!("download: {e}"))?;
    if status != 200 {
        return Err(format!("download: GitHub answered {status}"));
    }
    let archive = folder.join("server.tar.gz");
    std::fs::write(&archive, &data).map_err(|e| format!("download: {e}"))?;
    let pkg = folder.join("pkg");
    let _ = std::fs::remove_dir_all(&pkg);
    std::fs::create_dir_all(&pkg).map_err(|e| format!("extract: {e}"))?;
    let extracted = extract(&archive, &pkg);
    let _ = std::fs::remove_file(&archive);
    if let Err(e) = extracted {
        let _ = std::fs::remove_dir_all(&pkg);
        return Err(e);
    }
    let found = find_server(&pkg, 0).ok_or_else(|| {
        let _ = std::fs::remove_dir_all(&pkg);
        "extract: github-mcp-server not found in the archive".to_owned()
    })?;
    let _ = std::fs::remove_file(&target);
    let placed = std::fs::rename(&found, &target).or_else(|_| {
        std::fs::copy(&found, &target)
            .map(|_| ())
            .map_err(|e| format!("install: {e}"))
    });
    let _ = std::fs::remove_dir_all(&pkg);
    placed?;
    let _ = std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o755));
    Ok(target)
}

/// Décompresse l'archive avec `tar`, fourni avec macOS.
fn extract(archive: &Path, folder: &Path) -> Result<(), String> {
    let status = Command::new("/usr/bin/tar")
        .arg("-xzf")
        .arg(archive)
        .arg("-C")
        .arg(folder)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("extract: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("extract: the archive could not be unpacked".into())
    }
}

fn find_server(folder: &Path, depth: u32) -> Option<PathBuf> {
    let entries = std::fs::read_dir(folder).ok()?;
    let mut folders = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file()
            && path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name == "github-mcp-server")
        {
            return Some(path);
        }
        if path.is_dir() && depth < 3 {
            folders.push(path);
        }
    }
    folders
        .into_iter()
        .find_map(|path| find_server(&path, depth + 1))
}

/// Ouvre une page GitHub dans le navigateur.
fn open(url: &str) -> Result<(), String> {
    if !url.starts_with("https://github.com/") {
        return Err("address refused".into());
    }
    let _ = Command::new("/usr/bin/open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    Ok(())
}

/// Fichier temporaire pour le corps de la réponse de `curl`.
fn temp_file() -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!("fsplus-gh-{}-{nanos}.body", std::process::id()))
}

/// Téléchargement par `curl` (certificats et proxy du système, comme un navigateur), avec
/// `-L` pour suivre les redirections. Les en-têtes passent par l'entrée standard (`-K -`)
/// pour que le jeton n'apparaisse pas dans la liste des processus.
/// Réponse : code HTTP et contenu.
fn curl_get(
    url: &str,
    limit: usize,
    headers: &[String],
    timeout: u64,
) -> Result<(u32, Vec<u8>), String> {
    if !url.starts_with("https://") {
        return Err("adresse refusée".into());
    }
    let body = temp_file();
    let max_time = timeout.to_string();
    let mut command = Command::new("/usr/bin/curl");
    command
        .args([
            "-sS",
            "-L",
            "--max-time",
            max_time.as_str(),
            "-A",
            "FS-Plus",
        ])
        .arg("-o")
        .arg(&body)
        .arg("-w")
        .arg("%{http_code}");
    if headers.is_empty() {
        command.stdin(Stdio::null());
    } else {
        command.arg("-K").arg("-").stdin(Stdio::piped());
    }
    command.stderr(Stdio::null());
    command.arg(url);
    let mut child = command.spawn().map_err(|e| format!("curl: {e}"))?;
    if !headers.is_empty() {
        if let Some(mut stdin) = child.stdin.take() {
            let mut config = String::new();
            for header in headers {
                let clean = header.replace('\\', "\\\\").replace('"', "\\\"");
                config.push_str(&format!("header = \"{clean}\"\n"));
            }
            let _ = stdin.write_all(config.as_bytes());
        }
    }
    let output = child.wait_with_output().map_err(|e| format!("curl: {e}"))?;
    let data = std::fs::read(&body).unwrap_or_default();
    let _ = std::fs::remove_file(&body);
    if !output.status.success() {
        return Err(format!("curl {}", output.status.code().unwrap_or(-1)));
    }
    if data.len() > limit {
        return Err("fichier trop gros".into());
    }
    let status = String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<u32>()
        .unwrap_or(0);
    Ok((status, data))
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
