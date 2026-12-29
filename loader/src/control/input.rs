//! Ce que l'IA fait : son propre pointeur et le clavier, à vitesse visible.
//! Le pointeur de l'IA ne déplace jamais la souris de la personne.
//! Aucun envoi vers un terminal, la fenêtre Exécuter ou l'application France Student elle-même.

use super::{allowed, desk, elements, pointer, ring, Outcome};
use std::time::Duration;
use windows::core::w;
use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND, LPARAM, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, OpenClipboard, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

const STEP: Duration = Duration::from_millis(8);
const MK_LBUTTON: usize = 0x0001;
const MK_RBUTTON: usize = 0x0002;
const MK_MBUTTON: usize = 0x0010;
const TERMINALS: [&str; 17] = [
    "windowsterminal",
    "openconsole",
    "conhost",
    "cmd",
    "powershell",
    "powershell_ise",
    "pwsh",
    "wt",
    "wezterm",
    "wezterm-gui",
    "alacritty",
    "mintty",
    "wsl",
    "tabby",
    "hyper",
    "conemu",
    "regedit",
];

/// Fenêtres où l'IA n'écrit ni ne clique.
fn check(window: HWND) -> Outcome<()> {
    let root = unsafe { GetAncestor(window, GA_ROOT) };
    if root == crate::window::handle() {
        return Err(
            "This is the France Student app itself, which you must not control. \
      Open or focus the window you need with open_app or focus_window."
                .into(),
        );
    }
    let class = desk::class(root);
    let program = desk::program(root);
    let console = ["ConsoleWindowClass", "CASCADIA_HOSTING_WINDOW_CLASS"].contains(&class.as_str());
    let run = class == "#32770"
        && program == "explorer"
        && unsafe { FindWindowExW(Some(root), None, w!("ComboBox"), None) }.is_ok();
    if console || run || TERMINALS.contains(&program.as_str()) {
        return Err(
            "Terminals, the registry editor and the Run box are off limits for these \
      tools. Do it another way, or give the user the command to run themselves."
                .into(),
        );
    }
    Ok(())
}

fn active() -> Outcome<()> {
    allowed()?;
    check(unsafe { GetForegroundWindow() })
}

fn send(inputs: &[INPUT]) -> Outcome<()> {
    let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err("Windows refused the input. An administrator prompt or the lock screen may be open: ask the user.".into())
    }
}

fn lp(x: i32, y: i32) -> isize {
    ((y as isize) << 16) | (x as u16 as isize)
}

fn post(window: HWND, message: u32, wp: usize, lparam: isize) -> Outcome<()> {
    unsafe { PostMessageW(Some(window), message, WPARAM(wp), LPARAM(lparam)) }.map_err(|_| {
        "Windows refused the input. An administrator prompt or the lock screen may be open: ask the user."
            .into()
    })
}

/// Amène le pointeur de l'IA au point voulu, assez lentement pour être suivi des yeux.
/// La souris de la personne ne bouge pas.
pub fn glide(to: POINT) -> Outcome<()> {
    let from = pointer::get();
    let distance = ((to.x - from.x) as f64).hypot((to.y - from.y) as f64);
    let steps = (distance / 22.0).clamp(1.0, 45.0) as i32;
    for i in 1..=steps {
        allowed()?;
        let t = i as f64 / steps as f64;
        let t = t * t * (3.0 - 2.0 * t);
        let at = |a: i32, b: i32| a + ((b - a) as f64 * t).round() as i32;
        pointer::set(POINT {
            x: at(from.x, to.x),
            y: at(from.y, to.y),
        });
        std::thread::sleep(STEP);
    }
    pointer::set(to);
    Ok(())
}

/// Fenêtre sous le point, vérifiée (jamais l'app France Student, un terminal, etc.).
fn target(p: POINT) -> Outcome<HWND> {
    allowed()?;
    let window = unsafe { WindowFromPoint(p) };
    if window.0.is_null() {
        return Err("There is no window at this point.".into());
    }
    check(window)?;
    Ok(window)
}

