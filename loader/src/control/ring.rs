//! Pointeur propre à l'IA : une flèche bleue et un anneau lumineux qui suivent le pointeur
//! virtuel pendant que l'IA travaille, pour la suivre des yeux. La souris de la personne
//! n'est jamais déplacée. L'anneau glisse jusqu'au point visé et pulse au clic.
//! Il laisse passer les clics et n'apparaît pas dans les captures envoyées à l'IA.

use super::pointer;
use std::ffi::c_void;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering::SeqCst};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use windows::core::{w, Result};
use windows::Win32::Foundation::{COLORREF, HWND, POINT, SIZE};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::UI::HiDpi::*;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
use windows::Win32::UI::WindowsAndMessaging::*;

/// Côté de la fenêtre à 100 %, avant mise à l'échelle du DPI.
const SIZE_PX: i32 = 160;
const FRAME: Duration = Duration::from_millis(16);
/// Affichage après le dernier geste, en millisecondes.
const LINGER: u64 = 20_000;
/// Rayon de l'anneau à 100 %, en pixels logiques.
pub(super) const RING: f32 = 26.0;
/// Durée du fondu d'entrée et du fondu de sortie, en secondes.
const FADE_IN: f32 = 0.14;
const FADE_OUT: f32 = 0.26;

/// Contour de la flèche : pointe en (0, 0), vers le bas et la droite.
const ARROW: [(f32, f32); 7] = [
    (0.0, 0.0),
    (0.0, 17.0),
    (4.1, 13.4),
    (7.0, 20.2),
    (10.1, 18.9),
    (7.1, 12.1),
    (12.4, 12.1),
];

static CALLS: AtomicUsize = AtomicUsize::new(0);
/// Fin d'affichage après le dernier appel, en millisecondes depuis le lancement.
static UNTIL: AtomicU64 = AtomicU64::new(0);
/// Fin du clic en cours (l'anneau se contracte), en millisecondes depuis le lancement.
static PULSE: AtomicU64 = AtomicU64::new(0);

fn now() -> u64 {
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_millis() as u64
}

/// Un clic de l'IA : l'anneau se contracte puis revient.
pub fn pulse() {
    PULSE.store(now() + 55, SeqCst);
}

/// Échap pressé par l'IA elle-même : à ne pas prendre pour un arrêt.
static OWN_ESCAPE: AtomicU64 = AtomicU64::new(0);

pub fn own_escape() {
    OWN_ESCAPE.store(now() + 500, SeqCst);
}

/// Appel en cours. L'anneau reste ensuite un moment : l'IA réfléchit entre deux étapes.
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

