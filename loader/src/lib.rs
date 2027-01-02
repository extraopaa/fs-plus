//! FS Plus : addon open source pour FranceStudent IA.
//!
//! Ce fichier se présente comme `msimg32.dll`, un petit composant de Windows que
//! l'application charge au démarrage. Il transmet les appels au vrai composant et
//! branche l'addon sur la page. L'application n'est jamais modifiée. En cas
//! d'erreur, elle continue de fonctionner sans l'addon.

mod browse;
mod companion;
mod control;
mod github;
mod guard;
mod hook;
mod live;
mod log;
mod mcp;
mod oauth;
mod popup;
mod proxy;
mod remote;
mod update;
mod window;
mod windows_files;
mod work;

use windows::core::BOOL;
use windows::Win32::Foundation::HMODULE;
use windows::Win32::System::SystemServices::DLL_PROCESS_ATTACH;

/// Repère lu par l'installateur pour reconnaître notre fichier.
// Exporté : sans cela, l'optimisation le supprimerait.
#[no_mangle]
pub static FS_PLUS_MARK: [u8; 13] = *b"FS-PLUS-ADDON";

/// Seule application visée.
const HOST: &str = "francestudent-gpt.exe";

fn is_host() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|p| Some(p.file_name()?.eq_ignore_ascii_case(HOST)))
        .unwrap_or(false)
}

#[no_mangle]
extern "system" fn DllMain(
    _module: HMODULE,
    reason: u32,
    _reserved: *mut core::ffi::c_void,
) -> BOOL {
    if reason == DLL_PROCESS_ATTACH && is_host() && std::env::var_os("FS_PLUS_OFF").is_none() {
        // Une panique ne doit jamais atteindre l'application.
        let _ = std::panic::catch_unwind(|| unsafe { hook::install() });
    }
    true.into()
}
