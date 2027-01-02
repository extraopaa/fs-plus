//! Pointeur propre à l'IA : flèche nette style France Student (blanche à contour sombre)
//! avec pastille « IA » compacte et onde de clic (bleu pour clic gauche, ambre pour clic droit).
//! Il laisse passer les clics et n'apparaît pas dans les captures envoyées à l'IA.

use super::pointer;
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::SeqCst};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use windows::core::{w, Result};
use windows::Win32::Foundation::{COLORREF, HWND, POINT, SIZE};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::UI::HiDpi::*;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
use windows::Win32::UI::WindowsAndMessaging::*;

/// Côté de la fenêtre à 100 %, avant mise à l'échelle du DPI.
const SIZE_PX: i32 = 128;
const FRAME: Duration = Duration::from_millis(16);
/// Affichage après le dernier geste, en millisecondes (disparaît vite une fois fini).
const LINGER: u64 = 3_000;
/// Rayon de référence à 100 %, en pixels logiques.
#[allow(dead_code)]
pub(super) const RING: f32 = 20.0;
/// Durée du fondu d'entrée et du fondu de sortie, en secondes.
const FADE_IN: f32 = 0.12;
const FADE_OUT: f32 = 0.22;

/// Contour de la flèche : pointe en (0, 0), vers le bas et la droite.
const ARROW: [(f32, f32); 7] = [
    (0.0, 0.0),
    (0.0, 17.5),
    (4.2, 13.7),
    (7.2, 20.6),
    (10.2, 19.3),
    (7.2, 12.4),
    (12.6, 12.4),
];

static CALLS: AtomicUsize = AtomicUsize::new(0);
/// Fin d'affichage après le dernier appel, en millisecondes depuis le lancement.
static UNTIL: AtomicU64 = AtomicU64::new(0);
/// Fin du clic en cours (déclenche l'onde de clic), en millisecondes depuis le lancement.
static PULSE: AtomicU64 = AtomicU64::new(0);
/// Vrai si le dernier clic était un clic droit (onde ambre).
static PULSE_RIGHT: AtomicBool = AtomicBool::new(false);

fn now() -> u64 {
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_millis() as u64
}

/// Un clic de l'IA : déclenche l'onde visuelle (bleu gauche, ambre droit).
pub fn pulse_kind(right: bool) {
    PULSE_RIGHT.store(right, SeqCst);
    PULSE.store(now() + 55, SeqCst);
}

#[allow(dead_code)]
pub fn pulse() {
    pulse_kind(false);
}

/// Échap pressé par l'IA elle-même : à ne pas prendre pour un arrêt.
static OWN_ESCAPE: AtomicU64 = AtomicU64::new(0);

pub fn own_escape() {
    OWN_ESCAPE.store(now() + 500, SeqCst);
}

/// Appel en cours. Le curseur reste brièvement visible ensuite puis s'efface.
pub struct Working;

impl Working {
    pub fn new() -> Self {
        CALLS.fetch_add(1, SeqCst);
        Self
    }
}

impl Drop for Working {
    fn drop(&mut self) {
        UNTIL.store(now() + LINGER, SeqCst);
        CALLS.fetch_sub(1, SeqCst);
    }
}

/// Le curseur IA est affiché : l'IA travaille ou vient de finir un geste.
pub fn active() -> bool {
    CALLS.load(SeqCst) > 0 || now() < UNTIL.load(SeqCst)
}

pub fn start() {
    now();
    std::thread::spawn(|| {
        if let Err(e) = unsafe { run() } {
            crate::log::line(&format!("pointeur de l'IA indisponible : {e}"));
        }
    });
}