/// L'anneau est affiché : l'IA travaille ou vient de finir un geste.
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
    // Positions en vrais pixels, sur ce fil seulement.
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
        // Arrêt d'urgence : Échap deux fois de suite tant que le contrôle est activé,
        // même entre deux gestes ou pendant que l'IA réfléchit.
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
        if !busy || !ready {
            if fade > 0.0 {
                // Fondu de sortie : l'anneau s'éteint au lieu de disparaître d'un coup.
                fade = (fade - dt / FADE_OUT).max(0.0);
                if fade > 0.0 {
                    draw(pixels, size, scale, pulse, fade, &arrow);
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
        // Le pointeur de l'IA, pas celui de la personne.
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
        place.0 += (x - place.0) * 0.16;
        place.1 += (y - place.1) * 0.16;
        // Le clic se voit quand l'anneau est arrivé.
        if (x - place.0).hypot(y - place.1) < 6.0 {
            pulse = (pulse + 0.03).min(1.0);
        }
        fade = (fade + dt / FADE_IN).min(1.0);
        draw(pixels, size, scale, pulse, fade, &arrow);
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

/// Pinceau d'un contour : couverture lissée sur un pixel autour de `radius`.
fn stroke(distance: f32, radius: f32, width: f32) -> f32 {
    (width - (distance - radius).abs()).clamp(0.0, 1.0)
}

fn smooth(p: f32) -> f32 {
    1.0 - (1.0 - p.clamp(0.0, 1.0)).powi(3)
}

/// Couverture de la flèche et de son contour, calculée une fois pour la taille de la fenêtre.
struct Arrow {
    shadow: Vec<f32>,
    edge: Vec<f32>,
    fill: Vec<f32>,
}

/// Distance signée d'un point au contour d'un polygone (négative à l'intérieur).
fn signed_distance(px: f32, py: f32, poly: &[(f32, f32)]) -> f32 {
    let mut distance = f32::MAX;
    let mut inside = false;
    for i in 0..poly.len() {
        let (ax, ay) = poly[i];
        let (bx, by) = poly[(i + 1) % poly.len()];
        let (dx, dy) = (bx - ax, by - ay);
        let len = dx * dx + dy * dy;
        let t = if len > 0.0 {
            (((px - ax) * dx + (py - ay) * dy) / len).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let (qx, qy) = (ax + t * dx, ay + t * dy);
        distance = distance.min((px - qx).hypot(py - qy));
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
    let s = scale * 1.12;
    let poly: Vec<(f32, f32)> = ARROW.iter().map(|(x, y)| (x * s, y * s)).collect();
    let width = 1.6 * scale;
    let offset = 1.3 * scale;
    let count = (size * size) as usize;
    let mut mask = Arrow {
        shadow: vec![0.0; count],
        edge: vec![0.0; count],
        fill: vec![0.0; count],
    };
    for i in 0..count {
        let (px, py) = (
            (i as i32 % size) as f32 - middle,
            (i as i32 / size) as f32 - middle,
        );
        let d = signed_distance(px, py, &poly);
        mask.fill[i] = (0.5 - d).clamp(0.0, 1.0);
        mask.edge[i] = (width + 0.5 - d).clamp(0.0, 1.0);
        let shadow = signed_distance(px - offset, py - offset, &poly);
        mask.shadow[i] = (2.0 * scale + 0.5 - shadow).clamp(0.0, 1.0);
    }
    mask
}

/// Flèche bleue nette (contour blanc, ombre douce) dans un anneau lumineux, halo doux,
/// fin disque teinté, et ondes qui s'élargissent au clic.
/// `fade` (0 à 1) module l'opacité de toute la surcouche pour les fondus.
fn draw(pixels: &mut [u32], size: i32, scale: f32, pulse: f32, fade: f32, arrow: &Arrow) {
    let fade = fade.clamp(0.0, 1.0);
    let middle = size as f32 / 2.0 - 0.5;
    let r = RING * scale;
    let approach = (1.0 - pulse.clamp(0.0, 1.0)).powi(3);
    // L'anneau se contracte un peu au clic, puis revient à sa place.
    let ring = r * (1.0 - 0.06 * approach);
    let wave1 = r + (8.0 + 22.0 * smooth(pulse)) * scale;
    let wave1_alpha = (1.0 - pulse.clamp(0.0, 1.0)).powf(1.7) * 0.78;
    let p2 = (pulse - 0.16) / 0.84;
    let wave2 = r + (6.0 + 30.0 * smooth(p2)) * scale;
    let wave2_alpha = if pulse > 0.16 {
        (1.0 - p2).powf(2.0) * 0.38
    } else {
        0.0
    };
    let halo_width = 15.0 * scale;
    let width_outer = 2.9 * scale;
    let width_inner = 1.3 * scale;
    let inner_radius = ring - 0.95 * scale;

    for (i, pixel) in pixels.iter_mut().enumerate() {
        let (x, y) = (i as i32 % size, i as i32 / size);
        let distance = (x as f32 - middle).hypot(y as f32 - middle);
        let (mut red, mut green, mut blue, mut alpha) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
        // Composition « par-dessus », en couleur prémultipliée.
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
        // Fin disque bleu très clair, pour détacher le pointeur du fond.
        let disc = (ring - 1.2 * scale - distance).clamp(0.0, 1.0);
        over(disc * 0.065, (191.0, 219.0, 254.0));
        // Halo extérieur doux qui s'éteint progressivement.
        let halo = (1.0 - ((distance - ring).abs() / halo_width).min(1.0)).powf(2.4);
        over(halo * 0.20, (59.0, 130.0, 246.0));
        // Liseré bleu et trait clair intérieur : un rendu net, sans néon.
        over(
            stroke(distance, ring, width_outer) * (0.86 + 0.10 * approach),
            (37.0, 99.0, 235.0),
        );
        over(
            stroke(distance, inner_radius, width_inner) * 0.95,
            (224.0, 242.0, 254.0),
        );
        // Ondes du clic.
        if wave1_alpha > 0.01 {
            over(
                stroke(distance, wave1, 1.9 * scale) * wave1_alpha,
                (96.0, 165.0, 250.0),
            );
        }
        if wave2_alpha > 0.01 {
            over(
                stroke(distance, wave2, 1.4 * scale) * wave2_alpha,
                (147.0, 197.0, 253.0),
            );
        }
        // La flèche de l'IA : ombre, contour blanc, puis bleu.
        over(arrow.shadow[i] * 0.32, (0.0, 0.0, 0.0));
        over(arrow.edge[i], (255.0, 255.0, 255.0));
        over(arrow.fill[i], (37.0, 99.0, 235.0));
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
        let size = 160;
        let arrow = arrow_mask(size, 1.0);
        let mut pixels = vec![0u32; (size * size) as usize];
        draw(&mut pixels, size, 1.0, 1.0, 1.0, &arrow);
        let at = |x: i32, y: i32| rgba(pixels[(y * size + x) as usize]);
        // Blue fill inside the arrow, near the tip.
        let (r, g, b, a) = at(82, 84);
        assert!(a > 250 && b > 200 && r < 80 && g < 130, "fill: {r},{g},{b},{a}");
        // White outline just outside the left edge of the arrow.
        let (r, g, b, a) = at(79, 95);
        assert!(a > 250 && r > 240 && g > 240 && b > 240, "edge: {r},{g},{b},{a}");
        // Blue ring around the pointer.
        let (r, g, b, a) = at(107, 80);
        assert!(a > 180 && b > 150 && b > r + 60, "ring: {r},{g},{b},{a}");
        // Nothing far from the pointer.
        let (_, _, _, a) = at(0, 0);
        assert_eq!(a, 0);
    }
}
