//! Apps MCP par OAuth sur macOS : catalogue `work_core::oauth::APPS` (Canva, Notion, Figma,
//! Sentry, Stripe, Atlassian, GitLab, Cloudflare, ...).
//! La page envoie `fsplus:oauth:<json>` (`{"id", "op", "app"}` avec `op` : `status`, `connect`
//! ou `disconnect`) ; chaque demande reçoit `fsplus:oauth:<json>` (`{"id", "ok": true, "value": ...}`
//! ou `{"id", "ok": false, "error"}`). Le travail (découverte OAuth, inscription du client,
//! PKCE, jeton, `mcp.json`) est dans `work_core::oauth`.

use serde_json::{json, Value};
use std::path::PathBuf;
use std::process::Command;

fn data_dir() -> Option<PathBuf> {
    crate::log::dir()
}

/// Demande de la page : `{"id": 1, "op": "status" | "connect" | "disconnect", "app": "canva"}`.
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
            "oauth : {}",
            if value["ok"] == json!(true) {
                "ok"
            } else {
                "échec"
            }
        ));
        crate::bridge::send("oauth", &value.to_string());
        crate::bridge::send("mcp-servers", &crate::mcp::servers_json());
    });
}

fn perform(request: &Value) -> Result<Value, String> {
    let dir = data_dir().ok_or_else(|| "FS Plus folder not found.".to_owned())?;
    let app = request["app"].as_str().unwrap_or_default();
    match request["op"].as_str().unwrap_or("") {
        "status" => Ok(work_core::oauth::status(&dir)),
        "connect" => work_core::oauth::connect(&dir, app, &open_browser),
        "disconnect" => work_core::oauth::disconnect(&dir, app),
        other => Err(format!("Unknown OAuth command \"{other}\".")),
    }
}

/// Ouvre l'URL d'autorisation dans le navigateur par défaut.
pub(crate) fn open_browser(url: &str) -> Result<(), String> {
    Command::new("/usr/bin/open")
        .arg(url)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("oauth browser: {e}"))
}
