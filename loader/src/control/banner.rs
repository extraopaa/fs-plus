//! Bandeau compact style France Student affiché en haut de l'écran pendant que l'IA agit.
//! Pilule sombre fine (#121216), point d'état vert qui respire, action en cours en direct,
//! rappel discret « Échap ×2 » et bouton « Arrêter ». S'écarte automatiquement si le pointeur
//! de l'IA s'approche du haut de l'écran. Invisible dans les captures envoyées à l'IA.

use super::pointer;
use std::cell::RefCell;
use std::time::{Duration, Instant};
use windows::core::{w, Result};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Controls::WM_MOUSELEAVE;
use windows::Win32::UI::HiDpi::*;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

/// Dimensions en pixels logiques (96 ppp), multipliées par l'échelle de l'écran.
const PILL_W: f32 = 344.0;
const PILL_H: f32 = 40.0;
const PILL_R: f32 = PILL_H / 2.0;
/// Marge autour de la pilule : place pour l'ombre portée.
const PAD: f32 = 12.0;
const PAD_BOTTOM: f32 = 14.0;
const PILL_X: f32 = PAD;
const PILL_Y: f32 = PAD;
const BUTTON_W: f32 = 72.0;
const BUTTON_H: f32 = 26.0;
const BUTTON_PAD: f32 = 7.0;
const DOT_R: f32 = 4.0;
const TITLE_X: f32 = 31.0;
const TITLE_W: f32 = 166.0;
const TITLE_H: f32 = 22.0;
const ESC_X: f32 = 202.0;
const ESC_W: f32 = 56.0;
const ESC_H: f32 = 18.0;

#[derive(Clone, Copy)]
struct Area {
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
}

impl Area {
    fn w(&self) -> f32 {
        self.x1 - self.x0
    }

    fn h(&self) -> f32 {
        self.y1 - self.y0
    }

    fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.x0 && x <= self.x1 && y >= self.y0 && y <= self.y1
    }
}

/// Tout est calculé en pixels réels de l'écran pour un rendu net à 100, 125 ou 150 %.
#[derive(Clone, Copy)]
struct Layout {
    scale: f32,
    w: i32,
    h: i32,
    pill: Area,
    dot: (f32, f32, f32),
    title_box: (i32, i32, i32, i32),
    esc_box: (i32, i32, i32, i32),
    button: Area,
    button_box: (i32, i32, i32, i32),
}

impl Layout {
    fn new(scale: f32) -> Self {
        let s = scale.max(0.5);
        let pill = Area {
            x0: PILL_X * s,
            y0: PILL_Y * s,
            x1: (PILL_X + PILL_W) * s,
            y1: (PILL_Y + PILL_H) * s,
        };
        let button = Area {
            x1: pill.x1 - BUTTON_PAD * s,
            x0: pill.x1 - BUTTON_PAD * s - BUTTON_W * s,
            y0: pill.y0 + (PILL_H - BUTTON_H) * 0.5 * s,
            y1: pill.y0 + (PILL_H + BUTTON_H) * 0.5 * s,
        };
        let box_of = |x: f32, y: f32, w: f32, h: f32| {
            (
                (x * s).round() as i32,
                (y * s).round() as i32,
                (w * s).round().max(1.0) as i32,
                (h * s).round().max(1.0) as i32,
            )
        };
        Layout {
            scale: s,
            w: ((PILL_W + 2.0 * PAD) * s).round() as i32,
            h: ((PILL_H + PAD + PAD_BOTTOM) * s).round() as i32,
            pill,
            dot: (pill.x0 + 18.0 * s, pill.y0 + PILL_H * 0.5 * s, DOT_R * s),
            title_box: box_of(
                PILL_X + TITLE_X,
                PILL_Y + (PILL_H - TITLE_H) * 0.5,
                TITLE_W,
                TITLE_H,
            ),
            esc_box: box_of(
                PILL_X + ESC_X,
                PILL_Y + (PILL_H - ESC_H) * 0.5,
                ESC_W,
                ESC_H,
            ),
            button,
            button_box: box_of(
                PILL_X + PILL_W - BUTTON_PAD - BUTTON_W,
                PILL_Y + (PILL_H - BUTTON_H) * 0.5,
                BUTTON_W,
                BUTTON_H,
            ),
        }
    }

