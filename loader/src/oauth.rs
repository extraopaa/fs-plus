//! Apps MCP par OAuth côté Windows : catalogue `work_core::oauth::APPS` (Canva, Notion, Figma,
//! Sentry, Stripe, Atlassian, GitLab, Cloudflare, ...).
//! La page envoie `fsplus:oauth:<json>` (`{"id", "op", "app"}` avec `op` : `status`, `connect`
//! ou `disconnect`) ; chaque demande reçoit `fsplus:oauth:<json>` (`{"id", "ok": true, "value": ...}`
//! ou `{"id", "ok": false, "error"}`). Le travail (découverte OAuth, inscription du client,
//! PKCE, jeton, `mcp.json`) est dans `work_core::oauth`.

use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Mutex;
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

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
        if let Ok(mut answers) = ANSWERS.lock() {
            answers.push(value.to_string());
        }
        crate::window::oauth_answered();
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
    let target = HSTRING::from(url);
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            PCWSTR(target.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    // ShellExecuteW renvoie une valeur supérieure à 32 en cas de succès.
    if result.0 as isize > 32 {
        Ok(())
    } else {
        Err(format!("oauth browser: code {}", result.0 as isize))
    }
}
