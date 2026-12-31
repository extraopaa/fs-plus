//! Fenêtres de connexion (OAuth MCP de l'application) : `window.open('about:blank', 'mcp-oauth')`.
//! L'application Tauri refuse les fenêtres contextuelles ; FS Plus ouvre une vraie fenêtre
//! WebView2 dans le même environnement et la donne comme nouvelle fenêtre à la page. La
//! connexion (ElevenLabs, Notion, serveur personnalisé...) s'affiche et se termine normalement.

use std::cell::RefCell;
use std::collections::HashMap;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    take_pwstr, CreateCoreWebView2ControllerCompletedHandler, NewWindowRequestedEventHandler,
    WindowCloseRequestedEventHandler,
};
use windows::core::{w, Interface, PWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::HBRUSH;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::WindowsAndMessaging::*;

/// Seule la page vide des fenêtres de connexion est reprise en WebView2.
fn login_window(url: &str) -> bool {
    url.is_empty() || url.starts_with("about:")
}

/// Liens externes (`target="_blank"` ou `window.open("https://...")`) à ouvrir dans le navigateur.
fn external_link(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    if lower.starts_with("mailto:") {
        return true;
    }
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return false;
    }
    !lower.contains("://tauri.localhost") && !lower.contains("://ipc.localhost")
}

thread_local! {
    /// Contrôleurs des fenêtres ouvertes, gardés le temps de la fenêtre.
    static POPUPS: RefCell<HashMap<isize, ICoreWebView2Controller>> = RefCell::new(HashMap::new());
}

/// Appelé depuis `window.rs` sur le fil de la fenêtre, pour chaque `window.open` ou lien externe.
pub fn request(args: &ICoreWebView2NewWindowRequestedEventArgs) {
    unsafe {
        let mut uri = PWSTR::null();
        let url = if args.Uri(&mut uri).is_ok() {
            take_pwstr(uri)
        } else {
            String::new()
        };
        if external_link(&url) {
            let _ = args.SetHandled(true);
            if let Err(error) = crate::oauth::open_browser(&url) {
                crate::log::line(&format!("lien externe : {error}"));
            }
            return;
        }
        if !login_window(&url) {
            return;
        }
        if let Err(error) = open(args) {
            crate::log::line(&format!("fenêtre de connexion : {error}"));
        }
    }
}

unsafe fn open(args: &ICoreWebView2NewWindowRequestedEventArgs) -> windows::core::Result<()> {
    let deferral = args.GetDeferral()?;
    let Some(env) = crate::companion::get_env() else {
        finish(args, &deferral, None);
        return Ok(());
    };
    let (width, height) = size(args);
    let hwnd = match create_window(width, height) {
        Ok(hwnd) => hwnd,
        Err(error) => {
            crate::log::line(&format!("fenêtre de connexion : {error}"));
            finish(args, &deferral, None);
            return Ok(());
        }
    };
    let later_args = args.clone();
    let later_deferral = deferral.clone();
    let handler = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(
        move |result, controller| {
            let view = match (result, controller) {
                (Ok(()), Some(controller)) => ready(controller, hwnd),
                (Err(error), _) => Err(error),
                (Ok(()), None) => Err(windows::core::Error::empty()),
            };
            match view {
                Ok(view) => finish(&later_args, &later_deferral, Some(&view)),
                Err(error) => {
                    crate::log::line(&format!("fenêtre de connexion : {error}"));
                    let _ = DestroyWindow(hwnd);
                    finish(&later_args, &later_deferral, None);
                }
            }
            Ok(())
        },
    ));
    if let Err(error) = env.CreateCoreWebView2Controller(hwnd, &handler) {
        crate::log::line(&format!("fenêtre de connexion : {error}"));
        let _ = DestroyWindow(hwnd);
        finish(args, &deferral, None);
    }
    Ok(())
}

/// Rend la fenêtre à la page, ou refuse proprement si elle n'a pas pu être créée.
unsafe fn finish(
    args: &ICoreWebView2NewWindowRequestedEventArgs,
    deferral: &ICoreWebView2Deferral,
    view: Option<&ICoreWebView2>,
) {
    let _ = args.SetHandled(true);
    if let Some(view) = view {
        if let Err(error) = args.SetNewWindow(view) {
            crate::log::line(&format!("fenêtre de connexion : {error}"));
        }
    }
    let _ = deferral.Complete();
}

unsafe fn size(args: &ICoreWebView2NewWindowRequestedEventArgs) -> (u32, u32) {
    let (mut width, mut height) = (560u32, 720u32);
    if let Ok(features) = args.WindowFeatures() {
        let mut sized = windows::core::BOOL(0);
        if features.HasSize(&mut sized).is_ok() && sized.as_bool() {
            let (mut w, mut h) = (0u32, 0u32);
            if features.Width(&mut w).is_ok() && w > 0 {
                width = w;
            }
            if features.Height(&mut h).is_ok() && h > 0 {
                height = h;
            }
        }
    }
    (width, height)
}