    fn hit_button(&self, x: i32, y: i32) -> bool {
        self.button.contains(x as f32, y as f32)
    }
}

/// Texte dessiné une fois par GDI sur fond noir, puis lu comme masque de couverture.
struct Mask {
    w: i32,
    h: i32,
    alpha: Vec<u8>,
}

unsafe fn text_mask(
    text: &str,
    size: f32,
    weight: i32,
    w: i32,
    h: i32,
    centered: bool,
) -> Mask {
    let mut alpha = vec![0u8; (w * h) as usize];
    let dc = CreateCompatibleDC(None);
    if dc.is_invalid() {
        return Mask { w, h, alpha };
    }
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w,
            biHeight: -h,
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
    let Ok(bitmap) = CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0) else {
        let _ = DeleteDC(dc);
        return Mask { w, h, alpha };
    };
    let old = SelectObject(dc, bitmap.into());
    let face: Vec<u16> = "Segoe UI\0".encode_utf16().collect();
    let font = CreateFontW(
        -(size.round().max(1.0) as i32),
        0,
        0,
        0,
        weight,
        0,
        0,
        0,
        DEFAULT_CHARSET,
        OUT_TT_PRECIS,
        CLIP_DEFAULT_PRECIS,
        ANTIALIASED_QUALITY,
        0,
        windows::core::PCWSTR(face.as_ptr()),
    );
    let old_font = SelectObject(dc, font.into());
    let _ = SetBkMode(dc, TRANSPARENT);
    let _ = SetTextColor(dc, COLORREF(0x00FF_FFFF));
    let mut wide: Vec<u16> = text.encode_utf16().collect();
    let mut rect = RECT {
        left: 0,
        top: 0,
        right: w,
        bottom: h,
    };
    let mut flags = DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX | DT_END_ELLIPSIS;
    if centered {
        flags |= DT_CENTER;
    }
    DrawTextW(dc, &mut wide, &mut rect, flags);
    if !bits.is_null() {
        let pixels = std::slice::from_raw_parts(bits as *const u32, (w * h) as usize);
        for (i, p) in pixels.iter().enumerate() {
            let r = ((p >> 16) & 0xff) as u8;
            let g = ((p >> 8) & 0xff) as u8;
            let b = (p & 0xff) as u8;
            alpha[i] = r.max(g).max(b);
        }
    }
    SelectObject(dc, old_font);
    SelectObject(dc, old);
    let _ = DeleteObject(font.into());
    let _ = DeleteObject(bitmap.into());
    let _ = DeleteDC(dc);
    Mask { w, h, alpha }
}

struct Texts {
    title: Mask,
    esc: Mask,
    button: Mask,
}

impl Texts {
    unsafe fn build(layout: &Layout, action: &str) -> Self {
        let s = layout.scale;
        let (_, _, tw, th) = layout.title_box;
        let (_, _, ew, eh) = layout.esc_box;
        let (_, _, bw, bh) = layout.button_box;
        let label = if action.trim().is_empty() {
            "IA active"
        } else {
            action.trim()
        };
        Texts {
            title: text_mask(label, 12.5 * s, 600, tw, th, false),
            esc: text_mask("Échap ×2", 10.5 * s, 500, ew, eh, true),
            button: text_mask("Arrêter", 12.0 * s, 600, bw, bh, true),
        }
    }

    unsafe fn set_title(&mut self, layout: &Layout, action: &str) {
        let (_, _, tw, th) = layout.title_box;
        let label = if action.trim().is_empty() {
            "IA active"
        } else {
            action.trim()
        };
        self.title = text_mask(label, 12.5 * layout.scale, 600, tw, th, false);
    }
}

