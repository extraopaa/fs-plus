//! MCP locaux sur macOS : commandes `fsmcp ...` envoyées par la page.
//!
//! La page envoie `fsplus:mcp:<numéro>|<commande>`. Chaque commande reçoit une réponse
//! `fsplus:mcp:<json>`, puis la liste des serveurs repart vers la page
//! (`fsplus:mcp-servers:<json>`). Tout le travail (config, protocole MCP) est dans
//! `work-core/src/mcp.rs`.

use serde_json::json;
use std::path::PathBuf;

fn data_dir() -> Option<PathBuf> {
    crate::log::dir()
}

fn home() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_default()
}

/// Liste des serveurs MCP locaux, pour la page.
pub fn servers_json() -> String {
    let servers = data_dir()
        .map(|dir| work_core::mcp::names(&dir, &home()))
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
        let answer = std::panic::catch_unwind(|| execute(&command))
            .unwrap_or_else(|_| work_core::mcp::Answer::failed("Internal error in this command."));
        let value = json!({
            "id": id,
            "ok": answer.ok,
            "text": answer.text,
            "image": answer.image,
            "mime": answer.mime,
        });
        crate::bridge::send("mcp", &value.to_string());
        crate::bridge::send("mcp-servers", &servers_json());
    });
}

fn execute(command: &str) -> work_core::mcp::Answer {
    let Some(dir) = data_dir() else {
        return work_core::mcp::Answer::failed("FS Plus folder not found.");
    };
    work_core::mcp::run(command, &dir, &home())
}
