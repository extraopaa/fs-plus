//! Opération `shell` du canal `fsplus:work` : commandes de l'IA (`run_command`) lancées en
//! arrière-plan, sans fenêtre de terminal, avec un dossier de travail et un délai.
//!
//! Demande : `{"id", "op": "shell", "command", "cwd", "base", "timeout"}`. Réponse :
//! `{"output", "isError", "exitCode", "timedOut", "durationMs"}`, avec la même présentation que
//! l'outil `run_command` de l'application (`exit code: …`, `--- stdout`, `--- stderr`).

use crate::clean_display;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// Délai par défaut d'une commande (secondes) et borne acceptée.
const TIMEOUT_DEFAULT: u64 = 120;
const TIMEOUT_MAX: u64 = 600;
/// Taille maximale du texte d'une commande renvoyé à l'IA (caractères) : au-delà, le début et la
/// fin sont gardés et le milieu est coupé (moins de tokens dans la conversation).
const OUTPUT_MAX: usize = 20_000;
/// Part gardée à la fin quand la sortie est coupée.
const OUTPUT_TAIL: usize = 3_000;

/// Dossier personnel de la personne (`USERPROFILE` sur Windows, `HOME` ailleurs).
fn home() -> Option<PathBuf> {
    #[cfg(windows)]
    let value = std::env::var_os("USERPROFILE");
    #[cfg(not(windows))]
    let value = std::env::var_os("HOME");
    value.map(PathBuf::from).filter(|path| path.is_dir())
}

/// Dossier de travail de l'application FranceStudent (`client-tools.json`, clé `workspace`),
/// sans le préfixe `\\?\` que Windows ajoute aux chemins canoniques.
fn app_workspace() -> Option<PathBuf> {
    let config = crate::app_config()?;
    let text = std::fs::read_to_string(config).ok()?;
    let settings: Value = serde_json::from_str(&text).ok()?;
    let folder = settings["workspace"].as_str()?.trim();
    let folder = Path::new(folder.strip_prefix("\\\\?\\").unwrap_or(folder));
    (folder.is_absolute() && folder.is_dir()).then(|| folder.to_path_buf())
}

/// Dossier de base : `base` de la demande s'il est valide, sinon celui de l'application, sinon
/// le dossier personnel.
fn base_dir(request: &Value) -> Result<PathBuf, String> {
    if let Some(base) = request["base"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let base = Path::new(base.strip_prefix("\\\\?\\").unwrap_or(base));
        if base.is_absolute() && base.is_dir() {
            return Ok(base.to_path_buf());
        }
    }
    app_workspace()
        .or_else(home)
        .ok_or_else(|| "Dossier de travail introuvable.".to_owned())
}

/// Dossier d'exécution : `cwd` absolu, `~` (dossier personnel) ou relatif à `base`.
fn work_dir(request: &Value, base: &Path) -> Result<PathBuf, String> {
    let cwd = request["cwd"].as_str().unwrap_or("").trim();
    if cwd.is_empty() {
        return Ok(base.to_path_buf());
    }
    let expanded = if cwd == "~" || cwd.starts_with("~/") || cwd.starts_with("~\\") {
        let rest = cwd.trim_start_matches('~').trim_start_matches(['/', '\\']);
        let Some(home) = home() else {
            return Err("Dossier personnel introuvable.".to_owned());
        };
        if rest.is_empty() {
            home
        } else {
            home.join(rest)
        }
    } else {
        let path = PathBuf::from(cwd);
        if path.is_absolute() {
            path
        } else {
            base.join(path)
        }
    };
    if !expanded.is_dir() {
        return Err(format!("Dossier introuvable : {}", clean_display(&expanded)));
    }
    let allow_outside = request["allowOutside"].as_bool().unwrap_or(false);
    if !allow_outside {
        let real_base = base
            .canonicalize()
            .map_err(|_| "Dossier de travail introuvable.".to_owned())?;
        let real_target = expanded
            .canonicalize()
            .map_err(|_| format!("Dossier introuvable : {}", clean_display(&expanded)))?;
        if !real_target.starts_with(&real_base) {
            return Err("Dossier hors de l'espace de travail refusé.".to_owned());
        }
    }
    Ok(expanded)
}

