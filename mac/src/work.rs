//! Mode Work sur macOS : dossier du projet, fichiers, Git, sauvegardes et commandes.

use serde_json::{json, Value};
use std::path::PathBuf;
use work_core::{Engine, StreamEvent};

fn data_dir() -> Result<PathBuf, String> {
    crate::log::dir().ok_or_else(|| "Dossier de FS Plus introuvable.".to_owned())
}

/// Demande de la page : `{"id":1,"op":"..."}`. Chaque demande reçoit une réponse.
pub fn run(message: &str) {
    let Ok(request) = serde_json::from_str::<Value>(message) else {
        return;
    };
    let id = request["id"].as_u64().unwrap_or(0) as u32;
    std::thread::spawn(move || {
        let result = std::panic::catch_unwind(|| perform(&request, id))
            .unwrap_or_else(|_| Err("Erreur interne.".to_owned()));
        let answer = match result {
            Ok(value) => json!({ "id": id, "ok": true, "value": value }),
            Err(error) => json!({ "id": id, "ok": false, "error": error }),
        };
        crate::bridge::send("work", &answer.to_string());
    });
}

/// Le navigateur intégré n'existe que sous Windows pour l'instant.
pub fn browse(message: &str) {
    let Ok(request) = serde_json::from_str::<Value>(message) else {
        return;
    };
    let id = request["id"].as_u64().unwrap_or(0);
    let answer = json!({
        "id": id,
        "ok": false,
        "error": "Le navigateur intégré n'est disponible que sur Windows pour l'instant."
    });
    crate::bridge::send("work", &answer.to_string());
}

fn perform(request: &Value, id: u32) -> Result<Value, String> {
    let op = request["op"].as_str().unwrap_or_default();
    let text = |key: &str| request[key].as_str().unwrap_or_default();
    // Import des conversations Codex et Claude : lecture du lien partagé et stockage dans le dossier FS Plus.
    if op == "import" {
        return work_core::import::run(request, &data_dir()?);
    }
    if op == "kill" {
        let run = request["run"].as_u64().unwrap_or(0) as u32;
        work_core::kill(run);
        return Ok(Value::Null);
    }
    // Fichiers déposés dans la fenêtre : pas besoin de dossier de travail.
    if op == "drop" {
        return work_core::drop_files(request);
    }
    // Commandes de l'IA (run_command) : lancées en arrière-plan, sans fenêtre de terminal.
    if op == "shell" {
        return work_core::shell(request);
    }
    let engine = Engine::discover(&data_dir()?)?;
    match op {
        "project" => Ok(engine.project()),
        "set_project" => engine.set_project(text("path")),
        "files" => Ok(json!(engine.files()?)),
        "read" => engine.read(text("path")),
        "changes" => Ok(json!(engine.changes()?)),
        "diff" => engine.diff(text("path")),
        "before" => engine.before(text("path")),
        "after" => engine.after(text("snap")).map(|_| Value::Null),
        "undo" => engine.undo(text("snap")).map(|_| Value::Null),
        "reveal" => engine.reveal(text("path")).map(|_| Value::Null),
        "run" => {
            let command = text("command").to_owned();
            let root = engine.root().to_path_buf();
            work_core::spawn(
                &root,
                &command,
                id,
                Box::new(move |event| {
                    let value = match event {
                        StreamEvent::Data(data) => json!({ "run": id, "data": data }),
                        StreamEvent::Done {
                            code,
                            killed,
                            duration_ms,
                        } => json!({
                            "run": id,
                            "done": true,
                            "code": code,
                            "killed": killed,
                            "duration_ms": duration_ms,
                        }),
                    };
                    crate::bridge::send("work", &value.to_string());
                }),
            )?;
            Ok(Value::Null)
        }
        _ => Err("Demande inconnue.".to_owned()),
    }
}