unsafe fn run() -> Result<()> {
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    let scale = (GetDpiForSystem() as f32 / 96.0).clamp(1.0, 4.0);
    let size = (SIZE_PX as f32 * scale).round() as i32;
    let arrow = arrow_mask(size, scale);
    let window = CreateWindowExW(
        WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        w!("STATIC"),
        w!("FS Plus"),
        WS_POPUP,
        0,
        0,
        size,
        size,
        None,
        None,
        None,
        None,
    )?;
    SetWindowDisplayAffinity(window, WDA_EXCLUDEFROMCAPTURE)?;
    let context = CreateCompatibleDC(None);
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: size,
            biHeight: -size,
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut c_void = std::ptr::null_mut();
    let bitmap = CreateDIBSection(Some(context), &info, DIB_RGB_COLORS, &mut bits, None, 0)?;
    SelectObject(context, bitmap.into());
    let pixels = std::slice::from_raw_parts_mut(bits as *mut u32, (size * size) as usize);

    let (mut shown, mut place, mut pulse, mut fade) = (false, (0.0f32, 0.0f32), 1.0f32, 0.0f32);
    let (mut held, mut escaped) = (false, 0);
    let mut last = Instant::now();
    loop {
        let mut message = MSG::default();
        while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
            DispatchMessageW(&message);
        }
        let dt = last.elapsed().as_secs_f32().clamp(0.0, 0.1);
        last = Instant::now();
        let ready = super::allowed().is_ok();
        // Arrêt d'urgence : Échap deux fois de suite tant que le contrôle est activé.
        if ready {
            let down = GetAsyncKeyState(VK_ESCAPE.0 as i32) < 0;
            if down && !held && now() > OWN_ESCAPE.load(SeqCst) {
                if escaped > 0 && now() - escaped < 800 {
                    super::stop("stopped");
                }
                escaped = now();
            }
            held = down;
        } else {
            held = false;
        }
        let busy = CALLS.load(SeqCst) > 0 || now() <= UNTIL.load(SeqCst);
        let right_click = PULSE_RIGHT.load(SeqCst);
        if !busy || !ready {
            if fade > 0.0 {
                fade = (fade - dt / FADE_OUT).max(0.0);
                if fade > 0.0 {
                    draw(pixels, size, scale, pulse, fade, right_click, &arrow);
                    update(window, context, size, place)?;
                } else {
                    let _ = ShowWindow(window, SW_HIDE);
                    shown = false;
                }
                std::thread::sleep(FRAME);
            } else {
                if shown {
                    let _ = ShowWindow(window, SW_HIDE);
                    shown = false;
                }
                std::thread::sleep(Duration::from_millis(60));
            }
            continue;
        }
        let target = pointer::get();
        let (x, y) = (target.x as f32, target.y as f32);
        let clicked = now() < PULSE.load(SeqCst);
        if !shown {
            place = (x, y);
            pulse = 1.0;
        }
        if clicked {
            pulse = 0.0;
        }
        place.0 += (x - place.0) * 0.24;
        place.1 += (y - place.1) * 0.24;
        if (x - place.0).hypot(y - place.1) < 8.0 {
            pulse = (pulse + 0.045).min(1.0);
        }
        fade = (fade + dt / FADE_IN).min(1.0);
        draw(pixels, size, scale, pulse, fade, right_click, &arrow);
        update(window, context, size, place)?;
        if !shown {
            let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW;
            SetWindowPos(window, Some(HWND_TOPMOST), 0, 0, 0, 0, flags)?;
            shown = true;
        }
        std::thread::sleep(FRAME);
    }
}

unsafe fn update(window: HWND, context: HDC, size: i32, place: (f32, f32)) -> Result<()> {
    let half = size / 2;
    let corner = POINT {
        x: place.0.round() as i32 - half,
        y: place.1.round() as i32 - half,
    };
    let extent = SIZE { cx: size, cy: size };
    let blend = BLENDFUNCTION {
        BlendOp: AC_SRC_OVER as u8,
        SourceConstantAlpha: 255,
        AlphaFormat: AC_SRC_ALPHA as u8,
        ..Default::default()
    };
    UpdateLayeredWindow(
        window,
        None,
        Some(&corner),
        Some(&extent),
        Some(context),
        Some(&POINT::default()),
        COLORREF(0),
        Some(&blend),
        ULW_ALPHA,
    )
}

fn stroke(distance: f32, radius: f32, width: f32) -> f32 {
    (width - (distance - radius).abs()).clamp(0.0, 1.0)
}

fn smooth(p: f32) -> f32 {
    1.0 - (1.0 - p.clamp(0.0, 1.0)).powi(3)
}

