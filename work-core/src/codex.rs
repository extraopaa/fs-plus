//! Import des conversations Codex partagées (`https://chatgpt.com/s/cx_…`).
//!
//! La page envoie `fsplus:work:{op:"codex", act:…}` :
//! - `fetch`  : lit la transcription publique (`shareId`) sur le service partagé de ChatGPT ;
//! - `save`   : enregistre une conversation importée dans `<données FS Plus>/imports/<id>.json` ;
//! - `load`   : relit une conversation importée (`chatId`) ou `null` ;
//! - `list`   : résume les conversations importées, de la plus récente à la plus ancienne ;
//! - `delete` : retire une conversation importée du PC (`chatId`).
//!
//! Rien n'est envoyé à FranceStudent : la transcription reste sur ce PC.

use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Adresse publique d'une conversation Codex partagée (même service que la page de partage).
const SHARE: &str = "https://chatgpt.com/backend-api/wham/shared_threads/";
/// Taille maximale lue pour une transcription partagée.
const MAX_BODY: usize = 24 * 1024 * 1024;

/// Identifiant de partage Codex : `cx_` suivi de 32 caractères hexadécimaux.
fn valid_share(id: &str) -> bool {
    let Some(hex) = id.strip_prefix("cx_") else {
        return false;
    };
    hex.len() == 32 && hex.bytes().all(|b| b.is_ascii_hexdigit())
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

/// Exécute une demande `op:"codex"`. `data` est le dossier de données de FS Plus.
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
    fn keeps_conversations_in_the_imports_folder() {
        let dir = std::env::temp_dir().join("fsplus-codex-test");
        let _ = fs::remove_dir_all(&dir);
        let chat = json!({
            "id": "11111111-2222-4333-8444-555555555555",
            "title": "Test",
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
        let _ = fs::remove_dir_all(&dir);
    }
}
