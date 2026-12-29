//! Import des conversations partagées Codex (`https://chatgpt.com/s/cx_…`) et Claude
//! (`https://claude.ai/share/…`).
//!
//! La page envoie `fsplus:work:{op:"import", act:…}` :
//! - `fetch`        : lit la transcription publique Codex (`shareId`) sur le service partagé de ChatGPT ;
//! - `fetch_claude` : lit le snapshot public Claude (`shareId`) sur `claude.ai/api/chat_snapshots/<uuid>` ;
//! - `save`         : enregistre une conversation importée dans `<données FS Plus>/imports/<id>.json` ;
//! - `load`         : relit une conversation importée (`chatId`) ou `null` ;
//! - `list`         : résume les conversations importées, de la plus récente à la plus ancienne ;
//! - `delete`       : retire une conversation importée du PC (`chatId`).
//!
//! Rien n'est envoyé à FranceStudent : la transcription reste sur ce PC.

use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Adresse publique d'une conversation Codex partagée (même service que la page de partage).
const SHARE: &str = "https://chatgpt.com/backend-api/wham/shared_threads/";
/// Adresse publique d'une conversation Claude partagée (snapshot chargé par la page de partage).
const CLAUDE_SHARE: &str = "https://claude.ai/api/chat_snapshots/";
/// Paramètres du snapshot Claude : messages et appels d'outils rendus.
const CLAUDE_QUERY: &str = "?rendering_mode=messages&render_all_tools=true";
/// Agent d'un navigateur : Cloudflare (devant claude.ai) refuse les autres agents.
const BROWSER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
/// Taille maximale lue pour une transcription partagée.
const MAX_BODY: usize = 24 * 1024 * 1024;