fn client(window: HWND, p: POINT) -> (i32, i32) {
    let mut c = p;
    unsafe {
        let _ = ScreenToClient(window, &mut c);
    }
    (c.x, c.y)
}

/// Met la fenêtre au premier plan, comme un vrai clic, pour que le clavier aille ensuite
/// dans la bonne fenêtre. La souris de la personne ne bouge pas.
fn front(window: HWND) -> Outcome<()> {
    unsafe {
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        if GetForegroundWindow() != window {
            if !SetForegroundWindow(window).as_bool() || GetForegroundWindow() != window {
                // Windows n'accepte qu'après une touche venue de nous.
                send(&[stroke(VK_MENU, false), stroke(VK_MENU, true)])?;
                let _ = SetForegroundWindow(window);
            }
            std::thread::sleep(Duration::from_millis(150));
        }
        if GetForegroundWindow() != window {
            return Err("Windows kept another window in front. Click its taskbar button.".into());
        }
    }
    Ok(())
}

fn move_to(window: HWND, p: POINT, flags: usize) -> Outcome<()> {
    let (x, y) = client(window, p);
    post(window, WM_MOUSEMOVE, flags, lp(x, y))
}

/// Amène le pointeur de l'IA au point sans cliquer (survol).
pub fn hover(p: POINT) -> Outcome<()> {
    target(p)?;
    glide(p)?;
    // Ce qui est sous le pointeur a pu changer pendant le trajet.
    let window = target(p)?;
    move_to(window, p, 0)
}

pub fn click(p: POINT, button: &str, count: i32) -> Outcome<()> {
    let (down, up, dbl, flag) = match button {
        "left" => (WM_LBUTTONDOWN, WM_LBUTTONUP, Some(WM_LBUTTONDBLCLK), MK_LBUTTON),
        "right" => (WM_RBUTTONDOWN, WM_RBUTTONUP, None, MK_RBUTTON),
        "middle" => (WM_MBUTTONDOWN, WM_MBUTTONUP, None, MK_MBUTTON),
        _ => return Err("button must be left, right or middle.".into()),
    };
    target(p)?;
    glide(p)?;
    // Ce qui est sous le pointeur a pu changer pendant le trajet.
    let window = target(p)?;
    let root = unsafe { GetAncestor(window, GA_ROOT) };
    front(root)?;
    let window = target(p)?;
    if elements::modern(window) {
        // Application moderne : l'accessibilité fait le clic, sans la souris réelle.
        if elements::tap(p, button, count)? {
            return Ok(());
        }
    }
    let (x, y) = client(window, p);
    let at = lp(x, y);
    let count = count.clamp(1, 3);
    // Survol avant le clic : certains boutons s'allument au passage.
    post(window, WM_MOUSEMOVE, 0, at)?;
    std::thread::sleep(Duration::from_millis(20));
    for n in 0..count {
        allowed()?;
        let message = if n > 0 { dbl.unwrap_or(down) } else { down };
        ring::pulse();
        post(window, message, flag, at)?;
        std::thread::sleep(Duration::from_millis(40));
        post(window, up, 0, at)?;
        std::thread::sleep(Duration::from_millis(60));
    }
    Ok(())
}

