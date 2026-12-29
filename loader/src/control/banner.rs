//! Bandeau « L'IA contrôle ton PC » avec un bouton Arrêter, pendant que l'IA agit.
//! Pilule sombre dessinée en douceur (coins arrondis, ombre, texte lissé), avec le pointeur
//! bleu de l'IA, un halo qui respire et la touche Échap rappelée. Au-dessus des fenêtres,
//! sans voler le focus, invisible dans les captures envoyées à l'IA.
//! Un clic sur Arrêter coupe le contrôle du PC tout de suite.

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
const PILL_W: f32 = 392.0;
const PILL_H: f32 = 60.0;
const PILL_R: f32 = PILL_H / 2.0;
/// Marge autour de la pilule : place pour l'ombre portée.
const PAD: f32 = 16.0;
const PAD_BOTTOM: f32 = 20.0;
const PILL_X: f32 = PAD;
const PILL_Y: f32 = PAD;
const BUTTON_W: f32 = 96.0;
const BUTTON_H: f32 = 36.0;
const BUTTON_PAD: f32 = 12.0;
const BADGE_R: f32 = 16.0;
/// Texte à gauche : pastille (13 + 32) puis 11 d'écart.
const TEXT_X: f32 = 56.0;
const TITLE_H: f32 = 22.0;
const KEYCAP_W: f32 = 60.0;
const KEYCAP_H: f32 = 18.0;
const SUB_W: f32 = 110.0;
/// Flèche classique du pointeur, dans une boîte de 10,4 × 15,8.
const ARROW: [(f32, f32); 7] = [
    (0.0, 0.0),
    (0.0, 13.2),
    (3.4, 10.2),
    (5.9, 15.8),
    (8.5, 14.6),
    (6.0, 9.1),
    (10.4, 9.1),
];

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
    badge: (f32, f32, f32),
    title_box: (i32, i32, i32, i32),
    keycap: Area,
    sub_box: (i32, i32),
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
        let keycap_y = PILL_Y + 33.0;
        let keycap = Area {
            x0: (PILL_X + TEXT_X) * s,
            y0: keycap_y * s,
            x1: (PILL_X + TEXT_X + KEYCAP_W) * s,
            y1: (keycap_y + KEYCAP_H) * s,
        };
        Layout {
            scale: s,
            w: ((PILL_W + 2.0 * PAD) * s).round() as i32,
            h: ((PILL_H + PAD + PAD_BOTTOM) * s).round() as i32,
            pill,
            badge: (
                pill.x0 + 29.0 * s,
                pill.y0 + PILL_H * 0.5 * s,
                BADGE_R * s,
            ),
            title_box: box_of(PILL_X + TEXT_X, PILL_Y + 10.0, 200.0, TITLE_H),
            keycap,
            sub_box: (
                ((PILL_X + TEXT_X + KEYCAP_W + 7.0) * s).round() as i32,
                (keycap_y * s).round() as i32,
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
/// Le lissage gris donne un texte net, sans bavure de couleur, sur le calque transparent.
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
    let mut flags = DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX;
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

/// Garde seulement les colonnes utiles du masque, pour centrer icône et texte ensemble.
fn trim_x(mask: Mask) -> Mask {
    let mut min = mask.w;
    let mut max = -1;
    for y in 0..mask.h {
        for x in 0..mask.w {
            if mask.alpha[(y * mask.w + x) as usize] > 4 {
                min = min.min(x);
                max = max.max(x);
            }
        }
    }
    if max < min {
        return mask;
    }
    let w = max - min + 1;
    let mut alpha = vec![0u8; (w * mask.h) as usize];
    for y in 0..mask.h {
        let src = (y * mask.w + min) as usize;
        let dst = (y * w) as usize;
        alpha[dst..dst + w as usize].copy_from_slice(&mask.alpha[src..src + w as usize]);
    }
    Mask {
        w,
        h: mask.h,
        alpha,
    }
}

struct Texts {
    title: Mask,
    keycap: Mask,
    sub: Mask,
    button: Mask,
}

impl Texts {
    unsafe fn build(layout: &Layout) -> Self {
        let s = layout.scale;
        let (_, _, bw, bh) = layout.button_box;
        let px = |v: f32| (v * s).round().max(1.0) as i32;
        Texts {
            title: text_mask(
                "L'IA contrôle ton PC",
                14.0 * s,
                600,
                px(200.0),
                px(TITLE_H),
                false,
            ),
            keycap: text_mask(
                "Échap ×2",
                10.5 * s,
                600,
                px(KEYCAP_W),
                px(KEYCAP_H),
                true,
            ),
            sub: text_mask("pour arrêter", 11.0 * s, 400, px(SUB_W), px(KEYCAP_H), false),
            button: trim_x(text_mask("Arrêter", 13.5 * s, 600, bw, bh, true)),
        }
    }
}

#[inline]
fn smooth(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Distance signée à un rectangle arrondi (négative à l'intérieur).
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

fn in_polygon(x: f32, y: f32) -> bool {
    let mut inside = false;
    let mut j = ARROW.len() - 1;
    for i in 0..ARROW.len() {
        let (xi, yi) = ARROW[i];
        let (xj, yj) = ARROW[j];
        if (yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Dessine la pilule entière dans un tampon de pixels prémultipliés (0xAARRGGBB).
/// `phase` fait respirer le halo de la pastille.
fn render(layout: &Layout, texts: &Texts, hover: bool, pressed: bool, phase: f32) -> Vec<u32> {
    let w = layout.w;
    let h = layout.h;
    let s = layout.scale;
    let mut buf = vec![0u32; (w * h) as usize];
    let pill = layout.pill;
    let rad = PILL_R * s;

    // Ombre douce sous la pilule.
    let shadow_area = Area {
        y0: pill.y0 + 3.0 * s,
        y1: pill.y1 + 3.0 * s,
        ..pill
    };
    let sigma = 8.0 * s;
    for py in 0..h {
        let y = py as f32 + 0.5;
        if y < shadow_area.y0 - sigma * 2.4 || y > shadow_area.y1 + sigma * 2.4 {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            let d = sd_round_rect(x, y, &shadow_area, rad);
            let a = 0.44 * smooth(0.5 - d / (sigma * 2.4));
            over(&mut buf, (py * w + px) as usize, 0.0, 0.0, 0.0, a);
        }
    }

    // Fond de la pilule : dégradé vertical sombre, légèrement translucide.
    for py in 0..h {
        let y = py as f32 + 0.5;
        if y < pill.y0 - 1.0 || y > pill.y1 + 1.0 {
            continue;
        }
        let t = ((y - pill.y0) / pill.h()).clamp(0.0, 1.0);
        let r = 34.0 + (20.0 - 34.0) * t;
        let g = 34.0 + (20.0 - 34.0) * t;
        let b = 42.0 + (26.0 - 42.0) * t;
        for px in 0..w {
            let x = px as f32 + 0.5;
            let c = cov(sd_round_rect(x, y, &pill, rad));
            if c <= 0.0 {
                continue;
            }
            let i = (py * w + px) as usize;
            over(&mut buf, i, r, g, b, c * 0.97);
            // Reflet discret sur le haut.
            let gloss = (1.0 - ((y - pill.y0) / (pill.h() * 0.55))).clamp(0.0, 1.0);
            over(&mut buf, i, 255.0, 255.0, 255.0, c * gloss * 0.055);
        }
    }

    // Liseré clair de 1 px.
    let thickness = 1.0 * s;
    for py in 0..h {
        let y = py as f32 + 0.5;
        if y < pill.y0 - 1.0 || y > pill.y1 + 1.0 {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            let d = sd_round_rect(x, y, &pill, rad);
            let band = (thickness * 0.5 + 0.5 - (d + thickness * 0.5).abs()).clamp(0.0, 1.0);
            if band > 0.0 {
                over(
                    &mut buf,
                    (py * w + px) as usize,
                    255.0,
                    255.0,
                    255.0,
                    band * cov(d) * 0.15,
                );
            }
        }
    }

    // Pastille bleue à gauche : halo qui respire, disque en dégradé, pointeur blanc.
    let (bx, by, br) = layout.badge;
    let pulse = 0.5 + 0.5 * phase.sin();
    let reach = (11.0 + 2.0 * pulse) * s;
    let outer = br + reach;
    let k = 0.86 * s;
    let ax = bx + 0.4 * s - 5.2 * k;
    let ay = by + 0.3 * s - 7.9 * k;
    for py in 0..h {
        let y = py as f32 + 0.5;
        if (y - by).abs() > outer {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            if (x - bx).abs() > outer {
                continue;
            }
            let dist = (x - bx).hypot(y - by);
            let i = (py * w + px) as usize;
            // Halo bleu doux autour de la pastille.
            let halo = (1.0 - (dist - br) / reach).clamp(0.0, 1.0);
            if halo > 0.0 {
                over(
                    &mut buf,
                    i,
                    59.0,
                    130.0,
                    246.0,
                    halo * halo * (0.20 + 0.14 * pulse),
                );
            }
            let c = cov(dist - br);
            if c <= 0.0 {
                continue;
            }
            let t = ((y - (by - br)) / (br * 2.0)).clamp(0.0, 1.0);
            let r = 96.0 + (37.0 - 96.0) * t;
            let g = 165.0 + (99.0 - 165.0) * t;
            let b = 250.0 + (235.0 - 250.0) * t;
            over(&mut buf, i, r, g, b, c);
            let band = (0.5 * s + 0.5 - (dist - (br - 0.5 * s)).abs()).clamp(0.0, 1.0);
            over(&mut buf, i, 255.0, 255.0, 255.0, band * c * 0.22);
            // Flèche blanche du pointeur, lissée par suréchantillonnage.
            let mut hits = 0;
            for sy in 0..4 {
                for sx in 0..4 {
                    let ux = (x - 0.5 + (sx as f32 + 0.5) / 4.0 - ax) / k;
                    let uy = (y - 0.5 + (sy as f32 + 0.5) / 4.0 - ay) / k;
                    if in_polygon(ux, uy) {
                        hits += 1;
                    }
                }
            }
            if hits > 0 {
                over(
                    &mut buf,
                    i,
                    255.0,
                    255.0,
                    255.0,
                    (hits as f32 / 16.0) * c,
                );
            }
        }
    }

    // Titre et rappel de la touche Échap (touche dessinée, puis texte).
    let (tx, ty, _, _) = layout.title_box;
    draw_mask(
        &mut buf,
        w,
        h,
        &texts.title,
        tx,
        ty,
        (247.0, 247.0, 250.0),
        1.0,
    );
    let kc = layout.keycap;
    let krad = 6.0 * s;
    let kt = 1.0 * s;
    for py in 0..h {
        let y = py as f32 + 0.5;
        if y < kc.y0 - 1.0 || y > kc.y1 + 1.0 {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            if x < kc.x0 - 1.0 || x > kc.x1 + 1.0 {
                continue;
            }
            let d = sd_round_rect(x, y, &kc, krad);
            let c = cov(d);
            if c <= 0.0 {
                continue;
            }
            let i = (py * w + px) as usize;
            over(&mut buf, i, 255.0, 255.0, 255.0, c * 0.07);
            let band = (kt * 0.5 + 0.5 - (d + kt * 0.5).abs()).clamp(0.0, 1.0);
            over(
                &mut buf,
                i,
                255.0,
                255.0,
                255.0,
                band * c * 0.18,
            );
        }
    }
    draw_mask(
        &mut buf,
        w,
        h,
        &texts.keycap,
        kc.x0.round() as i32,
        kc.y0.round() as i32,
        (228.0, 233.0, 243.0),
        1.0,
    );
    let (sx, sy) = layout.sub_box;
    draw_mask(
        &mut buf,
        w,
        h,
        &texts.sub,
        sx,
        sy,
        (151.0, 158.0, 173.0),
        1.0,
    );

    // Bouton Arrêter : icône carrée + texte, centrés ensemble.
    let button = layout.button;
    let b_rad = button.h() * 0.5;
    let (fill, ink) = if pressed {
        ((225.0, 29.0, 72.0), (255.0, 255.0, 255.0))
    } else if hover {
        ((254.0, 226.0, 226.0), (190.0, 18.0, 60.0))
    } else {
        ((255.0, 255.0, 255.0), (17.0, 24.0, 39.0))
    };
    if hover || pressed {
        // Lueur rosée autour du bouton, pour bien voir l'action d'arrêt.
        let grow = 2.5 * s;
        let glow_area = Area {
            x0: button.x0 - grow,
            y0: button.y0 - grow,
            x1: button.x1 + grow,
            y1: button.y1 + grow,
        };
        let gs = 5.0 * s;
        for py in 0..h {
            let y = py as f32 + 0.5;
            if y < button.y0 - grow - gs * 2.2 || y > button.y1 + grow + gs * 2.2 {
                continue;
            }
            for px in 0..w {
                let x = px as f32 + 0.5;
                if x < button.x0 - grow - gs * 2.2 || x > button.x1 + grow + gs * 2.2 {
                    continue;
                }
                let d = sd_round_rect(x, y, &glow_area, b_rad + grow);
                let a = smooth(0.5 - d / (gs * 2.2)) * if pressed { 0.24 } else { 0.32 };
                over(
                    &mut buf,
                    (py * w + px) as usize,
                    244.0,
                    63.0,
                    94.0,
                    a,
                );
            }
        }
    } else {
        // Ombre discrète sous le bouton blanc.
        let sh_area = Area {
            y0: button.y0 + 1.5 * s,
            y1: button.y1 + 1.5 * s,
            ..button
        };
        let ss = 2.4 * s;
        let reach_y = 3.0 * s + ss * 2.2;
        for py in 0..h {
            let y = py as f32 + 0.5;
            if (y - (button.y0 + button.h() * 0.5)).abs() > button.h() * 0.5 + reach_y {
                continue;
            }
            for px in 0..w {
                let x = px as f32 + 0.5;
                if x < button.x0 - reach_y || x > button.x1 + reach_y {
                    continue;
                }
                let d = sd_round_rect(x, y, &sh_area, b_rad);
                let a = smooth(0.5 - d / (ss * 2.2)) * 0.32;
                over(&mut buf, (py * w + px) as usize, 0.0, 0.0, 0.0, a);
            }
        }
    }
    for py in 0..h {
        let y = py as f32 + 0.5;
        if y < button.y0 - 1.0 || y > button.y1 + 1.0 {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            let d = sd_round_rect(x, y, &button, b_rad);
            let c = cov(d);
            if c <= 0.0 {
                continue;
            }
            let i = (py * w + px) as usize;
            over(&mut buf, i, fill.0, fill.1, fill.2, c);
            if hover || pressed {
                let band = (0.5 * s + 0.5 - (d + 0.5 * s).abs()).clamp(0.0, 1.0);
                over(&mut buf, i, 255.0, 255.0, 255.0, band * c * 0.22);
            }
        }
    }
    // Icône carrée d'arrêt et texte du bouton, centrés ensemble.
    let icon_w = 9.0 * s;
    let icon_gap = 6.0 * s;
    let total = icon_w + icon_gap + texts.button.w as f32;
    let start_x = (button.x0 + button.x1) * 0.5 - total * 0.5;
    let cy = (button.y0 + button.y1) * 0.5;
    let icon_area = Area {
        x0: start_x,
        y0: cy - icon_w * 0.5,
        x1: start_x + icon_w,
        y1: cy + icon_w * 0.5,
    };
    let i_rad = 2.2 * s;
    for py in 0..h {
        let y = py as f32 + 0.5;
        if y < icon_area.y0 - 1.0 || y > icon_area.y1 + 1.0 {
            continue;
        }
        for px in 0..w {
            let x = px as f32 + 0.5;
            if x < icon_area.x0 - 1.0 || x > icon_area.x1 + 1.0 {
                continue;
            }
            let c = cov(sd_round_rect(x, y, &icon_area, i_rad));
            if c > 0.0 {
                over(&mut buf, (py * w + px) as usize, ink.0, ink.1, ink.2, c * 0.95);
            }
        }
    }
    let (text_x, btn_top, _, _) = layout.button_box;
    let _ = text_x;
    draw_mask(
        &mut buf,
        w,
        h,
        &texts.button,
        (start_x + icon_w + icon_gap).round() as i32,
        btn_top,
        ink,
        1.0,
    );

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

/// Envoie les pixels du tampon à la fenêtre calque (alpha prémultiplié).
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
                // Arrêt immédiat ; le bandeau se cache au tour suivant.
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

unsafe fn run() -> Result<()> {
    let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    let dpi = GetDpiForSystem().max(96);
    let layout = Layout::new(dpi as f32 / 96.0);
    let texts = Texts::build(&layout);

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
    // Hors des captures envoyées à l'IA, comme l'anneau de la souris.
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
    loop {
        let mut message = MSG::default();
        while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        let wanted = super::status() == "ready" && super::ring::active();
        if wanted != shown {
            if wanted {
                let mut area = RECT::default();
                let _ = SystemParametersInfoW(
                    SPI_GETWORKAREA,
                    0,
                    Some(&mut area as *mut _ as *mut core::ffi::c_void),
                    SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
                );
                let x = area.left + (area.right - area.left - layout.w).max(0) / 2;
                let y = area.top;
                let _ = with_ui(|ui| {
                    ui.hover = false;
                    ui.pressed = false;
                    ui.pos = POINT { x, y };
                    ui.phase = started.elapsed().as_secs_f32() * std::f32::consts::TAU / 2.4;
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
        if shown && last_frame.elapsed() >= Duration::from_millis(66) {
            let _ = with_ui(|ui| {
                ui.phase = started.elapsed().as_secs_f32() * std::f32::consts::TAU / 2.4;
                present(ui);
            });
            last_frame = Instant::now();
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
        assert!(!layout.hit_button(80, 45));
        let texts = unsafe { Texts::build(&layout) };
        for (name, hover, pressed, phase) in [
            ("normal", false, false, 0.0),
            ("hover", true, false, 1.6),
            ("pressed", false, true, 0.8),
        ] {
            let buf = render(&layout, &texts, hover, pressed, phase);
            assert_eq!(buf.len(), (layout.w * layout.h) as usize);
            let pill_alpha = (buf[(layout.h / 2 * layout.w + layout.w / 2) as usize] >> 24) & 0xff;
            assert!(pill_alpha > 220, "{name}: pilule pas dessinée ({pill_alpha})");
            let bx = (layout.badge.0 as i32).clamp(0, layout.w - 1);
            let by = (layout.badge.1 as i32).clamp(0, layout.h - 1);
            let badge = buf[(by * layout.w + bx) as usize];
            assert!(badge & 0xff > 120, "{name}: pastille pas dessinée");
        }
    }
}
