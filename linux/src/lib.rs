//! FS Plus pour FranceStudent IA sur Linux (WebKitGTK 4.0 / 4.1 via LD_PRELOAD).
//! Injecte l'interface FS Plus et relie le mode Work (work-core) sans dépendance GTK à la compilation.

#![cfg_attr(not(target_os = "linux"), allow(dead_code, unused_imports))]

use core::ffi::{c_char, c_int, c_uint, c_void};
use serde_json::{json, Value};
use std::ffi::{CStr, CString};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::process::Command;
use std::ptr;
use std::sync::atomic::{AtomicPtr, Ordering};
use work_core::{Engine, StreamEvent};

const SHIM_JS: &str = include_str!("shim.js");
const PAGE_JS: &str = include_str!(concat!(env!("OUT_DIR"), "/page.js"));

static WEBVIEW: AtomicPtr<c_void> = AtomicPtr::new(ptr::null_mut());

fn disabled() -> bool {
    std::env::var_os("FS_PLUS_OFF").is_some_and(|v| v == "1" || v == "true")
}

fn data_dir() -> Result<PathBuf, String> {
    if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
        let dir = PathBuf::from(xdg).join("fs-plus");
        let _ = fs::create_dir_all(&dir);
        return Ok(dir);
    }
    let home = std::env::var_os("HOME").ok_or_else(|| "HOME introuvable.".to_owned())?;
    let dir = PathBuf::from(home).join(".local/share/fs-plus");
    let _ = fs::create_dir_all(&dir);
    Ok(dir)
}

fn log_line(msg: &str) {
    if let Ok(dir) = data_dir() {
        if let Ok(mut f) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("fs-plus.log"))
        {
            let _ = writeln!(f, "{msg}");
        }
    }
}

fn open_external(url: &str) {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://")
        || trimmed.starts_with("http://")
        || trimmed.starts_with("mailto:"))
    {
        return;
    }
    let _ = Command::new("xdg-open").arg(trimmed).spawn();
}

#[cfg(target_os = "linux")]
mod webkit {
    use super::*;

    const RTLD_NEXT: *mut c_void = -1isize as *mut c_void;
    const RTLD_DEFAULT: *mut c_void = ptr::null_mut();

    extern "C" {
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }

    unsafe fn sym(handle: *mut c_void, name: &str) -> *mut c_void {
        let Ok(c) = CString::new(name) else {
            return ptr::null_mut();
        };
        dlsym(handle, c.as_ptr())
    }

    type FnUcmNew = unsafe extern "C" fn() -> *mut c_void;
    type FnWebViewNewWithUcm = unsafe extern "C" fn(*mut c_void) -> *mut c_void;
    type FnScriptNew = unsafe extern "C" fn(
        *const c_char,
        c_int,
        c_int,
        *const *const c_char,
        *const *const c_char,
    ) -> *mut c_void;
    type FnScriptUnref = unsafe extern "C" fn(*mut c_void);
    type FnUcmAddScript = unsafe extern "C" fn(*mut c_void, *mut c_void);
    type FnUcmRegHandler = unsafe extern "C" fn(*mut c_void, *const c_char) -> c_int;
    type FnSignalConnect = unsafe extern "C" fn(
        *mut c_void,
        *const c_char,
        *mut c_void,
        *mut c_void,
        *mut c_void,
        c_uint,
    ) -> usize;
    type FnJsResultGetVal = unsafe extern "C" fn(*mut c_void) -> *mut c_void;
    type FnJscToString = unsafe extern "C" fn(*mut c_void) -> *mut c_char;
    type FnGFree = unsafe extern "C" fn(*mut c_void);
    type FnGIdleAdd = unsafe extern "C" fn(unsafe extern "C" fn(*mut c_void) -> c_int, *mut c_void) -> c_uint;
    type FnEvalJs = unsafe extern "C" fn(
        *mut c_void,
        *const c_char,
        isize,
        *const c_char,
        *const c_char,
        *mut c_void,
        *mut c_void,
        *mut c_void,
    );
    type FnRunJsLegacy = unsafe extern "C" fn(*mut c_void, *const c_char, *mut c_void, *mut c_void, *mut c_void);