/// Coupe une sortie de commande trop longue : début et fin gardés, avec le nombre de caractères
/// retirés. Le texte reste utile et la conversation consomme moins de tokens.
fn clip_output(output: String) -> String {
    let count = output.chars().count();
    if count <= OUTPUT_MAX {
        return output;
    }
    let head_len = OUTPUT_MAX - OUTPUT_TAIL;
    let head: String = output.chars().take(head_len).collect();
    let tail: String = output.chars().skip(count - OUTPUT_TAIL).collect();
    let removed = count - OUTPUT_MAX;
    format!(
        "{head}\n[output cut: {removed} characters removed. Narrow the command: filter, head, tail or a shorter range.]\n{tail}"
    )
}

/// Opération `shell` : `{"command", "cwd", "base", "timeout"}`.
pub fn shell(request: &Value) -> Result<Value, String> {
    let command = request["command"].as_str().unwrap_or("").trim();
    let timeout = match request["timeout"].as_u64().unwrap_or(0) {
        0 => TIMEOUT_DEFAULT,
        value => value.clamp(1, TIMEOUT_MAX),
    };
    let base = base_dir(request)?;
    let root = work_dir(request, &base)?;
    let run = crate::run::capture(&root, command, timeout)?;
    let code = run.code;
    let shown = code
        .map(|value| value.to_string())
        .unwrap_or_else(|| "none".to_owned());
    let mut output = format!(
        "exit code: {shown}\n--- stdout\n{}\n--- stderr\n{}",
        run.stdout.trim_end(),
        run.stderr.trim_end()
    );
    if run.timed_out {
        output.push_str(&format!("\nCommand timed out after {timeout} seconds."));
    }
    if run.truncated {
        output.push_str("\nOutput was truncated.");
    }
    let output = clip_output(output);
    let is_error = run.timed_out || code != Some(0);
    Ok(json!({
        "output": output,
        "isError": is_error,
        "exitCode": code,
        "timedOut": run.timed_out,
        "durationMs": run.duration_ms,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::temp_dir;

    #[test]
    fn runs_command_in_given_base_and_cwd() {
        let base = temp_dir("shell");
        std::fs::create_dir_all(base.join("sub")).unwrap();
        let ok = shell(&json!({ "command": "echo ok", "base": base.to_str().unwrap() })).expect("shell");
        assert_eq!(ok["isError"], json!(false));
        assert_eq!(ok["exitCode"], json!(0));
        let text = ok["output"].as_str().unwrap();
        assert!(text.contains("exit code: 0"), "sortie : {text:?}");
        assert!(text.contains("--- stdout"), "sortie : {text:?}");
        assert!(text.contains("ok"), "sortie : {text:?}");

        #[cfg(windows)]
        let show_dir = "cd";
        #[cfg(unix)]
        let show_dir = "pwd";
        let inside = shell(&json!({
            "command": show_dir,
            "base": base.to_str().unwrap(),
            "cwd": "sub"
        }))
        .expect("shell cwd");
        let out = inside["output"].as_str().unwrap();
        assert!(out.contains("sub"), "sortie : {out:?}");

        let missing = shell(&json!({
            "command": "echo x",
            "base": base.to_str().unwrap(),
            "cwd": "absent"
        }));
        assert!(missing.is_err());
        assert!(missing.unwrap_err().contains("introuvable"));
        assert!(shell(&json!({ "command": "   ", "base": base.to_str().unwrap() })).is_err());
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn clips_long_output_keeping_head_and_tail() {
        let long = format!("DEBUT\n{}\nFIN", "a".repeat(OUTPUT_MAX + 100));
        let clipped = clip_output(long.clone());
        assert!(clipped.len() < long.len());
        assert!(clipped.starts_with("DEBUT\n"));
        assert!(clipped.ends_with("FIN"));
        assert!(clipped.contains("output cut:"));
        assert_eq!(clip_output("court".into()), "court");
    }
}