#[inline]
fn smooth(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn sd_round_rect(px: f32, py: f32, a: &Area, radius: f32) -> f32 {
    let cx = (a.x0 + a.x1) * 0.5;
    let cy = (a.y0 + a.y1) * 0.5;
    let hx = a.w() * 0.5 - radius;
    let hy = a.h() * 0.5 - radius;
    let dx = (px - cx).abs() - hx;
    let dy = (py - cy).abs() - hy;
    let outside = (dx.max(0.0).powi(2) + dy.max(0.0).powi(2)).sqrt();
    outside + dx.max(dy).min(0.0) - radius
}

#[inline]
fn cov(d: f32) -> f32 {
    (0.5 - d).clamp(0.0, 1.0)
}

#[inline]
fn over(buf: &mut [u32], i: usize, r: f32, g: f32, b: f32, a: f32) {
    if a <= 0.001 {
        return;
    }
    let a = a.min(1.0);
    let d = buf[i];
    let da = ((d >> 24) & 0xff) as f32 / 255.0;
    let dr = ((d >> 16) & 0xff) as f32;
    let dg = ((d >> 8) & 0xff) as f32;
    let db = (d & 0xff) as f32;
    let inv = 1.0 - a;
    let out_a = a + da * inv;
    let out_r = r * a + dr * inv;
    let out_g = g * a + dg * inv;
    let out_b = b * a + db * inv;
    buf[i] = ((out_a * 255.0).round().clamp(0.0, 255.0) as u32) << 24
        | ((out_r).round().clamp(0.0, 255.0) as u32) << 16
        | ((out_g).round().clamp(0.0, 255.0) as u32) << 8
        | ((out_b).round().clamp(0.0, 255.0) as u32);
}

#[allow(clippy::too_many_arguments)]
fn draw_mask(
    buf: &mut [u32],
    win_w: i32,
    win_h: i32,
    mask: &Mask,
    x: i32,
    y: i32,
    color: (f32, f32, f32),
    alpha: f32,
) {
    for my in 0..mask.h {
        let py = y + my;
        if py < 0 || py >= win_h {
            continue;
        }
        for mx in 0..mask.w {
            let px = x + mx;
            if px < 0 || px >= win_w {
                continue;
            }
            let c = mask.alpha[(my * mask.w + mx) as usize] as f32 / 255.0;
            if c > 0.002 {
                over(
                    buf,
                    (py * win_w + px) as usize,
                    color.0,
                    color.1,
                    color.2,
                    c * alpha,
                );
            }
        }
    }
}

/// Dessine la pilule compacte France Student (alpha prémultiplié 0xAARRGGBB).
fn render(layout: &Layout, texts: &Texts, hover: bool, pressed: bool, phase: f32) -> Vec<u32> {
    let w = layout.w;
    let h = layout.h;
    let s = layout.scale;
    let mut buf = vec![0u32; (w * h) as usize];
    let pill = layout.pill;
    let rad = PILL_R * s;

    // Ombre douce sous la pilule.
    let shadow_area = Area {
        y0: pill.y0 + 2.5 * s,
        y1: pill.y1 + 2.5 * s,
        ..pill
    };
    let sigma = 6.0 * s;
    for py in 0..h {
        let y = py as f32 + 0.5;
        if y < shadow_area.y0 - sigma * 2.2 || y > shadow_area.y1 + sigma * 2.2 {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            let d = sd_round_rect(x, y, &shadow_area, rad);
            let a = 0.42 * smooth(0.5 - d / (sigma * 2.2));
            over(&mut buf, (py * w + px) as usize, 0.0, 0.0, 0.0, a);
        }
    }

    // Fond sombre France Student (#121216) + liseré fin 1 px.
    let thickness = 1.0 * s;
    for py in 0..h {
        let y = py as f32 + 0.5;
        if y < pill.y0 - 1.0 || y > pill.y1 + 1.0 {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            let d = sd_round_rect(x, y, &pill, rad);
            let c = cov(d);
            if c <= 0.0 {
                continue;
            }
            let i = (py * w + px) as usize;
            over(&mut buf, i, 18.0, 18.0, 22.0, c * 0.94);
            let band = (thickness * 0.5 + 0.5 - (d + thickness * 0.5).abs()).clamp(0.0, 1.0);
            if band > 0.0 {
                over(&mut buf, i, 255.0, 255.0, 255.0, band * c * 0.13);
            }
        }
    }

    // Point d'état vert (#22C55E) qui respire doucement.
    let (dx, dy, dr) = layout.dot;
    let pulse = 0.5 + 0.5 * phase.sin();
    let halo_r = dr + (4.5 + 2.0 * pulse) * s;
    for py in 0..h {
        let y = py as f32 + 0.5;
        if (y - dy).abs() > halo_r + 1.0 {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            if (x - dx).abs() > halo_r + 1.0 {
                continue;
            }
            let dist = (x - dx).hypot(y - dy);
            let i = (py * w + px) as usize;
            let halo = (1.0 - (dist - dr) / (halo_r - dr).max(1.0)).clamp(0.0, 1.0);
            if halo > 0.0 {
                over(&mut buf, i, 34.0, 197.0, 94.0, halo * halo * (0.26 + 0.16 * pulse));
            }
            let c = cov(dist - dr);
            if c > 0.0 {
                over(&mut buf, i, 34.0, 197.0, 94.0, c);
            }
        }
    }

    // Libellé en direct de l'action en cours.
    let (tx, ty, _, _) = layout.title_box;
    draw_mask(&mut buf, w, h, &texts.title, tx, ty, (244.0, 244.0, 246.0), 1.0);

    // Rappel discret « Échap ×2 ».
    let (ex, ey, _, _) = layout.esc_box;
    draw_mask(&mut buf, w, h, &texts.esc, ex, ey, (113.0, 113.0, 122.0), 1.0);

    // Bouton « Arrêter » compact, teinte rouge douce au repos, vif au survol.
    let button = layout.button;
    let b_rad = button.h() * 0.5;
    let (fill, border_a, ink) = if pressed {
        ((190.0, 18.0, 60.0), 0.0, (255.0, 255.0, 255.0))
    } else if hover {
        ((225.0, 29.0, 72.0), 0.0, (255.0, 255.0, 255.0))
    } else {
        ((44.0, 20.0, 26.0), 0.34, (252.0, 165.0, 165.0))
    };
    for py in 0..h {
        let y = py as f32 + 0.5;
        if y < button.y0 - 1.0 || y > button.y1 + 1.0 {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            if x < button.x0 - 1.0 || x > button.x1 + 1.0 {
                continue;
            }
            let d = sd_round_rect(x, y, &button, b_rad);
            let c = cov(d);
            if c <= 0.0 {
                continue;
            }
            let i = (py * w + px) as usize;
            over(&mut buf, i, fill.0, fill.1, fill.2, c);
            if border_a > 0.0 {
                let band = (thickness * 0.5 + 0.5 - (d + thickness * 0.5).abs()).clamp(0.0, 1.0);
                over(&mut buf, i, 244.0, 63.0, 94.0, band * c * border_a);
            }
        }
    }
    let (bx, by, _, _) = layout.button_box;
    draw_mask(&mut buf, w, h, &texts.button, bx, by, ink, 1.0);

    buf
}

pub fn start() {
    std::thread::spawn(|| {
        if let Err(e) = unsafe { run() } {
            crate::log::line(&format!("bandeau du contrôle indisponible : {e}"));
        }
    });
}

struct Ui {
    hwnd: HWND,
    hdc: HDC,
    bits: *mut core::ffi::c_void,
    layout: Layout,
    texts: Texts,
    last_action: String,
    hand: HCURSOR,
    arrow: HCURSOR,
    hover: bool,
    pressed: bool,
    pos: POINT,
    phase: f32,
}

thread_local! {
    static UI: RefCell<Option<Ui>> = RefCell::new(None);
}

fn with_ui<R>(f: impl FnOnce(&mut Ui) -> R) -> Option<R> {
    UI.with(|cell| cell.borrow_mut().as_mut().map(f))
}

unsafe fn present(ui: &Ui) {
    if ui.bits.is_null() {
        return;
    }
    let buf = render(&ui.layout, &ui.texts, ui.hover, ui.pressed, ui.phase);
    std::ptr::copy_nonoverlapping(buf.as_ptr(), ui.bits as *mut u32, buf.len());
    let size = SIZE {
        cx: ui.layout.w,
        cy: ui.layout.h,
    };
    let blend = BLENDFUNCTION {
        BlendOp: AC_SRC_OVER as u8,
        SourceConstantAlpha: 255,
        AlphaFormat: AC_SRC_ALPHA as u8,
        ..Default::default()
    };
    let _ = UpdateLayeredWindow(
        ui.hwnd,
        None,
        Some(&ui.pos),
        Some(&size),
        Some(ui.hdc),
        Some(&POINT::default()),
        COLORREF(0),
        Some(&blend),
        ULW_ALPHA,
    );
}

fn redraw() {
    let _ = with_ui(|ui| unsafe { present(ui) });
}

unsafe extern "system" fn proc(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    let point = || {
        let x = (lparam.0 & 0xffff) as i16 as i32;
        let y = ((lparam.0 >> 16) & 0xffff) as i16 as i32;
        (x, y)
    };
    match message {
        WM_MOUSEMOVE => {
            let (x, y) = point();
            let mut changed = false;
            let _ = with_ui(|ui| {
                let over = ui.layout.hit_button(x, y);
                if over != ui.hover {
                    ui.hover = over;
                    changed = true;
                }
                if !over && ui.pressed {
                    ui.pressed = false;
                    changed = true;
                }
                let cursor = if over { ui.hand } else { ui.arrow };
                SetCursor(Some(cursor));
                let mut track = TRACKMOUSEEVENT {
                    cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE,
                    hwndTrack: window,
                    dwHoverTime: 0,
                };
                let _ = TrackMouseEvent(&mut track);
            });
            if changed {
                redraw();
            }
            LRESULT(0)
        }
        WM_MOUSELEAVE => {
            let mut changed = false;
            let _ = with_ui(|ui| {
                if ui.hover || ui.pressed {
                    ui.hover = false;
                    ui.pressed = false;
                    changed = true;
                }
            });
            if changed {
                redraw();
            }
            LRESULT(0)
        }
        WM_SETCURSOR => {
            let over = with_ui(|ui| {
                if ui.hover {
                    SetCursor(Some(ui.hand));
                    true
                } else {
                    SetCursor(Some(ui.arrow));
                    false
                }
            })
            .unwrap_or(false);
            if over {
                return LRESULT(1);
            }
            DefWindowProcW(window, message, wparam, lparam)
        }
        WM_LBUTTONDOWN => {
            let (x, y) = point();
            let mut changed = false;
            let _ = with_ui(|ui| {
                if ui.layout.hit_button(x, y) && !ui.pressed {
                    ui.pressed = true;
                    changed = true;
                    let _ = SetCapture(window);
                }
            });
            if changed {
                redraw();
            }
            LRESULT(0)
        }
        WM_LBUTTONUP => {
            let (x, y) = point();
            let clicked = with_ui(|ui| {
                let was = ui.pressed;
                ui.pressed = false;
                let _ = ReleaseCapture();
                was && ui.layout.hit_button(x, y)
            })
            .unwrap_or(false);
            redraw();
            if clicked {
                super::stop("stopped");
                let _ = ShowWindow(window, SW_HIDE);
            }
            LRESULT(0)
        }
        WM_CLOSE => {
            let _ = ShowWindow(window, SW_HIDE);
            LRESULT(0)
        }
        _ => DefWindowProcW(window, message, wparam, lparam),
    }
}

unsafe fn work_area() -> RECT {
    let mut area = RECT::default();
    let _ = SystemParametersInfoW(
        SPI_GETWORKAREA,
        0,
        Some(&mut area as *mut _ as *mut core::ffi::c_void),
        SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
    );
    area
}

unsafe fn run() -> Result<()> {
    let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    let dpi = GetDpiForSystem().max(96);
    let layout = Layout::new(dpi as f32 / 96.0);
    let texts = Texts::build(&layout, "");

    let instance: HINSTANCE = GetModuleHandleW(None)?.into();
    let arrow = LoadCursorW(None, IDC_ARROW).unwrap_or_default();
    let hand = LoadCursorW(None, IDC_HAND).unwrap_or_default();
    let class = WNDCLASSW {
        lpfnWndProc: Some(proc),
        hInstance: instance,
        hCursor: arrow,
        lpszClassName: w!("FsPlusBanner"),
        ..Default::default()
    };
    let _ = RegisterClassW(&class);
    let window = CreateWindowExW(
        WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        w!("FsPlusBanner"),
        w!("FS Plus"),
        WS_POPUP,
        0,
        0,
        layout.w,
        layout.h,
        None,
        None,
        Some(instance),
        None,
    )?;
    let _ = SetWindowDisplayAffinity(window, WDA_EXCLUDEFROMCAPTURE);

    let dc = CreateCompatibleDC(None);
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: layout.w,
            biHeight: -layout.h,
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
    let bitmap = CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0)?;
    SelectObject(dc, bitmap.into());

    UI.with(|cell| {
        *cell.borrow_mut() = Some(Ui {
            hwnd: window,
            hdc: dc,
            bits,
            layout,
            texts,
            last_action: String::new(),
            hand,
            arrow,
            hover: false,
            pressed: false,
            pos: POINT::default(),
            phase: 0.0,
        });
    });

    let started = Instant::now();
    let mut last_frame = Instant::now() - Duration::from_secs(1);
    let mut shown = false;
    let mut cur_x = 0.0f32;
    let mut base_y = 0i32;

    loop {
        let mut message = MSG::default();
        while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        let wanted = super::status() == "ready";
        if wanted != shown {
            if wanted {
                let area = work_area();
                let x = area.left + (area.right - area.left - layout.w).max(0) / 2;
                let y = area.top + (4.0 * layout.scale).round() as i32;
                cur_x = x as f32;
                base_y = y;
                let action = super::current_action();
                let _ = with_ui(|ui| {
                    ui.hover = false;
                    ui.pressed = false;
                    ui.pos = POINT { x, y };
                    if ui.last_action != action {
                        ui.texts.set_title(&ui.layout, &action);
                        ui.last_action = action;
                    }
                    ui.phase = started.elapsed().as_secs_f32() * std::f32::consts::TAU / 2.2;
                    present(ui);
                });
                let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW;
                let _ = SetWindowPos(window, Some(HWND_TOPMOST), 0, 0, 0, 0, flags);
                let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
            } else {
                let _ = ShowWindow(window, SW_HIDE);
            }
            shown = wanted;
            last_frame = Instant::now();
        }
        if shown {
            // Auto-esquive : si le pointeur de l'IA approche du bandeau centré, il glisse sur le côté.
            let area = work_area();
            let center_x = area.left + (area.right - area.left - layout.w).max(0) / 2;
            let margin = (32.0 * layout.scale).round() as i32;
            let edge_pad = (16.0 * layout.scale).round() as i32;
            let ptr = pointer::get();
            let near_banner = ptr.y <= base_y + layout.h + margin
                && ptr.x >= center_x - margin
                && ptr.x <= center_x + layout.w + margin;
            let target_x = if near_banner {
                let mid = (area.left + area.right) / 2;
                if ptr.x < mid {
                    (area.right - layout.w - edge_pad).max(area.left)
                } else {
                    (area.left + edge_pad).min(area.right - layout.w)
                }
            } else {
                center_x
            };
            let prev_x = cur_x.round() as i32;
            cur_x += (target_x as f32 - cur_x) * 0.28;
            let next_x = cur_x.round() as i32;
            let moved = next_x != prev_x;

            let action = super::current_action();
            let action_changed = with_ui(|ui| ui.last_action != action).unwrap_or(false);

            if moved || action_changed || last_frame.elapsed() >= Duration::from_millis(66) {
                let _ = with_ui(|ui| {
                    ui.pos = POINT {
                        x: next_x,
                        y: base_y,
                    };
                    if ui.last_action != action {
                        ui.texts.set_title(&ui.layout, &action);
                        ui.last_action = action;
                    }
                    ui.phase = started.elapsed().as_secs_f32() * std::f32::consts::TAU / 2.2;
                    present(ui);
                });
                last_frame = Instant::now();
            }
        }
        std::thread::sleep(Duration::from_millis(22));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layout_and_render_cover_pill_and_button() {
        let layout = Layout::new(1.0);
        assert!(layout.hit_button(
            ((layout.button.x0 + layout.button.x1) * 0.5) as i32,
            ((layout.button.y0 + layout.button.y1) * 0.5) as i32,
        ));
        assert!(!layout.hit_button(40, 30));
        let texts = unsafe { Texts::build(&layout, "Clic sur \"Save\"") };
        for (name, hover, pressed, phase) in [
            ("normal", false, false, 0.0),
            ("hover", true, false, 1.6),
            ("pressed", false, true, 0.8),
        ] {
            let buf = render(&layout, &texts, hover, pressed, phase);
            assert_eq!(buf.len(), (layout.w * layout.h) as usize);
            let pill_alpha = (buf[(layout.h / 2 * layout.w + layout.w / 2) as usize] >> 24) & 0xff;
            assert!(pill_alpha > 210, "{name}: pilule pas dessinée ({pill_alpha})");
            let dx = (layout.dot.0 as i32).clamp(0, layout.w - 1);
            let dy = (layout.dot.1 as i32).clamp(0, layout.h - 1);
            let dot = buf[(dy * layout.w + dx) as usize];
            let g = (dot >> 8) & 0xff;
            assert!(g > 140, "{name}: point d'état vert pas dessiné ({g})");
        }
    }
}