    unsafe fn inject_into_ucm(ucm: *mut c_void) {
        if ucm.is_null() || disabled() {
            return;
        }
        let script_new_p = sym(RTLD_DEFAULT, "webkit_user_script_new");
        let add_script_p = sym(RTLD_DEFAULT, "webkit_user_content_manager_add_script");
        let unref_p = sym(RTLD_DEFAULT, "webkit_user_script_unref");
        let reg_p = sym(
            RTLD_DEFAULT,
            "webkit_user_content_manager_register_script_message_handler",
        );
        let connect_p = sym(RTLD_DEFAULT, "g_signal_connect_data");

        if !script_new_p.is_null() && !add_script_p.is_null() {
            let script_new: FnScriptNew = std::mem::transmute(script_new_p);
            let add_script: FnUcmAddScript = std::mem::transmute(add_script_p);
            let unref: Option<FnScriptUnref> = if unref_p.is_null() {
                None
            } else {
                Some(std::mem::transmute(unref_p))
            };
            let full = format!("{SHIM_JS}\n{PAGE_JS}\n");
            if let Ok(c_src) = CString::new(full) {
                // WEBKIT_USER_CONTENT_INJECT_TOP_FRAME = 1, WEBKIT_USER_SCRIPT_INJECT_AT_DOCUMENT_START = 0
                let script = script_new(c_src.as_ptr(), 1, 0, ptr::null(), ptr::null());
                if !script.is_null() {
                    add_script(ucm, script);
                    if let Some(u) = unref {
                        u(script);
                    }
                }
            }
        }

        if !reg_p.is_null() && !connect_p.is_null() {
            let reg: FnUcmRegHandler = std::mem::transmute(reg_p);
            let connect: FnSignalConnect = std::mem::transmute(connect_p);
            let name = CString::new("fsplus").unwrap();
            let sig = CString::new("script-message-received::fsplus").unwrap();
            let _ = reg(ucm, name.as_ptr());
            connect(
                ucm,
                sig.as_ptr(),
                on_script_message as *mut c_void,
                ptr::null_mut(),
                ptr::null_mut(),
                0,
            );
        }
    }

    #[no_mangle]
    pub unsafe extern "C" fn webkit_user_content_manager_new() -> *mut c_void {
        let orig_p = sym(RTLD_NEXT, "webkit_user_content_manager_new");
        if orig_p.is_null() {
            return ptr::null_mut();
        }
        let orig: FnUcmNew = std::mem::transmute(orig_p);
        let ucm = orig();
        inject_into_ucm(ucm);
        ucm
    }

    #[no_mangle]
    pub unsafe extern "C" fn webkit_web_view_new_with_user_content_manager(
        ucm: *mut c_void,
    ) -> *mut c_void {
        let orig_p = sym(RTLD_NEXT, "webkit_web_view_new_with_user_content_manager");
        if orig_p.is_null() {
            return ptr::null_mut();
        }
        let orig: FnWebViewNewWithUcm = std::mem::transmute(orig_p);
        let view = orig(ucm);
        if !view.is_null() {
            WEBVIEW.store(view, Ordering::SeqCst);
        }
        view
    }

    unsafe extern "C" fn on_script_message(
        _ucm: *mut c_void,
        js_result: *mut c_void,
        _user_data: *mut c_void,
    ) {
        if js_result.is_null() {
            return;
        }
        let get_val_p = sym(RTLD_DEFAULT, "webkit_javascript_result_get_js_value");
        let to_str_p = sym(RTLD_DEFAULT, "jsc_value_to_string");
        let g_free_p = sym(RTLD_DEFAULT, "g_free");
        if get_val_p.is_null() || to_str_p.is_null() {
            return;
        }
        let get_val: FnJsResultGetVal = std::mem::transmute(get_val_p);
        let to_str: FnJscToString = std::mem::transmute(to_str_p);
        let val = get_val(js_result);
        if val.is_null() {
            return;
        }
        let c_str = to_str(val);
        if c_str.is_null() {
            return;
        }
        let text = CStr::from_ptr(c_str).to_string_lossy().into_owned();
        if !g_free_p.is_null() {
            let g_free: FnGFree = std::mem::transmute(g_free_p);
            g_free(c_str as *mut c_void);
        }
        dispatch_message(&text);
    }