/// Bouton gauche enfoncé le long du chemin. Il est toujours relâché.
pub fn drag(path: &[POINT]) -> Outcome<()> {
    let [first, rest @ ..] = path else {
        return Err("path needs at least two points.".into());
    };
    if rest.is_empty() {
        return Err("path needs at least two points.".into());
    }
    target(*first)?;
    glide(*first)?;
    let window = target(*first)?;
    let root = unsafe { GetAncestor(window, GA_ROOT) };
    front(root)?;
    let window = target(*first)?;
    if elements::modern(window) {
        return Err(
            "This app does not accept the AI pointer for dragging. Use click, scroll or keys instead."
                .into(),
        );
    }
    let (x, y) = client(window, *first);
    post(window, WM_MOUSEMOVE, 0, lp(x, y))?;
    std::thread::sleep(Duration::from_millis(30));
    ring::pulse();
    post(window, WM_LBUTTONDOWN, MK_LBUTTON, lp(x, y))?;
    std::thread::sleep(Duration::from_millis(60));
    let moved = (|| -> Outcome<()> {
        for point in rest {
            // Le pointeur de l'IA suit le chemin ; la fenêtre reçoit les déplacements.
            let from = pointer::get();
            let distance = ((point.x - from.x) as f64).hypot((point.y - from.y) as f64);
            let steps = (distance / 22.0).clamp(1.0, 45.0) as i32;
            for i in 1..=steps {
                allowed()?;
                let t = i as f64 / steps as f64;
                let t = t * t * (3.0 - 2.0 * t);
                let at = |a: i32, b: i32| a + ((b - a) as f64 * t).round() as i32;
                let now = POINT {
                    x: at(from.x, point.x),
                    y: at(from.y, point.y),
                };
                pointer::set(now);
                let (cx, cy) = client(window, now);
                post(window, WM_MOUSEMOVE, MK_LBUTTON, lp(cx, cy))?;
                std::thread::sleep(STEP);
            }
            pointer::set(*point);
        }
        Ok(())
    })();
    std::thread::sleep(Duration::from_millis(60));
    let last = *path.last().unwrap_or(first);
    let (lx, ly) = client(window, last);
    let up = post(window, WM_LBUTTONUP, 0, lp(lx, ly));
    moved?;
    up?;
    Ok(())
}

pub fn scroll(p: POINT, direction: &str, amount: i32) -> Outcome<()> {
    let (message, sign) = match direction {
        "up" => (WM_MOUSEWHEEL, 120i16),
        "down" => (WM_MOUSEWHEEL, -120),
        "right" => (WM_MOUSEHWHEEL, 120),
        "left" => (WM_MOUSEHWHEEL, -120),
        _ => return Err("direction must be up, down, left or right.".into()),
    };
    target(p)?;
    glide(p)?;
    // Ce qui est sous le pointeur a pu changer pendant le trajet.
    let window = target(p)?;
    let root = unsafe { GetAncestor(window, GA_ROOT) };
    front(root)?;
    let window = target(p)?;
    if elements::modern(window) {
        if elements::scroll_at(p, direction, amount)? {
            return Ok(());
        }
    }
    // La fenêtre sous le point reçoit la molette (coordonnées écran dans lParam).
    let at = lp(p.x, p.y);
    let delta = ((sign as u16 as usize) << 16) & 0xffff_ffff;
    for _ in 0..amount.clamp(1, 30) {
        allowed()?;
        post(window, message, delta, at)?;
        std::thread::sleep(Duration::from_millis(30));
    }
    Ok(())
}

fn key(code: u16, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(code),
                wScan: scan,
                dwFlags: flags,
                ..Default::default()
            },
        },
    }
}