unsafe fn create_window(width: u32, height: u32) -> windows::core::Result<HWND> {
    let owner = crate::window::handle();
    let instance: windows::Win32::Foundation::HINSTANCE = GetModuleHandleW(None)?.into();
    let arrow = LoadCursorW(None, IDC_ARROW).unwrap_or_default();
    let class = WNDCLASSW {
        lpfnWndProc: Some(proc),
        hInstance: instance,
        hCursor: arrow,
        // Fond blanc de Windows en attendant la page.
        hbrBackground: HBRUSH(6 as *mut core::ffi::c_void),
        lpszClassName: w!("FsPlusAuth"),
        ..Default::default()
    };
    let _ = RegisterClassW(&class);
    let dpi = if owner.is_invalid() {
        96
    } else {
        GetDpiForWindow(owner).max(96)
    };
    let scale = dpi as f64 / 96.0;
    let width = (width.clamp(360, 1600) as f64 * scale).round() as i32;
    let height = (height.clamp(420, 1400) as f64 * scale).round() as i32;
    let mut rect = RECT::default();
    let (mut x, mut y) = (CW_USEDEFAULT, CW_USEDEFAULT);
    if !owner.is_invalid() && GetWindowRect(owner, &mut rect).is_ok() && rect.right > rect.left {
        x = rect.left + ((rect.right - rect.left - width) / 2).max(0);
        y = rect.top + ((rect.bottom - rect.top - height) / 2).max(0);
    }
    CreateWindowExW(
        WINDOW_EX_STYLE(0),
        w!("FsPlusAuth"),
        w!("Connexion"),
        WS_OVERLAPPEDWINDOW,
        x,
        y,
        width,
        height,
        if owner.is_invalid() {
            None
        } else {
            Some(owner)
        },
        None,
        Some(instance),
        None,
    )
}

unsafe fn ready(
    controller: ICoreWebView2Controller,
    hwnd: HWND,
) -> windows::core::Result<ICoreWebView2> {
    let view = controller.CoreWebView2()?;
    let settings = view.Settings()?;
    let _ = settings.SetIsStatusBarEnabled(false);
    if let Ok(controller2) = controller.cast::<ICoreWebView2Controller2>() {
        let _ = controller2.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR {
            A: 255,
            R: 255,
            G: 255,
            B: 255,
        });
    }
    let mut rect = RECT::default();
    let _ = GetClientRect(hwnd, &mut rect);
    controller.SetBounds(rect)?;
    let handle = hwnd.0 as isize;
    POPUPS.with(|map| map.borrow_mut().insert(handle, controller));
    let mut token = 0;
    // `window.close()` dans la page de connexion ferme la fenêtre.
    view.add_WindowCloseRequested(
        &WindowCloseRequestedEventHandler::create(Box::new(move |_, _| {
            let _ = PostMessageW(Some(HWND(handle as *mut _)), WM_CLOSE, WPARAM(0), LPARAM(0));
            Ok(())
        })),
        &mut token,
    )?;
    // Un lien qui demanderait une autre fenêtre s'ouvre dans le navigateur habituel.
    view.add_NewWindowRequested(
        &NewWindowRequestedEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                let mut uri = PWSTR::null();
                args.Uri(&mut uri)?;
                let url = take_pwstr(uri);
                let _ = args.SetHandled(true);
                if url.starts_with("https://") || url.starts_with("http://") {
                    let _ = crate::oauth::open_browser(&url);
                }
            }
            Ok(())
        })),
        &mut token,
    )?;
    let _ = ShowWindow(hwnd, SW_SHOW);
    let _ = SetForegroundWindow(hwnd);
    Ok(view)
}

unsafe extern "system" fn proc(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        WM_SIZE => {
            let controller = POPUPS.with(|map| map.borrow().get(&(window.0 as isize)).cloned());
            if let Some(controller) = controller {
                let width = (lparam.0 as u32 & 0xFFFF) as i32;
                let height = ((lparam.0 as u32 >> 16) & 0xFFFF) as i32;
                let _ = controller.SetBounds(RECT {
                    left: 0,
                    top: 0,
                    right: width,
                    bottom: height,
                });
            }
            LRESULT(0)
        }
        WM_CLOSE => {
            let _ = DestroyWindow(window);
            LRESULT(0)
        }
        WM_DESTROY => {
            let controller = POPUPS.with(|map| map.borrow_mut().remove(&(window.0 as isize)));
            if let Some(controller) = controller {
                let _ = controller.Close();
            }
            LRESULT(0)
        }
        _ => DefWindowProcW(window, message, wparam, lparam),
    }
}

#[cfg(test)]
mod tests {
    use super::login_window;

    #[test]
    fn only_blank_login_windows_are_taken() {
        assert!(login_window("about:blank"));
        assert!(login_window(""));
        assert!(!login_window("https://example.com/"));
        assert!(!login_window("https://tauri.localhost/"));
    }
}
