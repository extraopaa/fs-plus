//! Branchement sur WebView2 : intercepte sa création pour accéder à la page.
//!
//! L'application demande à `GetProcAddress` l'adresse qui crée l'environnement
//! WebView2. On lui donne la nôtre, qui appelle la vraie puis récupère la page.

use core::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    CreateCoreWebView2ControllerCompletedHandler, CreateCoreWebView2EnvironmentCompletedHandler,
};
use windows::core::{s, w, Error, Interface, HRESULT, PCSTR, PCWSTR};
use windows::Win32::Foundation::{HMODULE, HWND};
use windows::Win32::System::Diagnostics::Debug::IMAGE_NT_HEADERS64;
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows::Win32::System::Memory::{VirtualProtect, PAGE_PROTECTION_FLAGS, PAGE_READWRITE};
use windows::Win32::System::SystemServices::{IMAGE_DOS_HEADER, IMAGE_IMPORT_DESCRIPTOR};

type GetProc = unsafe extern "system" fn(HMODULE, PCSTR) -> *const c_void;
type CreateEnv = unsafe extern "system" fn(bool, i32, PCWSTR, *mut c_void, *mut c_void) -> HRESULT;
type CreateController = unsafe extern "system" fn(*mut c_void, HWND, *mut c_void) -> HRESULT;
type CreateControllerWith =
    unsafe extern "system" fn(*mut c_void, HWND, *mut c_void, *mut c_void) -> HRESULT;

static GET_PROC: AtomicUsize = AtomicUsize::new(0);
static CREATE_ENV: AtomicUsize = AtomicUsize::new(0);
static CREATE: AtomicUsize = AtomicUsize::new(0);
static CREATE_WITH: AtomicUsize = AtomicUsize::new(0);
static ATTACHED: AtomicBool = AtomicBool::new(false);

/// Remplace une adresse en mémoire. Renvoie l'ancienne.
unsafe fn swap(slot: *mut usize, new: usize) -> Option<usize> {
    let mut old = PAGE_PROTECTION_FLAGS::default();
    VirtualProtect(slot as *const _, 8, PAGE_READWRITE, &mut old).ok()?;
    let before = slot.read();
    slot.write(new);
    let _ = VirtualProtect(slot as *const _, 8, old, &mut old);
    Some(before)
}

/// Remplace, dans les imports de l'application, l'adresse `from` par `to`.
unsafe fn redirect(from: usize, to: usize) -> bool {
    let Ok(module) = GetModuleHandleW(None) else {
        return false;
    };
    let base = module.0 as usize;
    let dos = &*(base as *const IMAGE_DOS_HEADER);
    let nt = &*((base + dos.e_lfanew as usize) as *const IMAGE_NT_HEADERS64);
    let imports = nt.OptionalHeader.DataDirectory[1].VirtualAddress as usize;
    if imports == 0 {
        return false;
    }
    let mut found = false;
    let mut entry = (base + imports) as *const IMAGE_IMPORT_DESCRIPTOR;
    while (*entry).Name != 0 {
        let mut slot = (base + (*entry).FirstThunk as usize) as *mut usize;
        while slot.read() != 0 {
            if slot.read() == from {
                found |= swap(slot, to).is_some();
            }
            slot = slot.add(1);
        }
        entry = entry.add(1);
    }
    found
}

pub unsafe fn install() {
    let Ok(kernel) = GetModuleHandleW(w!("kernel32.dll")) else {
        return;
    };
    let Some(real) = GetProcAddress(kernel, s!("GetProcAddress")) else {
        return;
    };
    GET_PROC.store(real as usize, Relaxed);
    if !redirect(real as usize, get_proc as *const () as usize) {
        crate::log::line("point de branchement introuvable, addon inactif");
    }
    #[cfg(feature = "side-by-side")]
    side_by_side::install();
}

unsafe extern "system" fn get_proc(module: HMODULE, name: PCSTR) -> *const c_void {
    let real: GetProc = std::mem::transmute(GET_PROC.load(Relaxed));
    let found = real(module, name);
    // Une petite valeur est un numéro, pas un nom.
    if !found.is_null()
        && name.0 as usize > 0xFFFF
        && name.as_bytes() == b"CreateWebViewEnvironmentWithOptionsInternal"
    {
        CREATE_ENV.store(found as usize, Relaxed);
        return create_env as *const c_void;
    }
    found
}

