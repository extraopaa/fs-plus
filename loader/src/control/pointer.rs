//! Pointeur propre à l'IA : sa position à l'écran. La souris de la personne n'est pas touchée.

use std::sync::atomic::{AtomicI32, Ordering::SeqCst};
use windows::Win32::Foundation::{POINT, RECT};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
};
use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};

static X: AtomicI32 = AtomicI32::new(i32::MIN);
static Y: AtomicI32 = AtomicI32::new(i32::MIN);

/// Centre de l'écran principal, au premier usage.
fn start() -> POINT {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let monitor = unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) };
    let area = if unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
        info.rcWork
    } else {
        RECT {
            left: 0,
            top: 0,
            right: unsafe { GetSystemMetrics(SM_CXSCREEN) },
            bottom: unsafe { GetSystemMetrics(SM_CYSCREEN) },
        }
    };
    POINT {
        x: (area.left + area.right) / 2,
        y: (area.top + area.bottom) / 2,
    }
}

/// Position actuelle du pointeur de l'IA. Au premier appel : le centre de l'écran principal.
pub fn get() -> POINT {
    let (x, y) = (X.load(SeqCst), Y.load(SeqCst));
    if x == i32::MIN || y == i32::MIN {
        let p = start();
        set(p);
        return p;
    }
    POINT { x, y }
}

pub fn set(p: POINT) {
    X.store(p.x, SeqCst);
    Y.store(p.y, SeqCst);
}
