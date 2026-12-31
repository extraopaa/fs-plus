//! Compagnon de bureau : une petite fenêtre WebView2 transparente, toujours au-dessus des
//! autres fenêtres, qui affiche un personnage de l'application (pets-v2) et suit l'activité
//! de l'IA. Adapté du projet « Compagnon France Student IA (non officiel) » de leo51500
//! (https://github.com/leo51500/Compagnon-France-Student-IA-Non-Officiel).
//!
//! La page de l'application envoie `fsplus:companion:<json>` (`show`, `config`, `state`,
//! `pulse`, `sheet`, `hide`, `resetPos`, `credit`). Le compagnon est une page WebView2 séparée
//! (`companion/companion.html|css|js`) qui parle en JSON : elle envoie les rectangles visibles
//! (région cliquable), les déplacements et les actions du menu ; le natif lui pousse la
//! configuration, les feuilles de sprites (base64) et l'état courant.

use serde_json::{json, Value};
use std::cell::RefCell;
use std::path::PathBuf;
use std::sync::atomic::{AtomicIsize, Ordering::Relaxed};
use std::sync::Mutex;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    take_pwstr, CreateCoreWebView2ControllerCompletedHandler, WebMessageReceivedEventHandler,
};
use windows::core::{w, Interface, Result, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CombineRgn, CreateRectRgn, DeleteObject, GetMonitorInfoW, MonitorFromWindow, SetWindowRgn,
    MONITORINFO, MONITOR_DEFAULTTONEAREST, RGN_OR,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::*;

/// Dimensions logiques de la fenêtre (pixels CSS) : le personnage en bas au centre, la bulle
/// au-dessus, le menu du clic droit autour.
const LOGICAL_W: f64 = 440.0;
const LOGICAL_H: f64 = 420.0;
const CREDIT_URL: &str = "https://github.com/leo51500/Compagnon-France-Student-IA-Non-Officiel";

const HTML: &str = include_str!("companion/companion.html");
const CSS: &str = include_str!("companion/companion.css");
const JS: &str = include_str!("companion/companion.js");

/// Environnement WebView2 de l'application, gardé par `hook.rs` (référence volontairement
/// conservée : le processus vit aussi longtemps que l'addon).
static ENV: AtomicIsize = AtomicIsize::new(0);

#[derive(Clone)]
struct Settings {
    pet: String,
    size: u32,
    bubbles: bool,
    lang: String,
    state: String,
    bubble: String,
    tone: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            pet: "bear".into(),
            size: 120,
            bubbles: true,
            lang: "fr".into(),
            state: "idle".into(),
            bubble: String::new(),
            tone: "info".into(),
        }
    }
}

static SETTINGS: Mutex<Option<Settings>> = Mutex::new(None);

fn settings() -> Settings {
    SETTINGS
        .lock()
        .ok()
        .and_then(|s| s.clone())
        .unwrap_or_default()
}

fn update_settings<T>(change: impl FnOnce(&mut Settings) -> T) -> T {
    let mut guard = SETTINGS.lock().unwrap_or_else(|e| e.into_inner());
    let state = guard.get_or_insert_with(Settings::default);
    change(state)
}

static WANTED_SHOWN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

thread_local! {
    static UI: RefCell<Option<Ui>> = const { RefCell::new(None) };
    static CREATING: RefCell<Option<HWND>> = const { RefCell::new(None) };
}

struct Ui {
    hwnd: HWND,
    // Gardé en vie : sans référence au contrôleur, WebView2 détruit la page.
    _controller: ICoreWebView2Controller,
    webview: ICoreWebView2,
    ready: bool,
    shown: bool,
    width: i32,
    height: i32,
}

/// Environnement WebView2 de l'application, transmis par `hook.rs` au démarrage de la page.
pub fn environment(env: &ICoreWebView2Environment) {
    if ENV.load(Relaxed) != 0 {
        return;
    }
    ENV.store(env.clone().into_raw() as isize, Relaxed);
}

