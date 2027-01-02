//! Contrôle du PC par l'IA, désactivé par défaut.
//!
//! L'IA lance `fsplus ...` avec `run_command`, l'outil de l'application. La page transmet la
//! commande ici : souris, clavier, puis capture d'écran. Rien n'est ouvert sur le réseau.
//! Échap deux fois de suite arrête tout.

mod banner;
mod commands;
mod desk;
mod elements;
mod input;
mod pointer;
mod ring;
mod session;
use std::time::Instant;

use std::sync::{Mutex, Once};
use windows::core::w;
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::*;

type Outcome<T> = Result<T, String>;

const STOPPED: &str = "PC control is off: the user stopped it or did not switch it on. \
    Do not retry. Tell them it is in Settings > PC control (Contrôle du PC).";

/// `off`, `asking`, `ready` ou `stopped`.
static SESSION: Mutex<session::Session> = Mutex::new(session::Session::new());
thread_local! {
    static COMMAND: std::cell::Cell<Option<u64>> = const { std::cell::Cell::new(None) };
}
fn session() -> std::sync::MutexGuard<'static, session::Session> {
    SESSION.lock().unwrap_or_else(|e| e.into_inner())
}

/// Libellé court de l'action en cours, affiché dans le bandeau.
static ACTION: Mutex<String> = Mutex::new(String::new());
/// Réponses qui attendent le fil de la fenêtre, seul autorisé à parler à la page.
static ANSWERS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// État, pour la page.
pub fn status() -> &'static str {
    session().status
}

pub(super) fn set_action(text: &str) {
    if let Ok(mut action) = ACTION.lock() {
        action.clear();
        action.push_str(text);
    }
}

pub(super) fn current_action() -> String {
    let left = session().remaining(Instant::now());
    let action = ACTION.lock().map(|a| a.clone()).unwrap_or_default();
    let label = if !action.is_empty() { action.as_str() }
        else if ring::active() { "IA active" } else { "PC autorisé" };
    format!("{:02}:{:02} · {label}", left / 60, left % 60)
}

fn allowed() -> Outcome<()> {
    let s = session();
    let id = COMMAND.get().unwrap_or(s.generation);
    if s.permitted(id, Instant::now()) && !crate::remote::active() {
        Ok(())
    } else {
        Err(STOPPED.into())
    }
}

/// Aucune reprise automatique, même si une ancienne installation a laissé un marqueur.
pub fn begin() {
    stop("off");
}

pub fn confirm_on() -> bool {
    session().confirm
}

pub fn set_confirm(on: bool) {
    let id = session().generation;
    if !on {
        let style = MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2 | MB_TOPMOST;
        if unsafe { MessageBoxW(None, w!("Désactiver la confirmation des gestes pour cette session uniquement ?"), w!("FS Plus"), style) } != IDYES {
            return crate::window::control_changed();
        }
    }
    let mut s = session();
    if s.generation == id { s.confirm = on; }
    drop(s);
    crate::window::control_changed();
}

/// Demande l'accord de la personne avant une action. La question est posée par Windows :
/// un script de la page ne peut pas répondre à sa place. Vrai seulement si elle accepte.
pub fn confirm(description: &str) -> bool {
    if allowed().is_err() {
        return false;
    }
    let text = format!(
        "L'IA veut :\n{description}\n\nThe AI wants to:\n{description}\n\nAutoriser ? / Allow?"
    );
    let style = MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2 | MB_SETFOREGROUND | MB_TOPMOST;
    let title = windows::core::HSTRING::from("FS Plus");
    let yes = unsafe { MessageBoxW(None, &windows::core::HSTRING::from(text), &title, style) } == IDYES;
    // Arrêt demandé pendant la question : rien n'est fait.
    yes && allowed().is_ok()
}