unsafe extern "system" fn create_env(
    check: bool,
    kind: i32,
    folder: PCWSTR,
    options: *mut c_void,
    handler: *mut c_void,
) -> HRESULT {
    let real: CreateEnv = std::mem::transmute(CREATE_ENV.load(Relaxed));
    // Avant la page : une mise à jour peut réparer un addon qui ne s'affiche plus.
    crate::update::begin();
    let theirs =
        ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler::from_raw_borrowed(&handler);
    let Some(theirs) = theirs.cloned().filter(|_| crate::guard::begin()) else {
        return real(check, kind, folder, options, handler);
    };
    let ours =
        CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |result, env| {
            if let Some(env) = &env {
                watch(env);
                crate::companion::environment(env);
            }
            theirs.Invoke(code(&result), env.as_ref())
        }));
    real(check, kind, folder, options, ours.as_raw())
}

fn code(result: &windows::core::Result<()>) -> HRESULT {
    result.as_ref().map_or_else(Error::code, |_| HRESULT(0))
}

/// Surveille les deux méthodes qui créent une page.
unsafe fn watch(env: &ICoreWebView2Environment) {
    let table = *(env.as_raw() as *const *mut usize);
    patch(table.add(3), create as *const () as usize, &CREATE);
    if let Ok(env) = env.cast::<ICoreWebView2Environment10>() {
        let slot = &env.vtable().CreateCoreWebView2ControllerWithOptions as *const _ as *mut usize;
        patch(slot, create_with as *const () as usize, &CREATE_WITH);
        // Selon la version de WebView2, chaque interface peut avoir sa propre table.
        let table = *(env.as_raw() as *const *mut usize);
        patch(table.add(3), create as *const () as usize, &CREATE);
    }
}

unsafe fn patch(slot: *mut usize, ours: usize, real: &AtomicUsize) {
    let current = slot.read();
    if current == ours {
        return;
    }
    // Deux tables différentes mèneraient à deux fonctions : on ne garde que la même.
    let known = real.load(Relaxed);
    if known != 0 && known != current {
        return;
    }
    real.store(current, Relaxed);
    if swap(slot, ours).is_none() {
        crate::log::line("création de la page non surveillée");
    }
}

/// Intercale notre branchement avant de rendre la page à l'application.
unsafe fn wrap(
    parent: HWND,
    handler: *mut c_void,
) -> Option<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler> {
    let theirs =
        ICoreWebView2CreateCoreWebView2ControllerCompletedHandler::from_raw_borrowed(&handler)?
            .clone();
    let parent = parent.0 as isize;
    Some(CreateCoreWebView2ControllerCompletedHandler::create(
        Box::new(move |result, controller| {
            if let Some(controller) = &controller {
                if !ATTACHED.swap(true, Relaxed) {
                    match crate::window::attach(controller, HWND(parent as *mut _)) {
                        Ok(()) => crate::log::line("branché sur la page"),
                        Err(e) => crate::log::line(&format!("branchement impossible : {e}")),
                    }
                }
            }
            theirs.Invoke(code(&result), controller.as_ref())
        }),
    ))
}

unsafe extern "system" fn create(this: *mut c_void, parent: HWND, handler: *mut c_void) -> HRESULT {
    let real: CreateController = std::mem::transmute(CREATE.load(Relaxed));
    match wrap(parent, handler) {
        Some(ours) => real(this, parent, ours.as_raw()),
        None => real(this, parent, handler),
    }
}

unsafe extern "system" fn create_with(
    this: *mut c_void,
    parent: HWND,
    options: *mut c_void,
    handler: *mut c_void,
) -> HRESULT {
    let real: CreateControllerWith = std::mem::transmute(CREATE_WITH.load(Relaxed));
    match wrap(parent, handler) {
        Some(ours) => real(this, parent, options, ours.as_raw()),
        None => real(this, parent, options, handler),
    }
}

/// Essais : la copie n'utilise pas le verrou « une seule fenêtre » de l'application.
#[cfg(feature = "side-by-side")]
mod side_by_side {
    use super::*;

    type CreateMutex = unsafe extern "system" fn(*const c_void, i32, PCWSTR) -> *mut c_void;
    static CREATE_MUTEX: AtomicUsize = AtomicUsize::new(0);

    pub unsafe fn install() {
        let real = GetModuleHandleW(w!("kernel32.dll"))
            .ok()
            .and_then(|m| GetProcAddress(m, s!("CreateMutexW")));
        if let Some(real) = real {
            CREATE_MUTEX.store(real as usize, Relaxed);
            redirect(real as usize, create_mutex as *const () as usize);
        }
    }

    unsafe extern "system" fn create_mutex(
        security: *const c_void,
        owned: i32,
        name: PCWSTR,
    ) -> *mut c_void {
        let real: CreateMutex = std::mem::transmute(CREATE_MUTEX.load(Relaxed));
        let single = !name.is_null() && name.to_string().is_ok_and(|n| n.ends_with("-sim"));
        real(security, owned, if single { PCWSTR::null() } else { name })
    }
}