    unsafe extern "C" fn eval_on_main(data: *mut c_void) -> c_int {
        let code = Box::from_raw(data as *mut CString);
        let view = WEBVIEW.load(Ordering::SeqCst);
        if !view.is_null() {
            let eval_p = sym(RTLD_DEFAULT, "webkit_web_view_evaluate_javascript");
            if !eval_p.is_null() {
                let eval: FnEvalJs = std::mem::transmute(eval_p);
                eval(
                    view,
                    code.as_ptr(),
                    -1,
                    ptr::null(),
                    ptr::null(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                );
            } else {
                let run_p = sym(RTLD_DEFAULT, "webkit_web_view_run_javascript");
                if !run_p.is_null() {
                    let run: FnRunJsLegacy = std::mem::transmute(run_p);
                    run(
                        view,
                        code.as_ptr(),
                        ptr::null_mut(),
                        ptr::null_mut(),
                        ptr::null_mut(),
                    );
                }
            }
        }
        0 // G_SOURCE_REMOVE
    }

    pub fn send_to_page(channel: &str, payload: &str) {
        let wrapped = format!("{channel}:{payload}");
        let Ok(json_str) = serde_json::to_string(&wrapped) else {
            return;
        };
        let js = format!("window.__fsPlusDeliver && window.__fsPlusDeliver({json_str});");
        let Ok(c_js) = CString::new(js) else {
            return;
        };
        unsafe {
            let idle_p = sym(RTLD_DEFAULT, "g_idle_add");
            if !idle_p.is_null() {
                let idle: FnGIdleAdd = std::mem::transmute(idle_p);
                let boxed = Box::into_raw(Box::new(c_js)) as *mut c_void;
                idle(eval_on_main, boxed);
            }
        }
    }
}

#[cfg(not(target_os = "linux"))]
mod webkit {
    pub fn send_to_page(_channel: &str, _payload: &str) {}
}

fn dispatch_message(msg: &str) {
    if let Some(rest) = msg.strip_prefix("fsplus:work:") {
        run_work(rest);
    } else if let Some(rest) = msg.strip_prefix("fsplus:open:") {
        open_external(rest);
    } else if let Some(rest) = msg.strip_prefix("fsplus:report:") {
        log_line(rest);
    }
}

fn run_work(message: &str) {
    let Ok(request) = serde_json::from_str::<Value>(message) else {
        return;
    };
    let id = request["id"].as_u64().unwrap_or(0) as u32;
    std::thread::spawn(move || {
        let result = std::panic::catch_unwind(|| perform_work(&request, id))
            .unwrap_or_else(|_| Err("Erreur interne.".to_owned()));
        let answer = match result {
            Ok(value) => json!({ "id": id, "ok": true, "value": value }),
            Err(error) => json!({ "id": id, "ok": false, "error": error }),
        };
        webkit::send_to_page("fsplus:work", &answer.to_string());
    });
}

fn perform_work(request: &Value, id: u32) -> Result<Value, String> {
    let op = request["op"].as_str().unwrap_or_default();
    let text = |key: &str| request[key].as_str().unwrap_or_default();
    if op == "import" {
        return work_core::import::run(request, &data_dir()?);
    }
    if op == "kill" {
        let run = request["run"].as_u64().unwrap_or(0) as u32;
        work_core::kill(run);
        return Ok(Value::Null);
    }
    if op == "drop" {
        return work_core::drop_files(request);
    }
    if op == "shell" {
        return work_core::shell(request);
    }
    let engine = Engine::discover(&data_dir()?)?;
    match op {
        "project" => Ok(engine.project()),
        "set_project" => engine.set_project(text("path")),
        "files" => Ok(json!(engine.files()?)),
        "read" => engine.read(text("path")),
        "changes" => Ok(json!(engine.changes()?)),
        "diff" => engine.diff(text("path")),
        "before" => engine.before(text("path")),
        "after" => engine.after(text("snap")).map(|_| Value::Null),
        "undo" => engine.undo(text("snap")).map(|_| Value::Null),
        "reveal" => engine.reveal(text("path")).map(|_| Value::Null),
        "run" => {
            let command = text("command").to_owned();
            let root = engine.root().to_path_buf();
            work_core::spawn(
                &root,
                &command,
                id,
                Box::new(move |event| {
                    let value = match event {
                        StreamEvent::Data(data) => json!({ "run": id, "data": data }),
                        StreamEvent::Done {
                            code,
                            killed,
                            duration_ms,
                        } => json!({
                            "run": id,
                            "done": true,
                            "code": code,
                            "killed": killed,
                            "duration_ms": duration_ms,
                        }),
                    };
                    webkit::send_to_page("fsplus:work", &value.to_string());
                }),
            )?;
            Ok(Value::Null)
        }
        _ => Err("Demande inconnue.".to_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_script_is_embedded() {
        assert!(!SHIM_JS.is_empty());
        assert!(!PAGE_JS.is_empty());
    }
}