fn stroke(code: VIRTUAL_KEY, up: bool) -> INPUT {
    // Touches du pavé de navigation, à distinguer du pavé numérique.
    let far = [
        VK_LEFT, VK_RIGHT, VK_UP, VK_DOWN, VK_HOME, VK_END, VK_PRIOR, VK_NEXT, VK_INSERT,
        VK_DELETE, VK_LWIN, VK_APPS,
    ];
    let mut flags = KEYBD_EVENT_FLAGS(0);
    if far.contains(&code) {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    if up {
        flags |= KEYEVENTF_KEYUP;
    }
    let scan = unsafe { MapVirtualKeyW(code.0 as u32, MAPVK_VK_TO_VSC) } as u16;
    key(code.0, scan, flags)
}

pub fn write(text: &str) -> Outcome<()> {
    active()?;
    if super::elements::focused_password() {
        return Err("This is a password field: ask the user to type it themselves.".into());
    }
    if text.chars().count() > 5000 {
        return Err("Type at most 5000 characters at a time.".into());
    }
    let window = unsafe { GetForegroundWindow() };
    for (i, c) in text.replace("\r\n", "\n").chars().enumerate() {
        allowed()?;
        if unsafe { GetForegroundWindow() } != window {
            return Err(format!(
                "Another window came to the front after {i} characters, so typing stopped."
            ));
        }
        let special = match c {
            '\n' => Some(VK_RETURN),
            '\t' => Some(VK_TAB),
            c if c.is_control() => continue,
            _ => None,
        };
        if let Some(code) = special {
            send(&[stroke(code, false), stroke(code, true)])?;
        } else {
            for unit in c.encode_utf16(&mut [0; 2]) {
                send(&[
                    key(0, *unit, KEYEVENTF_UNICODE),
                    key(0, *unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP),
                ])?;
            }
        }
        std::thread::sleep(STEP);
    }
    Ok(())
}

// --- Presse-papiers ----------------------------------------------------------------------

/// Format CF_UNICODETEXT.
const UNICODE_TEXT: u32 = 13;

fn with_clipboard<T>(action: impl FnOnce() -> Outcome<T>) -> Outcome<T> {
    for _ in 0..8 {
        if unsafe { OpenClipboard(None) }.is_ok() {
            let result = action();
            let _ = unsafe { CloseClipboard() };
            return result;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    Err("The clipboard is busy. Try again.".into())
}

fn clipboard_text() -> Option<String> {
    with_clipboard(|| {
        let handle = unsafe { GetClipboardData(UNICODE_TEXT) }
            .map_err(|_| "No text in the clipboard.".to_string())?;
        let memory = HGLOBAL(handle.0);
        let pointer = unsafe { GlobalLock(memory) } as *const u16;
        if pointer.is_null() {
            return Err("The clipboard text cannot be read.".to_string());
        }
        let mut length = 0usize;
        while length < 1_000_000 && unsafe { *pointer.add(length) } != 0 {
            length += 1;
        }
        let wide = unsafe { std::slice::from_raw_parts(pointer, length) };
        let text = String::from_utf16_lossy(wide);
        let _ = unsafe { GlobalUnlock(memory) };
        Ok(text)
    })
    .ok()
}

fn set_clipboard(text: &str) -> Outcome<()> {
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    with_clipboard(|| {
        unsafe { EmptyClipboard() }.map_err(|e| format!("Clipboard failed ({e})."))?;
        let bytes = wide.len() * size_of::<u16>();
        let memory = unsafe { GlobalAlloc(GMEM_MOVEABLE, bytes) }
            .map_err(|e| format!("Clipboard failed ({e})."))?;
        let pointer = unsafe { GlobalLock(memory) } as *mut u16;
        if pointer.is_null() {
            return Err("Clipboard failed.".into());
        }
        unsafe {
            std::ptr::copy_nonoverlapping(wide.as_ptr(), pointer, wide.len());
            let _ = GlobalUnlock(memory);
            SetClipboardData(UNICODE_TEXT, Some(HANDLE(memory.0)))
                .map(|_| ())
                .map_err(|e| format!("Clipboard failed ({e})."))
        }
    })
}

/// Colle du texte par le presse-papiers (Ctrl+V), puis remet l'ancien texte.
pub fn paste(text: &str) -> Outcome<()> {
    active()?;
    if super::elements::focused_password() {
        return Err("This is a password field: ask the user to type it themselves.".into());
    }
    let text = text.replace("\r\n", "\n");
    if text.chars().count() > 20_000 {
        return Err("Paste at most 20000 characters at a time.".into());
    }
    let previous = clipboard_text();
    set_clipboard(&text)?;
    let result = press("ctrl+v", 1);
    std::thread::sleep(Duration::from_millis(350));
    if let Some(old) = previous {
        let _ = set_clipboard(&old);
    }
    result
}

fn code(name: &str) -> Option<VIRTUAL_KEY> {
    let known = match name {
        "ctrl" | "control" => VK_CONTROL,
        "shift" => VK_SHIFT,
        "alt" => VK_MENU,
        "win" | "windows" | "super" | "meta" | "cmd" => VK_LWIN,
        "enter" | "return" => VK_RETURN,
        "tab" => VK_TAB,
        "esc" | "escape" => VK_ESCAPE,
        "space" => VK_SPACE,
        "backspace" => VK_BACK,
        "delete" | "del" => VK_DELETE,
        "insert" => VK_INSERT,
        "home" => VK_HOME,
        "end" => VK_END,
        "pageup" | "page_up" => VK_PRIOR,
        "pagedown" | "page_down" => VK_NEXT,
        "left" => VK_LEFT,
        "right" => VK_RIGHT,
        "up" => VK_UP,
        "down" => VK_DOWN,
        "menu" => VK_APPS,
        "plus" => VK_OEM_PLUS,
        "minus" => VK_OEM_MINUS,
        _ => VIRTUAL_KEY(0),
    };
    if known.0 != 0 {
        return Some(known);
    }
    if let Some(n) = name.strip_prefix('f').and_then(|n| n.parse::<u16>().ok()) {
        return (1..=24).contains(&n).then(|| VIRTUAL_KEY(VK_F1.0 + n - 1));
    }
    let mut chars = name.chars();
    let (Some(c), None) = (chars.next(), chars.next()) else {
        return None;
    };
    // Lettres et chiffres ont un code fixe, les autres dépendent du clavier.
    if c.is_ascii_alphanumeric() {
        return Some(VIRTUAL_KEY(c.to_ascii_uppercase() as u16));
    }
    let found = unsafe { VkKeyScanW(u16::try_from(c as u32).ok()?) };
    (found != -1).then_some(VIRTUAL_KEY(found as u16 & 0xFF))
}

fn codes(combination: &str) -> Outcome<Vec<VIRTUAL_KEY>> {
    combination
        .to_lowercase()
        .split('+')
        .map(|name| {
            code(name.trim()).ok_or_else(|| {
                format!("Unknown key \"{name}\". Examples: enter, ctrl+s, alt+f4, shift+tab.")
            })
        })
        .collect()
}

pub fn press(combination: &str, times: i32) -> Outcome<()> {
    let list = codes(combination)?;
    let windows = list.contains(&VK_LWIN);
    if windows && [VK_R, VK_X].iter().any(|k| list.contains(k)) {
        return Err("The Run box is off limits. Use open_app.".into());
    }
    // Un raccourci de Windows ou de changement de fenêtre ne vise pas la fenêtre active.
    let system = windows || list.starts_with(&[VK_MENU, VK_TAB]);
    for _ in 0..times.clamp(1, 50) {
        if system {
            allowed()?;
        } else {
            active()?;
        }
        if list.contains(&VK_ESCAPE) {
            ring::own_escape();
        }
        let down = list.iter().map(|&k| stroke(k, false));
        let up = list.iter().rev().map(|&k| stroke(k, true));
        let pressed = send(&down.collect::<Vec<_>>());
        std::thread::sleep(Duration::from_millis(30));
        send(&up.collect::<Vec<_>>())?;
        pressed?;
        std::thread::sleep(Duration::from_millis(30));
    }
    Ok(())
}

/// Met au premier plan la fenêtre dont le titre contient ce texte.
pub fn focus(title: &str) -> Outcome<String> {
    allowed()?;
    let wanted = title.trim().to_lowercase();
    let list = desk::windows();
    let pool: Vec<&(HWND, String)> = list
        .iter()
        .filter(|(w, _)| *w != crate::window::handle())
        .collect();
    let found = pool
        .iter()
        .copied()
        .find(|(_, t)| !wanted.is_empty() && t.to_lowercase() == wanted)
        .or_else(|| {
            pool.iter()
                .copied()
                .find(|(_, t)| !wanted.is_empty() && t.to_lowercase().starts_with(&wanted))
        })
        .or_else(|| {
            pool.iter()
                .copied()
                .find(|(_, t)| !wanted.is_empty() && t.to_lowercase().contains(&wanted))
        });
    let Some((window, title)) = found else {
        let titles: Vec<&str> = list.iter().map(|(_, t)| t.as_str()).collect();
        return Err(format!("No such window. Open: {}", titles.join(" | ")));
    };
    front(*window)?;
    Ok(title.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combinations() {
        assert_eq!(codes("Ctrl+Shift+s").unwrap(), [VK_CONTROL, VK_SHIFT, VK_S]);
        assert_eq!(codes("f12").unwrap(), [VK_F12]);
        assert_eq!(codes("f").unwrap(), [VK_F]);
        assert!(codes("nothing").is_err());
        assert!(codes("f99").is_err());
    }
}