/// Demandé depuis la page. L'accord est donné dans une fenêtre de Windows : un script de la page
/// ne peut pas répondre à la place de la personne.
pub fn ask(window: HWND) {
    if crate::remote::active() {
        unsafe { MessageBoxW(Some(window), w!("Arrête la télécommande mobile avant d’autoriser le contrôle du PC."), w!("FS Plus"), MB_ICONWARNING); }
        return crate::window::control_changed();
    }
    let id = {
        let mut s = session();
        if matches!(s.status, "asking" | "ready") { return crate::window::control_changed(); }
        s.status = "asking";
        s.generation
    };
    crate::window::control_changed();
    let window = window.0 as isize;
    std::thread::spawn(move || {
        let text = w!("Autoriser le contrôle du PC par l’IA pendant 15 minutes ?\n\nL’IA peut utiliser la souris et le clavier. Les captures d’écran sont envoyées à FranceStudent et au fournisseur du modèle. Ferme les contenus privés.\n\nDouble Échap pour arrêter. Le contrôle ne reprend pas au démarrage.");
        let style = MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2 | MB_SETFOREGROUND;
        let yes = unsafe { MessageBoxW(Some(HWND(window as *mut _)), text, w!("FS Plus"), style) } == IDYES;
        {
            let mut s = session();
            if s.generation != id || s.status != "asking" { return; }
            if !yes || crate::remote::active() || !s.approve(id, Instant::now()) {
                s.stop("off");
                return crate::window::control_changed();
            }
        }
        static RING: Once = Once::new();
        RING.call_once(ring::start);
        static BANNER: Once = Once::new();
        BANNER.call_once(banner::start);
        crate::window::control_changed();
        std::thread::sleep(session::LIFETIME);
        stop_if_current(id);
    });
}

fn stop_if_current(id: u64) {
    let mut s = session();
    if s.generation != id { return; }
    s.stop("stopped");
    drop(s);
    set_action("");
    crate::window::control_changed();
}

pub fn stop(status: &'static str) {
    session().stop(status);
    set_action("");
    crate::window::control_changed();
}

/// Commande de la page : `numéro|fsplus ...`. Chaque commande reçoit une réponse.
pub fn run(message: &str) {
    let Some((id, command)) = message.split_once('|') else {
        return;
    };
    let Ok(id) = id.parse::<u32>() else {
        return;
    };
    let generation = {
        let s = session();
        if s.status == "ready" { Some(s.generation) } else { None }
    };
    let command = command.to_owned();
    std::thread::spawn(move || {
        let _working = ring::Working::new();
        let lower = command.to_ascii_lowercase();
        let timeout_secs = if lower.contains("waitfor") || lower.contains("wait ") {
            35
        } else {
            15
        };
        let (tx, rx) = std::sync::mpsc::channel();
        let cmd = command.clone();
        std::thread::spawn(move || {
            let Some(id) = generation else {
                let _ = tx.send(commands::Answer::failed(STOPPED));
                return;
            };
            COMMAND.set(Some(id));
            let res = std::panic::catch_unwind(|| commands::run(&cmd))
                .unwrap_or_else(|_| commands::Answer::failed("Internal error in this command."));
            let _ = tx.send(res);
        });
        let answer = match rx.recv_timeout(std::time::Duration::from_secs(timeout_secs)) {
            Ok(ans) if generation.is_some_and(|id| session().permitted(id, Instant::now())) => ans,
            Ok(_) => commands::Answer::failed(STOPPED),
            Err(_) => {
                if let Some(id) = generation { stop_if_current(id); }
                crate::log::line(&format!("contrôle du PC : timeout après {timeout_secs}s"));
                commands::Answer::failed(&format!(
                    "This command timed out after {timeout_secs}s. PC control stopped. Do not retry."
                ))
            }
        };
        set_action("");
        let answer = serde_json::json!({
            "id": id,
            "ok": answer.ok,
            "text": answer.text,
            "image": answer.image.map(|i| crate::live::base64(&i)),
        });
        if let Ok(mut answers) = ANSWERS.lock() {
            answers.push(answer.to_string());
        }
        crate::window::pc_answered();
    });
}

/// Réponses à transmettre à la page.
pub fn answers() -> Vec<String> {
    ANSWERS
        .lock()
        .map(|mut a| std::mem::take(&mut *a))
        .unwrap_or_default()
}
