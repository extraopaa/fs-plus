//! MCP locaux côté Windows : commandes `fsmcp ...` envoyées par la page.
//!
//! La page envoie `fsplus:mcp:<numéro>|<commande>`. Chaque commande reçoit une réponse
//! `fsplus:mcp:<json>`, puis la liste des serveurs repart vers la page
//! (`fsplus:mcp-servers:<json>`). Tout le travail (config, protocole MCP) est dans
//! `work-core/src/mcp.rs`.

use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Mutex;

/// Réponses qui attendent le fil de la fenêtre, seul autorisé à parler à la page.
static ANSWERS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Réponses du menu des réglages MCP qui attendent le fil de la fenêtre.
static CFG_ANSWERS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Vide la file des réponses à envoyer à la page.
pub fn answers() -> Vec<String> {
    ANSWERS
        .lock()
        .map(|mut answers| std::mem::take(&mut *answers))
        .unwrap_or_default()
}

/// Vide la file des réponses du menu des réglages MCP à envoyer à la page.
pub fn config_answers() -> Vec<String> {
    CFG_ANSWERS
        .lock()
        .map(|mut answers| std::mem::take(&mut *answers))
        .unwrap_or_default()
}

fn data_dir() -> Option<PathBuf> {
    crate::log::dir()
}

/// Liste des serveurs MCP locaux, pour la page.
pub fn servers_json() -> String {
    let servers = data_dir()
        .map(|dir| {
            work_core::mcp::ensure_config(&dir);
            work_core::mcp::names(&dir)
        })
        .unwrap_or_default();
    json!({ "servers": servers }).to_string()
}

/// Commande de la page : `numéro|fsmcp ...`. Chaque commande reçoit une réponse.
pub fn run(message: &str) {
    let Some((id, command)) = message.split_once('|') else {
        return;
    };
    let Ok(id) = id.parse::<u32>() else {
        return;
    };
    let command = command.to_owned();
    std::thread::spawn(move || {
        let started = std::time::Instant::now();
        crate::log::line("mcp : commande reçue");
        // Un serveur MCP peut rester bloqué (processus figé, réseau, serveur qui ne répond
        // plus) : la page ne doit jamais attendre sans fin. Au-delà de 10 min 30 s (le délai
        // maximal d'un appel est 600 s), une réponse d'échec part vers la page et l'IA continue.
        const MAX_WAIT: std::time::Duration = std::time::Duration::from_secs(630);
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let answer = std::panic::catch_unwind(|| execute(&command))
                .unwrap_or_else(|_| work_core::mcp::Answer::failed("Internal error in this command."));
            let _ = tx.send(answer);
        });
        let answer = rx.recv_timeout(MAX_WAIT).unwrap_or_else(|_| {
            work_core::mcp::Answer::failed(
                "The MCP command did not answer in time (10 minutes). Run fsmcp ping <server> or fsmcp restart <server>, then try again.",
            )
        });
        crate::log::line(&format!(
            "mcp : {} ({} ms)",
            if answer.ok { "ok" } else { "échec" },
            started.elapsed().as_millis()
        ));
        let value = json!({
            "id": id,
            "ok": answer.ok,
            "text": answer.text,
            "image": answer.image,
            "mime": answer.mime,
        });
        if let Ok(mut answers) = ANSWERS.lock() {
            answers.push(value.to_string());
        }
        crate::window::mcp_answered();
    });
}

/// Demande du menu des réglages MCP : `{"id": 1, "op": "list" | "add" | "remove" |
/// "roblox_check" | "roblox_connect", ...}`.
pub fn config_run(message: &str) {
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
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            config_perform(&request)
        }))
        .unwrap_or_else(|_| Err("Internal error.".into()));
        let value = match result {
            Ok(value) => json!({ "id": id, "ok": true, "value": value }),
            Err(error) => json!({ "id": id, "ok": false, "error": error }),
        };
        if let Ok(mut answers) = CFG_ANSWERS.lock() {
            answers.push(value.to_string());
        }
        crate::window::mcp_config_answered();
    });
}

fn config_perform(request: &Value) -> Result<Value, String> {
    let dir = data_dir().ok_or_else(|| "FS Plus folder not found.".to_owned())?;
    let op = request["op"].as_str().unwrap_or("");
    match op {
        "list" => {}
        "add" => {
            let name = request["name"].as_str().unwrap_or("");
            let kind = request["kind"].as_str().unwrap_or("command");
            let command = request["command"].as_str().unwrap_or("");
            let args: Vec<String> = request["args"]
                .as_array()
                .map(|items| {
                    items
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_owned)
                        .collect()
                })
                .unwrap_or_default();
            let url = request["url"].as_str().unwrap_or("");
            work_core::mcp::add_server(&dir, name, kind, command, &args, url)?;
        }
        "remove" => {
            let name = request["name"].as_str().unwrap_or("");
            work_core::mcp::remove_server(&dir, name)?;
        }
        "roblox_check" => {
            return Ok(json!({ "roblox": work_core::mcp::roblox_status(&dir) }));
        }
        "roblox_connect" => {
            let roblox = work_core::mcp::roblox_connect(&dir)?;
            let servers: Vec<Value> = work_core::mcp::settings(&dir)
                .iter()
                .map(|setting| setting.to_json())
                .collect();
            return Ok(json!({ "servers": servers, "roblox": roblox }));
        }
        other => return Err(format!("Unknown MCP settings command \"{other}\".")),
    }
    let servers: Vec<Value> = work_core::mcp::settings(&dir)
        .iter()
        .map(|setting| setting.to_json())
        .collect();
    Ok(json!({ "servers": servers }))
}

fn execute(command: &str) -> work_core::mcp::Answer {
    let Some(dir) = data_dir() else {
        return work_core::mcp::Answer::failed("FS Plus folder not found.");
    };
    work_core::mcp::run(command, &dir)
}