/// Distance d'un point à un segment [a, b].
fn seg_dist(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let (dx, dy) = (bx - ax, by - ay);
    let len = dx * dx + dy * dy;
    let t = if len > 0.0 {
        (((px - ax) * dx + (py - ay) * dy) / len).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (px - (ax + t * dx)).hypot(py - (ay + t * dy))
}

/// Distance signée à un rectangle arrondi centré en (cx, cy) de demi-tailles (hx, hy).
fn sd_box(px: f32, py: f32, cx: f32, cy: f32, hx: f32, hy: f32, r: f32) -> f32 {
    let dx = (px - cx).abs() - (hx - r);
    let dy = (py - cy).abs() - (hy - r);
    dx.max(0.0).hypot(dy.max(0.0)) + dx.max(dy).min(0.0) - r
}

/// Couverture de la flèche et du badge « IA », calculée une fois pour la taille de la fenêtre.
struct Arrow {
    shadow: Vec<f32>,
    edge: Vec<f32>,
    fill: Vec<f32>,
    pill_fill: Vec<f32>,
    pill_edge: Vec<f32>,
    pill_glyph: Vec<f32>,
    dot_center: (f32, f32),
}

/// Distance signée d'un point au contour d'un polygone (négative à l'intérieur).
fn signed_distance(px: f32, py: f32, poly: &[(f32, f32)]) -> f32 {
    let mut distance = f32::MAX;
    let mut inside = false;
    for i in 0..poly.len() {
        let (ax, ay) = poly[i];
        let (bx, by) = poly[(i + 1) % poly.len()];
        distance = distance.min(seg_dist(px, py, ax, ay, bx, by));
        if (ay > py) != (by > py) && px < ax + (py - ay) / (by - ay) * (bx - ax) {
            inside = !inside;
        }
    }
    if inside {
        -distance
    } else {
        distance
    }
}

fn arrow_mask(size: i32, scale: f32) -> Arrow {
    let middle = size as f32 / 2.0 - 0.5;
    let s = scale * 1.08;
    let poly: Vec<(f32, f32)> = ARROW.iter().map(|(x, y)| (x * s, y * s)).collect();
    let edge_w = 1.5 * scale;
    let shadow_off = 1.4 * scale;
    let count = (size * size) as usize;

    // Badge « IA » discret en bas à droite de la flèche.
    let pill_cx = 26.0 * scale;
    let pill_cy = 22.0 * scale;
    let pill_hx = 13.0 * scale;
    let pill_hy = 6.8 * scale;
    let pill_r = 6.8 * scale;
    let dot_cx = pill_cx - 7.4 * scale;
    let dot_cy = pill_cy;

    let mut mask = Arrow {
        shadow: vec![0.0; count],
        edge: vec![0.0; count],
        fill: vec![0.0; count],
        pill_fill: vec![0.0; count],
        pill_edge: vec![0.0; count],
        pill_glyph: vec![0.0; count],
        dot_center: (dot_cx, dot_cy),
    };

    for i in 0..count {
        let (px, py) = (
            (i as i32 % size) as f32 - middle,
            (i as i32 / size) as f32 - middle,
        );
        let d = signed_distance(px, py, &poly);
        mask.fill[i] = (0.5 - d).clamp(0.0, 1.0);
        mask.edge[i] = (edge_w + 0.5 - d).clamp(0.0, 1.0);
        let sh = signed_distance(px - shadow_off, py - shadow_off, &poly);
        mask.shadow[i] = (2.2 * scale + 0.5 - sh).clamp(0.0, 1.0);

        // Badge « IA » : pilule sombre + bordure 1 px + glyphes vectoriels I et A.
        let dp = sd_box(px, py, pill_cx, pill_cy, pill_hx, pill_hy, pill_r);
        mask.pill_fill[i] = (0.5 - dp).clamp(0.0, 1.0);
        mask.pill_edge[i] =
            ((0.9 * scale - (dp + 0.45 * scale).abs()).clamp(0.0, 1.0)) * mask.pill_fill[i];

        // Glyphe vectoriel net « IA » en coordonnées locales autour du centre de la pilule.
        let lx = (px - pill_cx) / scale;
        let ly = (py - pill_cy) / scale;
        if lx >= -3.5 && lx <= 10.5 && ly.abs() <= 4.5 {
            let mut gd = f32::MAX;
            // Lettre « I » : x = -0.6, y = -2.6..2.6
            gd = gd.min(seg_dist(lx, ly, -0.6, -2.5, -0.6, 2.5));
            // Lettre « A » : sommet (5.2, -2.5), bases (2.7, 2.5) et (7.7, 2.5), barre à y = 0.7
            gd = gd.min(seg_dist(lx, ly, 5.2, -2.5, 2.7, 2.5));
            gd = gd.min(seg_dist(lx, ly, 5.2, -2.5, 7.7, 2.5));
            gd = gd.min(seg_dist(lx, ly, 3.6, 0.7, 6.8, 0.7));
            let stroke_r = 0.62;
            mask.pill_glyph[i] = ((stroke_r + 0.45 / scale) - gd).mul_add(scale, 0.0).clamp(0.0, 1.0);
        }
    }
    mask
}

/// Flèche blanche nette à contour sombre + badge « IA » + onde de clic (bleue gauche, ambre droit).
fn draw(
    pixels: &mut [u32],
    size: i32,
    scale: f32,
    pulse: f32,
    fade: f32,
    right_click: bool,
    arrow: &Arrow,
) {
    let fade = fade.clamp(0.0, 1.0);
    let middle = size as f32 / 2.0 - 0.5;
    let accent = if right_click {
        (245.0, 158.0, 11.0) // Ambre (clic droit)
    } else {
        (59.0, 130.0, 246.0) // Bleu France Student (clic gauche)
    };
    let accent_light = if right_click {
        (253.0, 230.0, 138.0)
    } else {
        (147.0, 197.0, 253.0)
    };

    // Onde nette uniquement au moment d'un clic (pulse passe de 0 -> 1).
    let clicking = pulse < 0.98;
    let wave1 = (4.0 + 22.0 * smooth(pulse)) * scale;
    let wave1_alpha = if clicking {
        (1.0 - pulse.clamp(0.0, 1.0)).powf(1.6) * 0.85
    } else {
        0.0
    };
    let p2 = (pulse - 0.14) / 0.86;
    let wave2 = (4.0 + 28.0 * smooth(p2)) * scale;
    let wave2_alpha = if clicking && pulse > 0.14 {
        (1.0 - p2).powf(2.0) * 0.42
    } else {
        0.0
    };
    let dot_r = 2.3 * scale;

    for (i, pixel) in pixels.iter_mut().enumerate() {
        let (x, y) = (i as i32 % size, i as i32 / size);
        let px = x as f32 - middle;
        let py = y as f32 - middle;
        let distance = px.hypot(py);
        let (mut red, mut green, mut blue, mut alpha) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
        let mut over = |cover: f32, color: (f32, f32, f32)| {
            let a = cover.clamp(0.0, 1.0) * fade;
            if a <= 0.0 {
                return;
            }
            let keep = 1.0 - a;
            red = color.0 * a + red * keep;
            green = color.1 * a + green * keep;
            blue = color.2 * a + blue * keep;
            alpha = a + alpha * keep;
        };

        // Ondes de clic (seulement pendant un clic).
        if wave1_alpha > 0.01 {
            over(
                stroke(distance, wave1, 1.9 * scale) * wave1_alpha,
                accent,
            );
        }
        if wave2_alpha > 0.01 {
            over(
                stroke(distance, wave2, 1.3 * scale) * wave2_alpha,
                accent_light,
            );
        }

        // Badge « IA » compact.
        if arrow.pill_fill[i] > 0.0 {
            over(arrow.pill_fill[i] * 0.92, (18.0, 18.0, 24.0));
            if arrow.pill_edge[i] > 0.0 {
                over(arrow.pill_edge[i] * 0.18, (255.0, 255.0, 255.0));
            }
            let dd = (px - arrow.dot_center.0).hypot(py - arrow.dot_center.1);
            let dot_cov = (dot_r + 0.5 - dd).clamp(0.0, 1.0);
            if dot_cov > 0.0 {
                over(dot_cov, accent);
            }
            if arrow.pill_glyph[i] > 0.0 {
                over(arrow.pill_glyph[i] * 0.95, (244.0, 244.0, 248.0));
            }
        }

        // Flèche blanche nette à contour sombre + ombre douce.
        if arrow.shadow[i] > 0.0 {
            over(arrow.shadow[i] * 0.28, (0.0, 0.0, 0.0));
        }
        if arrow.edge[i] > 0.0 {
            over(arrow.edge[i], (17.0, 19.0, 26.0));
        }
        if arrow.fill[i] > 0.0 {
            over(arrow.fill[i], (255.0, 255.0, 255.0));
        }

        *pixel = ((alpha.clamp(0.0, 1.0) * 255.0) as u32) << 24
            | ((red.clamp(0.0, 255.0)) as u32) << 16
            | ((green.clamp(0.0, 255.0)) as u32) << 8
            | blue.clamp(0.0, 255.0) as u32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rgba(pixel: u32) -> (u32, u32, u32, u32) {
        (
            (pixel >> 16) & 0xff,
            (pixel >> 8) & 0xff,
            pixel & 0xff,
            pixel >> 24,
        )
    }

    #[test]
    fn arrow_and_ring_are_drawn() {
        let size = 128;
        let arrow = arrow_mask(size, 1.0);
        let mut pixels = vec![0u32; (size * size) as usize];
        draw(&mut pixels, size, 1.0, 0.25, 1.0, false, &arrow);
        let at = |x: i32, y: i32| rgba(pixels[(y * size + x) as usize]);
        // Crisp white fill inside the arrow, near the tip.
        let (r, g, b, a) = at(66, 68);
        assert!(a > 245 && r > 235 && g > 235 && b > 235, "fill: {r},{g},{b},{a}");
        // Dark outline just outside the left edge of the arrow.
        let (r, g, b, a) = at(62, 74);
        assert!(a > 200 && r < 45 && g < 45 && b < 55, "edge: {r},{g},{b},{a}");
        // Nothing far from the pointer.
        let (_, _, _, a) = at(0, 0);
        assert_eq!(a, 0);
    }
}