/// Copie de l'environnement gardé (l'original reste en place).
pub(crate) unsafe fn get_env() -> Option<ICoreWebView2Environment> {
    let raw = ENV.load(Relaxed);
    if raw == 0 {
        return None;
    }
    let borrowed = ICoreWebView2Environment::from_raw(raw as *mut core::ffi::c_void);
    let copy = borrowed.clone();
    std::mem::forget(borrowed);
    Some(copy)
}

fn data_dir() -> Option<PathBuf> {
    crate::log::dir()
}

fn cache_file(pet: &str, kind: &str) -> Option<PathBuf> {
    if pet.is_empty()
        || pet.len() > 40
        || !pet
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        || !matches!(kind, "directions" | "reactions")
    {
        return None;
    }
    Some(
        data_dir()?
            .join("companion")
            .join("cache")
            .join(format!("{pet}-{kind}.webp")),
    )
}

fn pos_file() -> Option<PathBuf> {
    Some(data_dir()?.join("companion.json"))
}

// --- Base64 (sans dépendance) -----------------------------------------------------------------

fn b64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[(n >> 18) as usize & 63] as char);
        out.push(TABLE[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            TABLE[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

fn b64_decode(text: &str) -> Option<Vec<u8>> {
    let val = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => (c - b'A') as u32,
            b'a'..=b'z' => (c - b'a') as u32 + 26,
            b'0'..=b'9' => (c - b'0') as u32 + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        })
    };
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let mut acc = 0u32;
    let mut bits = 0u32;
    for &c in text.as_bytes() {
        if c == b'=' || c == b'\n' || c == b'\r' || c == b' ' {
            continue;
        }
        let v = val(c)?;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    Some(out)
}

// --- Messages ---------------------------------------------------------------------------------

fn to_page(value: Value) {
    crate::window::send("companion", &value.to_string());
}

fn reply(id: &Value, result: std::result::Result<(), String>) {
    match result {
        Ok(()) => to_page(json!({ "id": id, "ok": true })),
        Err(error) => to_page(json!({ "id": id, "ok": false, "error": error })),
    }
}

fn to_companion(value: Value) {
    UI.with(|cell| {
        if let Some(ui) = cell.borrow().as_ref() {
            if ui.ready {
                let _ = unsafe { ui.webview.PostWebMessageAsJson(&HSTRING::from(value.to_string())) };
            }
        }
    });
}

fn push_config() {
    let s = settings();
    to_companion(json!({
        "t": "config",
        "pet": s.pet,
        "size": s.size,
        "bubbles": s.bubbles,
        "lang": s.lang,
        "state": s.state,
        "bubble": s.bubble,
        "tone": s.tone,
    }));
}

/// Envoie au compagnon les feuilles du personnage (cache disque) ou demande à la page de les
/// fournir quand elles manquent.
fn ensure_sheets(pet: &str) {
    let mut missing = false;
    for kind in ["directions", "reactions"] {
        let data = cache_file(pet, kind)
            .and_then(|path| std::fs::read(path).ok())
            .filter(|bytes| !bytes.is_empty())
            .map(|bytes| b64_encode(&bytes));
        match data {
            Some(data) => to_companion(json!({ "t": "sheet", "pet": pet, "kind": kind, "data": data })),
            None => missing = true,
        }
    }
    if missing {
        to_page(json!({ "event": "need", "pet": pet }));
    }
}

/// Demande de la page de l'application : `{"op": "...", ...}` (fil de la fenêtre).
pub fn receive(value: &str) {
    let Ok(request) = serde_json::from_str::<Value>(value) else {
        return;
    };
    let op = request["op"].as_str().unwrap_or_default();
    let id = request.get("id").cloned().unwrap_or(Value::Null);
    let text = |key: &str| request[key].as_str().unwrap_or_default().to_owned();
    let result: std::result::Result<(), String> = (|| {
        match op {
            "show" => {
                apply_config(&request);
                show_window()?;
                Ok(())
            }
            "config" => {
                apply_config(&request);
                let s = settings();
                push_config();
                ensure_sheets(&s.pet);
                Ok(())
            }
            "state" => {
                let state = text("state");
                let bubble = text("bubble");
                let tone = text("tone");
                update_settings(|s| {
                    s.state = if state.is_empty() { "idle".into() } else { state };
                    s.bubble = bubble;
                    s.tone = if tone.is_empty() { "info".into() } else { tone };
                });
                let s = settings();
                to_companion(json!({ "t": "state", "state": s.state, "bubble": s.bubble, "tone": s.tone }));
                Ok(())
            }
            "pulse" => {
                let frame = request["frame"].as_u64().unwrap_or(0);
                if frame == 1 || frame == 4 {
                    to_companion(json!({ "t": "pulse", "frame": frame }));
                }
                Ok(())
            }
            "sheet" => {
                let pet = text("pet");
                let kind = text("kind");
                let data = text("data");
                save_sheet(&pet, &kind, &data);
                Ok(())
            }
            "hide" => {
                hide_window();
                Ok(())
            }
            "resetPos" => {
                reset_position();
                Ok(())
            }
            "credit" => {
                open_credit();
                Ok(())
            }
            _ => Err("Demande inconnue.".into()),
        }
    })();
    if id.is_null() {
        if let Err(error) = result {
            crate::log::line(&format!("compagnon : {error}"));
        }
    } else {
        reply(&id, result);
    }
}

fn apply_config(request: &Value) {
    let pet = request["pet"].as_str().map(str::to_owned);
    let size = request["size"].as_u64().map(|n| n.clamp(64, 280) as u32);
    let bubbles = request["bubbles"].as_bool();
    let lang = request["lang"].as_str().map(str::to_owned);
    update_settings(|s| {
        if let Some(pet) = pet.filter(|p| !p.is_empty()) {
            s.pet = pet;
        }
        if let Some(size) = size {
            s.size = size;
        }
        if let Some(bubbles) = bubbles {
            s.bubbles = bubbles;
        }
        if let Some(lang) = lang.filter(|l| l == "fr" || l == "en") {
            s.lang = lang;
        }
    });
}

fn save_sheet(pet: &str, kind: &str, data: &str) {
    let Some(path) = cache_file(pet, kind) else {
        return;
    };
    if data.len() > 4 * 1024 * 1024 {
        return;
    }
    let Some(bytes) = b64_decode(data) else {
        crate::log::line("compagnon : feuille illisible");
        return;
    };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Err(error) = std::fs::write(&path, &bytes) {
        crate::log::line(&format!("compagnon : cache {pet}-{kind} : {error}"));
        return;
    }
    if settings().pet == pet {
        to_companion(json!({ "t": "sheet", "pet": pet, "kind": kind, "data": data }));
    }
}

// --- Messages du compagnon (fil de la fenêtre) ------------------------------------------------

fn on_companion_message(text: &str) {
    let Ok(msg) = serde_json::from_str::<Value>(text) else {
        return;
    };
    let hwnd = UI.with(|cell| cell.borrow().as_ref().map(|ui| ui.hwnd));
    let Some(hwnd) = hwnd else {
        return;
    };
    match msg["t"].as_str().unwrap_or_default() {
        "ready" => {
            UI.with(|cell| {
                if let Some(ui) = cell.borrow_mut().as_mut() {
                    ui.ready = true;
                }
            });
            push_config();
            let s = settings();
            ensure_sheets(&s.pet);
        }
        "region" => {
            let rects: Vec<[i32; 4]> = msg["rects"]
                .as_array()
                .map(|list| {
                    list.iter()
                        .filter_map(|r| {
                            let v = r.as_array()?;
                            Some([
                                v.first()?.as_f64()? as i32,
                                v.get(1)?.as_f64()? as i32,
                                v.get(2)?.as_f64()? as i32,
                                v.get(3)?.as_f64()? as i32,
                            ])
                        })
                        .collect()
                })
                .unwrap_or_default();
            unsafe { apply_region(hwnd, &rects) };
        }
        "drag" => {
            let dx = msg["dx"].as_f64().unwrap_or(0.0) as i32;
            let dy = msg["dy"].as_f64().unwrap_or(0.0) as i32;
            if dx != 0 || dy != 0 {
                unsafe {
                    let mut r = RECT::default();
                    if GetWindowRect(hwnd, &mut r).is_ok() {
                        let _ = SetWindowPos(
                            hwnd,
                            None,
                            r.left + dx,
                            r.top + dy,
                            0,
                            0,
                            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
                        );
                    }
                }
            }
        }
        "dragEnd" => unsafe { clamp_window(hwnd) },
        "openSettings" => to_page(json!({ "event": "openSettings" })),
        "hide" => {
            hide_window();
            to_page(json!({ "event": "hidden" }));
        }
        "credit" => open_credit(),
        "log" => {
            let line: String = msg["msg"].as_str().unwrap_or_default().chars().take(400).collect();
            crate::log::line(&format!("compagnon (page) : {line}"));
        }
        _ => {}
    }
}

fn open_credit() {
    let url = HSTRING::from(CREDIT_URL);
    unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            PCWSTR(url.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
    }
}

// --- Fenêtre et région ------------------------------------------------------------------------

unsafe fn apply_region(hwnd: HWND, rects: &[[i32; 4]]) {
    let mut region = CreateRectRgn(0, 0, 1, 1);
    // Une région vide rendrait la fenêtre invisible : un pixel suffit. Les clics traversent
    // alors la fenêtre vers ce qui est derrière.
    let mut acc: Option<windows::Win32::Graphics::Gdi::HRGN> = None;
    for [x, y, w, h] in rects {
        if *w <= 0 || *h <= 0 {
            continue;
        }
        let part = CreateRectRgn(*x, *y, x.saturating_add(*w), y.saturating_add(*h));
        if part.is_invalid() {
            continue;
        }
        match acc {
            None => acc = Some(part),
            Some(total) => {
                let _ = CombineRgn(Some(total), Some(total), Some(part), RGN_OR);
                let _ = DeleteObject(part.into());
            }
        }
    }
    if let Some(total) = acc {
        region = total;
    }
    let ok = SetWindowRgn(hwnd, Some(region), true);
    if ok == 0 {
        let _ = DeleteObject(region.into());
    }
}

unsafe fn clamp_window(hwnd: HWND) {
    let mut r = RECT::default();
    if GetWindowRect(hwnd, &mut r).is_err() {
        return;
    }
    let w = r.right - r.left;
    let h = r.bottom - r.top;
    let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let (mut left, mut top) = (r.left, r.top);
    if GetMonitorInfoW(monitor, &mut info).as_bool() {
        let work = info.rcWork;
        left = left.clamp(work.left, (work.right - w).max(work.left));
        top = top.clamp(work.top, (work.bottom - h).max(work.top));
        if left != r.left || top != r.top {
            let _ = SetWindowPos(hwnd, None, left, top, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        }
    }
    save_pos(left, top);
}

fn save_pos(x: i32, y: i32) {
    if let Some(path) = pos_file() {
        let _ = std::fs::write(path, json!({ "x": x, "y": y }).to_string());
    }
}

fn load_pos() -> Option<(i32, i32)> {
    let text = std::fs::read_to_string(pos_file()?).ok()?;
    let value: Value = serde_json::from_str(&text).ok()?;
    Some((value["x"].as_i64()? as i32, value["y"].as_i64()? as i32))
}

unsafe fn default_pos(w: i32, h: i32) -> (i32, i32) {
    let mut area = RECT::default();
    let ok = SystemParametersInfoW(
        SPI_GETWORKAREA,
        0,
        Some(&mut area as *mut _ as *mut core::ffi::c_void),
        SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
    )
    .is_ok();
    if ok && area.right > area.left && area.bottom > area.top {
        (
            (area.right - w - 12).max(area.left),
            (area.bottom - h - 8).max(area.top),
        )
    } else {
        (40, 40)
    }
}

fn hide_window() {
    WANTED_SHOWN.store(false, Relaxed);
    CREATING.with(|cell| {
        if let Some(hwnd) = *cell.borrow() {
            unsafe {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
        }
    });
    UI.with(|cell| {
        if let Some(ui) = cell.borrow_mut().as_mut() {
            ui.shown = false;
            unsafe {
                let _ = ShowWindow(ui.hwnd, SW_HIDE);
            }
        }
    });
}

fn reset_position() {
    UI.with(|cell| {
        if let Some(ui) = cell.borrow().as_ref() {
            unsafe {
                let (x, y) = default_pos(ui.width, ui.height);
                let _ = SetWindowPos(ui.hwnd, None, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
                save_pos(x, y);
            }
        }
    });
}

/// Montre le compagnon : crée la fenêtre et la page WebView2 au premier appel (sans jamais dupliquer).
fn show_window() -> std::result::Result<(), String> {
    WANTED_SHOWN.store(true, Relaxed);
    if UI.with(|cell| cell.borrow().as_ref().map(|ui| ui.hwnd)).is_some() {
        UI.with(|cell| {
            if let Some(ui) = cell.borrow_mut().as_mut() {
                if !ui.shown {
                    ui.shown = true;
                    unsafe {
                        let _ = ShowWindow(ui.hwnd, SW_SHOWNOACTIVATE);
                    }
                }
            }
        });
        push_config();
        let s = settings();
        ensure_sheets(&s.pet);
        return Ok(());
    }
    if CREATING.with(|cell| cell.borrow().is_some()) {
        return Ok(());
    }
    unsafe { create_window() }
}

unsafe fn create_window() -> std::result::Result<(), String> {
    let Some(env) = get_env() else {
        return Err("Environnement WebView2 indisponible.".into());
    };
    let parent = crate::window::handle();
    let dpi = if parent.is_invalid() {
        96
    } else {
        GetDpiForWindow(parent).max(96)
    };
    let scale = dpi as f64 / 96.0;
    let width = (LOGICAL_W * scale).round() as i32;
    let height = (LOGICAL_H * scale).round() as i32;

    let instance: windows::Win32::Foundation::HINSTANCE = GetModuleHandleW(None)
        .map_err(|e| e.to_string())?
        .into();
    let class = WNDCLASSW {
        lpfnWndProc: Some(proc),
        hInstance: instance,
        lpszClassName: w!("FsPlusCompagnon"),
        ..Default::default()
    };
    let _ = RegisterClassW(&class);

    let (mut x, mut y) = load_pos().unwrap_or_else(|| default_pos(width, height));
    // Position enregistrée hors écran (écran débranché) : retour à la place par défaut.
    let monitor = windows::Win32::Graphics::Gdi::MonitorFromPoint(
        windows::Win32::Foundation::POINT { x: x + width / 2, y: y + height / 2 },
        windows::Win32::Graphics::Gdi::MONITOR_DEFAULTTONULL,
    );
    if monitor.is_invalid() {
        let (dx, dy) = default_pos(width, height);
        x = dx;
        y = dy;
    }

    // WS_EX_NOREDIRECTIONBITMAP : pas de surface GDI derrière la page ; DWM ne compose que le
    // rendu DirectComposition de WebView2 (fond alpha 0 autour du personnage).
    let window = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_NOREDIRECTIONBITMAP,
        w!("FsPlusCompagnon"),
        w!("FS Plus — Compagnon"),
        WS_POPUP,
        x,
        y,
        width,
        height,
        None,
        None,
        Some(instance),
        None,
    )
    .map_err(|e| format!("Fenêtre du compagnon impossible : {e}"))?;

    // La fenêtre reste « visible » pour WebView2 (région d'un pixel, rien à l'écran) dès sa
    // création : sinon Chromium met la page en pause (document.hidden) et ne dessine rien.
    CREATING.with(|cell| {
        *cell.borrow_mut() = Some(window);
    });
    let tiny = CreateRectRgn(0, 0, 1, 1);
    let _ = SetWindowRgn(window, Some(tiny), false);
    let _ = ShowWindow(window, SW_SHOWNOACTIVATE);

    let handle = window.0 as isize;
    let width = width;
    let height = height;
    let handler = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(
        move |result, controller| {
            let hwnd = HWND(handle as *mut core::ffi::c_void);
            CREATING.with(|cell| {
                if *cell.borrow() == Some(hwnd) {
                    *cell.borrow_mut() = None;
                }
            });
            let Some(controller) = controller else {
                crate::log::line(&format!("compagnon : page indisponible ({result:?})"));
                let _ = DestroyWindow(hwnd);
                return Ok(());
            };
            let setup: Result<()> = (|| {
                let view = controller.CoreWebView2()?;
                let settings = view.Settings()?;
                let _ = settings.SetAreDefaultContextMenusEnabled(false);
                let _ = settings.SetAreDevToolsEnabled(false);
                let _ = settings.SetIsStatusBarEnabled(false);
                let _ = settings.SetIsZoomControlEnabled(false);
                let _ = settings.SetAreDefaultScriptDialogsEnabled(false);
                let _ = settings.SetIsBuiltInErrorPageEnabled(false);
                let _ = settings.SetIsWebMessageEnabled(true);
                if let Ok(s3) = settings.cast::<ICoreWebView2Settings3>() {
                    let _ = s3.SetAreBrowserAcceleratorKeysEnabled(false);
                }
                controller
                    .cast::<ICoreWebView2Controller2>()?
                    .SetDefaultBackgroundColor(COREWEBVIEW2_COLOR {
                        A: 0,
                        R: 0,
                        G: 0,
                        B: 0,
                    })?;
                controller.SetBounds(RECT {
                    left: 0,
                    top: 0,
                    right: width,
                    bottom: height,
                })?;
                let mut token = 0;
                view.add_WebMessageReceived(
                    &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                        let Some(args) = args else {
                            return Ok(());
                        };
                        let mut text = PWSTR::null();
                        if args.TryGetWebMessageAsString(&mut text).is_ok() {
                            let message = take_pwstr(text);
                            on_companion_message(&message);
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
                let want = WANTED_SHOWN.load(Relaxed);
                UI.with(|cell| {
                    if let Some(old) = cell.borrow_mut().take() {
                        if old.hwnd != hwnd {
                            let _ = DestroyWindow(old.hwnd);
                        }
                    }
                    *cell.borrow_mut() = Some(Ui {
                        hwnd,
                        _controller: controller.clone(),
                        webview: view.clone(),
                        ready: false,
                        shown: want,
                        width,
                        height,
                    });
                });
                if !want {
                    let _ = ShowWindow(hwnd, SW_HIDE);
                }
                let html = HTML.replace("/*CSS*/", CSS).replace("/*JS*/", JS);
                view.NavigateToString(&HSTRING::from(html))?;
                Ok(())
            })();
            if let Err(error) = setup {
                crate::log::line(&format!("compagnon : page impossible : {error}"));
                UI.with(|cell| {
                    *cell.borrow_mut() = None;
                });
                let _ = DestroyWindow(hwnd);
            }
            Ok(())
        },
    ));
    if let Err(e) = env.CreateCoreWebView2Controller(window, &handler) {
        CREATING.with(|cell| {
            if *cell.borrow() == Some(window) {
                *cell.borrow_mut() = None;
            }
        });
        let _ = DestroyWindow(window);
        return Err(format!("Page du compagnon impossible : {e}"));
    }
    crate::log::line("compagnon : fenêtre créée");
    Ok(())
}

unsafe extern "system" fn proc(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        // Fond transparent : la page WebView2 dessine elle-même (alpha 0 autour du personnage).
        WM_ERASEBKGND => LRESULT(1),
        WM_CLOSE => {
            WANTED_SHOWN.store(false, Relaxed);
            let _ = ShowWindow(window, SW_HIDE);
            UI.with(|cell| {
                if let Some(ui) = cell.borrow_mut().as_mut() {
                    ui.shown = false;
                }
            });
            LRESULT(0)
        }
        WM_DESTROY => {
            CREATING.with(|cell| {
                if *cell.borrow() == Some(window) {
                    *cell.borrow_mut() = None;
                }
            });
            UI.with(|cell| {
                if cell.borrow().as_ref().map(|u| u.hwnd) == Some(window) {
                    *cell.borrow_mut() = None;
                }
            });
            LRESULT(0)
        }
        _ => DefWindowProcW(window, message, wparam, lparam),
    }
}