/// Lit une adresse avec `curl.exe` (Windows) : Cloudflare refuse les requêtes de WinHTTP
/// (défi « Just a moment… ») alors que `curl.exe` passe. `None` si `curl.exe` échoue.
#[cfg(windows)]
fn curl_get(url: &str) -> Option<(u16, String)> {
    use std::process::{Command, Stdio};
    let agent = format!("user-agent: {BROWSER_AGENT}");
    let output = Command::new("curl.exe")
        .args([
            "-sS",
            "--max-time",
            "30",
            "-H",
            "accept: application/json",
            "-H",
            &agent,
            "-w",
            "\n%{http_code}",
            url,
        ])
        .stdin(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    let (body, code) = text.rsplit_once('\n')?;
    Some((code.trim().parse().ok()?, body.to_owned()))
}

/// Identifiant de partage Codex : `cx_` suivi de 32 caractères hexadécimaux.
fn valid_share(id: &str) -> bool {
    let Some(hex) = id.strip_prefix("cx_") else {
        return false;
    };
    hex.len() == 32 && hex.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Identifiant de partage Claude : UUID `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`.
fn valid_uuid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
}

/// Identifiant local d'une conversation importée (UUID ou identifiant simple, sans chemin).
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn folder(data: &Path) -> PathBuf {
    data.join("imports")
}

fn read_chat(data: &Path, id: &str) -> Option<Value> {
    if !valid_id(id) {
        return None;
    }
    let text = fs::read_to_string(folder(data).join(format!("{id}.json"))).ok()?;
    serde_json::from_str::<Value>(&text).ok()
}

fn write_chat(data: &Path, chat: &Value) -> Result<(), String> {
    let id = chat["id"].as_str().unwrap_or_default();
    if !valid_id(id) || chat["title"].as_str().is_none() || !chat["messages"].is_array() {
        return Err("Invalid imported conversation.".into());
    }
    let dir = folder(data);
    fs::create_dir_all(&dir).map_err(|e| format!("storage error: {e}"))?;
    let text = serde_json::to_string(chat).map_err(|e| format!("storage error: {e}"))?;
    fs::write(dir.join(format!("{id}.json")), text).map_err(|e| format!("storage error: {e}"))?;
    Ok(())
}

/// Exécute une demande `op:"import"`. `data` est le dossier de données de FS Plus.
pub fn run(request: &Value, data: &Path) -> Result<Value, String> {
    let text = |key: &str| request[key].as_str().unwrap_or_default();
    match text("act") {
        "fetch" => {
            let share = text("shareId");
            if !valid_share(share) {
                return Err("Invalid Codex share id.".into());
            }
            let url = format!("{SHARE}{share}");
            let headers = [
                ("accept".to_owned(), "application/json".to_owned()),
                ("user-agent".to_owned(), "Mozilla/5.0".to_owned()),
            ];
            let (status, _, body) =
                crate::web::get(&url, &headers, Duration::from_secs(30), MAX_BODY)?;
            Ok(json!({ "status": status, "body": String::from_utf8_lossy(&body) }))
        }
        "fetch_claude" => {
            let share = text("shareId");
            if !valid_uuid(share) {
                return Err("Invalid Claude share id.".into());
            }
            let share = share.to_ascii_lowercase();
            let url = format!("{CLAUDE_SHARE}{share}{CLAUDE_QUERY}");
            #[cfg(windows)]
            if let Some((status, body)) = curl_get(&url) {
                if body.len() <= MAX_BODY {
                    return Ok(json!({ "status": status, "body": body }));
                }
                return Err("network error: answer too large".into());
            }
            let headers = [
                ("accept".to_owned(), "application/json".to_owned()),
                ("user-agent".to_owned(), BROWSER_AGENT.to_owned()),
            ];
            let (status, _, body) =
                crate::web::get(&url, &headers, Duration::from_secs(30), MAX_BODY)?;
            Ok(json!({ "status": status, "body": String::from_utf8_lossy(&body) }))
        }
        "save" => {
            write_chat(data, &request["chat"])?;
            Ok(json!(true))
        }
        "load" => Ok(read_chat(data, text("chatId")).unwrap_or(Value::Null)),
        "list" => {
            let mut chats: Vec<Value> = Vec::new();
            if let Ok(entries) = fs::read_dir(folder(data)) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
                        continue;
                    }
                    let Ok(text) = fs::read_to_string(&path) else {
                        continue;
                    };
                    let Ok(chat) = serde_json::from_str::<Value>(&text) else {
                        continue;
                    };
                    let Some(id) = chat["id"].as_str() else {
                        continue;
                    };
                    let Some(title) = chat["title"].as_str() else {
                        continue;
                    };
                    chats.push(json!({
                        "id": id,
                        "title": title,
                        "createdAt": chat["createdAt"],
                        "importedAt": chat["importedAt"],
                        "seeded": chat["seeded"].as_bool().unwrap_or(false),
                        "agent": chat["agent"],
                        "messageCount": chat["messages"].as_array().map_or(0, |list| list.len()),
                    }));
                }
            }
            chats.sort_by(|a, b| {
                let left = a["importedAt"].as_str().unwrap_or_default();
                let right = b["importedAt"].as_str().unwrap_or_default();
                right.cmp(left)
            });
            Ok(Value::Array(chats))
        }
        "delete" => {
            let id = text("chatId");
            if valid_id(id) {
                let _ = fs::remove_file(folder(data).join(format!("{id}.json")));
            }
            Ok(json!(true))
        }
        _ => Err("Unknown request.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_codex_share_ids() {
        assert!(valid_share("cx_6aa21047e1c88191ae37e18eaa1d6532"));
        assert!(valid_share("cx_6AA21047E1C88191AE37E18EAA1D6532"));
        assert!(!valid_share("cx_1234"));
        assert!(!valid_share("8d523f18-86c8-44af-8002-a5bcf45ffbb5"));
        assert!(!valid_share("cx_6aa21047e1c88191ae37e18eaa1d6532/../x"));
    }

    #[test]
    fn accepts_claude_share_ids() {
        assert!(valid_uuid("fbe3711d-104f-4478-b1da-d5875282a971"));
        assert!(valid_uuid("FBE3711D-104F-4478-B1DA-D5875282A971"));
        assert!(!valid_uuid("cx_6aa21047e1c88191ae37e18eaa1d6532"));
        assert!(!valid_uuid("fbe3711d104f4478b1dad5875282a971"));
        assert!(!valid_uuid("fbe3711d-104f-4478-b1da-d5875282a971/../x"));
        assert!(!valid_uuid(""));
    }

    #[test]
    fn keeps_conversations_in_the_imports_folder() {
        let dir = std::env::temp_dir().join("fsplus-import-test");
        let _ = fs::remove_dir_all(&dir);
        let chat = json!({
            "id": "11111111-2222-4333-8444-555555555555",
            "title": "Test",
            "source": "claude",
            "createdAt": "2026-12-29T00:00:00.000Z",
            "importedAt": "2026-12-29T00:00:00.000Z",
            "seeded": false,
            "agent": { "id": -1001 },
            "messages": [{ "id": "a", "role": "user", "content": "Bonjour" }],
        });
        let saved = run(&json!({ "act": "save", "chat": chat }), &dir).unwrap();
        assert_eq!(saved, json!(true));
        assert!(dir.join("imports").join("11111111-2222-4333-8444-555555555555.json").is_file());
        let loaded = run(&json!({ "act": "load", "chatId": chat["id"] }), &dir).unwrap();
        assert_eq!(loaded["title"], json!("Test"));
        assert_eq!(loaded["source"], json!("claude"));
        let listed = run(&json!({ "act": "list" }), &dir).unwrap();
        assert_eq!(listed.as_array().unwrap().len(), 1);
        assert_eq!(listed[0]["seeded"], json!(false));
        assert_eq!(listed[0]["messageCount"], json!(1));
        let missing = run(&json!({ "act": "load", "chatId": "../secret" }), &dir).unwrap();
        assert_eq!(missing, Value::Null);
        run(&json!({ "act": "delete", "chatId": chat["id"] }), &dir).unwrap();
        let after = run(&json!({ "act": "load", "chatId": chat["id"] }), &dir).unwrap();
        assert_eq!(after, Value::Null);
        assert_eq!(run(&json!({ "act": "fetch", "shareId": "bad" }), &dir), Err("Invalid Codex share id.".into()));
        assert_eq!(run(&json!({ "act": "fetch_claude", "shareId": "bad" }), &dir), Err("Invalid Claude share id.".into()));
        let _ = fs::remove_dir_all(&dir);
    }
}
