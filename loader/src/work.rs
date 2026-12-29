//! Mode Work, côté Windows : dossier du projet, fichiers, Git, sauvegardes et commandes.
//!
//! La page envoie `fsplus:work:<json>` avec `{"id", "op", ...}`. Chaque demande reçoit une
//! réponse `{"id", "ok", "value" | "error"}` ; les commandes du terminal envoient en plus des
//! événements `{"run", "data"}` puis `{"run", "done", ...}`. Les réponses repartent par le fil
//! de la fenêtre, seul autorisé à parler à la page.

use serde_json::{json, Value};
use std::path::Path;
use std::sync::Mutex;
use work_core::{Engine, StreamEvent};

type Outcome<T> = Result<T, String>;

/// Réponses qui attendent le fil de la fenêtre.
static ANSWERS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Vide la file des réponses à envoyer à la page.
pub fn answers() -> Vec<String> {
    ANSWERS
        .lock()
        .map(|mut list| std::mem::take(&mut *list))
        .unwrap_or_default()
}

/// Confie un message à la page. Utilisable depuis n'importe quel fil.
pub fn push(value: Value) {
    if let Ok(mut answers) = ANSWERS.lock() {
        answers.push(value.to_string());
    }
    crate::window::work_changed();
}

fn reply(id: u32, result: Outcome<Value>) {
    push(match result {
        Ok(value) => json!({ "id": id, "ok": true, "value": value }),
        Err(error) => json!({ "id": id, "ok": false, "error": error }),
    });
}

/// Demande de la page : `{"id": 1, "op": "...", ...}`.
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
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            perform(id, &request)
        }))
        .unwrap_or_else(|_| Err("Internal error.".into()));
        match result {
            Ok(Some(value)) => reply(id, Ok(value)),
            Ok(None) => {} // réponse déjà envoyée (commande lancée)
            Err(error) => reply(id, Err(error)),
        }
    });
}

fn data_dir() -> Outcome<std::path::PathBuf> {
    crate::log::dir().ok_or_else(|| "FS Plus folder not found.".into())
}

fn text<'a>(request: &'a Value, key: &str) -> &'a str {
    request[key].as_str().unwrap_or_default()
}

/// Exécute une demande. `Ok(None)` : la réponse a déjà été envoyée.
fn perform(id: u32, request: &Value) -> Outcome<Option<Value>> {
    let op = text(request, "op");
    // Import des conversations Codex et Claude : lecture du lien partagé et stockage dans le dossier FS Plus.
    if op == "import" {
        return Ok(Some(work_core::import::run(request, &data_dir()?)?));
    }
    // Fichiers déposés dans la fenêtre : pas besoin de dossier de travail.
    if op == "drop" {
        return Ok(Some(work_core::drop_files(request)?));
    }
    // Commandes de l'IA (run_command) : lancées en arrière-plan, sans fenêtre de terminal.
    if op == "shell" {
        return Ok(Some(work_core::shell(request)?));
    }
    let data = data_dir()?;
    let engine = match Engine::discover(&data) {
        Ok(engine) => engine,
        // Choisir un dossier doit marcher même sans dossier courant.
        Err(_) if op == "set_project" => Engine::with_root(Path::new(text(request, "path")), &data),
        Err(error) => return Err(error),
    };
    let value = match op {
        "project" => engine.project(),
        "set_project" => engine.set_project(text(request, "path"))?,
        "files" => json!(engine.files()?),
        "read" => engine.read(text(request, "path"))?,
        "changes" => json!(engine.changes()?),
        "diff" => engine.diff(text(request, "path"))?,
        "before" => engine.before(text(request, "path"))?,
        "after" => {
            engine.after(text(request, "snap"))?;
            Value::Null
        }
        "undo" => {
            engine.undo(text(request, "snap"))?;
            Value::Null
        }
        "reveal" => {
            engine.reveal(text(request, "path"))?;
            Value::Null
        }
        "run" => {
            let command = text(request, "command").to_owned();
            let sink = Box::new(move |event: StreamEvent| match event {
                StreamEvent::Data(chunk) => push(json!({ "run": id, "data": chunk })),
                StreamEvent::Done {
                    code,
                    killed,
                    duration_ms,
                } => push(json!({
                    "run": id,
                    "done": true,
                    "code": code,
                    "killed": killed,
                    "duration_ms": duration_ms,
                })),
            });
            work_core::spawn(engine.root(), &command, id, sink)?;
            reply(id, Ok(Value::Null));
            return Ok(None);
        }
        "kill" => {
            let run = request["run"]
                .as_u64()
                .or_else(|| request["id"].as_u64())
                .and_then(|value| u32::try_from(value).ok())
                .unwrap_or(id);
            json!(work_core::kill(run))
        }
        _ => return Err("Unknown request.".into()),
    };
    Ok(Some(value))
}
