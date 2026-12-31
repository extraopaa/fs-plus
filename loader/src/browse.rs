//! Navigateur du mode Work (Windows) : une seconde page WebView2, posée sur le panneau de droite.
//!
//! Elle a son propre dossier de données (`FS Plus/browse`) : les sites ne voient ni la session
//! FranceStudent ni les outils de l'application. Tout se passe sur le fil de la fenêtre, comme
//! l'exige WebView2. La page envoie `fsplus:browse:<json>` ; les réponses et l'état repartent par
//! le canal `work` (`{"id", ...}` et `{"browse": {...}}`).

use serde_json::{json, Value};
use std::cell::RefCell;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    take_pwstr, CreateCoreWebView2ControllerCompletedHandler,
    CreateCoreWebView2EnvironmentCompletedHandler, DocumentTitleChangedEventHandler,
    ExecuteScriptCompletedHandler, NavigationCompletedEventHandler, NavigationStartingEventHandler,
    NewWindowRequestedEventHandler, SourceChangedEventHandler,
};
use windows::core::{BOOL, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::RECT;

/// Texte et éléments utilisables de la page, numérotés pour `click` et `type`.
const READ: &str = r#"(() => {
  // Certains sites rangent leur contenu dans des blocs isolés, qu'il faut parcourir un par un.
  const roots = [document];
  for (let i = 0; i < roots.length && roots.length < 2000; i++) {
    for (const e of roots[i].querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot);
  }
  const drawn = (e) => {
    const display = getComputedStyle(e).display;
    return display === 'contents' ? drawn(e.parentElement ?? e.getRootNode().host) : e.getClientRects().length > 0;
  };
  const parts = [document.body?.innerText ?? ''];
  for (const root of roots.slice(1)) {
    for (const e of root.children) {
      if (e.innerText && !/^(style|script|template)$/i.test(e.tagName) && drawn(e)) parts.push(e.innerText);
    }
  }
  const text = parts.map((p) => p.trim()).filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n');
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const wanted = 'a[href],button,input:not([type=hidden]):not([type=password]),textarea,select,[role=button],[role=link],[contenteditable=true]';
  const list = roots.flatMap((r) => [...r.querySelectorAll(wanted)]).filter(seen).slice(0, 150);
  window.__fsBrowse = list;
  const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.placeholder || e.name || e.title || '')
    .trim().replace(/\s+/g, ' ').slice(0, 80);
  return {
    url: location.href,
    title: document.title,
    text: text.slice(0, 8000),
    items: list.map((e, i) => `[${i + 1}] ${e.tagName.toLowerCase()}${e.type ? ':' + e.type : ''} ${name(e)}`),
  };
})()"#;

#[derive(Default)]
struct Browser {
    controller: Option<ICoreWebView2Controller>,
    view: Option<ICoreWebView2>,
    opening: bool,
    /// Adresse demandée avant que la page soit prête.
    wanted: Option<String>,
    /// Demandes qui attendent la fin du chargement.
    loading: Vec<Value>,
    bounds: RECT,
    shown: bool,
}

thread_local! {
    static BROWSER: RefCell<Browser> = RefCell::new(Browser::default());
}

type Outcome<T> = Result<T, String>;

fn failed(error: windows::core::Error) -> String {
    error.message()
}

fn answer(id: &Value, result: Outcome<Value>) {
    let answer = match result {
        Ok(value) => json!({ "id": id, "ok": true, "value": value }),
        Err(error) => json!({ "id": id, "ok": false, "error": error }),
    };
    crate::work::push(answer);
}

fn view() -> Option<ICoreWebView2> {
    BROWSER.with(|b| b.borrow().view.clone())
}

/// Demande de la page : `{"id": 1, "op": "...", ...}`.
pub unsafe fn handle(message: &str) {
    let Ok(request) = serde_json::from_str::<Value>(message) else {
        return;
    };
    let id = request["id"].clone();
    match perform(&request) {
        Ok(Some(value)) => answer(&id, Ok(value)),
        Ok(None) => {} // la réponse viendra plus tard
        Err(error) => answer(&id, Err(error)),
    }
}

unsafe fn perform(request: &Value) -> Outcome<Option<Value>> {
    let id = &request["id"];
    let op = request["op"].as_str().unwrap_or_default();
    match op {
        "place" => {
            place(request);
            return Ok(Some(Value::Null));
        }
        "open" => {
            open(id, request["url"].as_str().unwrap_or_default())?;
            return Ok(None);
        }
        _ => {}
    }
    let view = view().ok_or("No page is open.")?;
    let index = request["index"].as_u64().unwrap_or_default();
    match op {
        "back" => view.GoBack().map_err(failed)?,
        "forward" => view.GoForward().map_err(failed)?,
        "reload" => view.Reload().map_err(failed)?,
        "read" => return script(&view, id, READ),
        "click" => {
            let code = format!(
                r#"(() => {{
    const e = window.__fsBrowse?.[{index} - 1];
    if (!e?.isConnected) return {{ error: 'Unknown element. Read the page again.' }};
    e.scrollIntoView({{ block: 'center' }});
    e.focus();
    e.click();
    return {{ done: true }};
  }})()"#
            );
            return script(&view, id, &code);
        }
        "type" => {
            let text = json!(request["text"].as_str().unwrap_or_default());
            let code = format!(
                r#"(() => {{
    const e = window.__fsBrowse?.[{index} - 1];
    if (!e?.isConnected) return {{ error: 'Unknown element. Read the page again.' }};
    if (e.type === 'password') return {{ error: 'The user must type passwords.' }};
    e.scrollIntoView({{ block: 'center' }});
    e.focus();
    const text = {text};
    if (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) {{
      const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const set = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (set) set.call(e, text);
      else e.value = text;
      e.dispatchEvent(new Event('input', {{ bubbles: true }}));
      e.dispatchEvent(new Event('change', {{ bubbles: true }}));
    }} else {{
      if (e.select) e.select();
      document.execCommand('insertText', false, text);
    }}
    return {{ done: true }};
  }})()"#
            );
            return script(&view, id, &code);
        }
        "scroll" => {
            let way = if request["up"] == json!(true) {
                "-"
            } else {
                ""
            };
            let code = format!("(scrollBy(0, {way}innerHeight * 0.8), {{ done: true }})");
            return script(&view, id, &code);
        }
        _ => return Err("Unknown request.".into()),
    }
    Ok(Some(Value::Null))
}

/// Lance un script dans le site. Son résultat est une donnée, jamais du code.
unsafe fn script(view: &ICoreWebView2, id: &Value, code: &str) -> Outcome<Option<Value>> {
    let id = id.clone();
    let done = ExecuteScriptCompletedHandler::create(Box::new(move |result, text: String| {
        let value = result
            .map_err(failed)
            .and_then(|_| serde_json::from_str::<Value>(&text).map_err(|e| e.to_string()));
        answer(
            &id,
            match value {
                Ok(value) if value["error"].is_string() => {
                    Err(value["error"].as_str().unwrap_or_default().to_owned())
                }
                other => other,
            },
        );
        Ok(())
    }));
    view.ExecuteScript(&HSTRING::from(code), &done)
        .map_err(failed)?;
    Ok(None)
}

/// Suit le panneau. Les mesures viennent de la page, déjà en pixels de l'écran.
unsafe fn place(request: &Value) {
    let size = |key: &str| request[key].as_f64().unwrap_or_default().round() as i32;
    let (left, top) = (size("x"), size("y"));
    let bounds = RECT {
        left,
        top,
        right: left + size("w").max(0),
        bottom: top + size("h").max(0),
    };
    let shown = request["shown"] == json!(true);
    let controller = BROWSER.with(|b| {
        let mut b = b.borrow_mut();
        b.bounds = bounds;
        b.shown = shown;
        b.controller.clone()
    });
    if let Some(controller) = controller {
        let _ = controller.SetBounds(bounds);
        let _ = controller.SetIsVisible(shown);
    }
}

/// Les adresses de fichiers, de scripts et de l'application elle-même sont refusées.
fn web(url: &str) -> bool {
    if url.len() > 2048 || url.chars().any(|c| c.is_control()) {
        return false;
    }
    let url = url.to_ascii_lowercase();
    let Some(rest) = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
    else {
        return false;
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let host = host.rsplit('@').next().unwrap_or_default();
    let host = host.split(':').next().unwrap_or_default();
    !host.is_empty() && host != "tauri.localhost" && host != "ipc.localhost"
}

fn fail(error: &str) {
    crate::log::line(&format!("navigateur Work : {error}"));
    let waiting = BROWSER.with(|b| {
        let mut b = b.borrow_mut();
        b.opening = false;
        std::mem::take(&mut b.loading)
    });
    for id in waiting {
        answer(&id, Err(error.to_owned()));
    }
}

unsafe fn open(id: &Value, url: &str) -> Outcome<()> {
    if !web(url) {
        return Err("Only http and https addresses are allowed.".into());
    }
    let ready = BROWSER.with(|b| {
        let mut b = b.borrow_mut();
        b.loading.push(id.clone());
        if b.view.is_none() {
            b.wanted = Some(url.to_owned());
        }
        b.view.clone()
    });
    let result = match ready {
        Some(view) => view.Navigate(&HSTRING::from(url)),
        None if BROWSER.with(|b| std::mem::replace(&mut b.borrow_mut().opening, true)) => Ok(()),
        None => create(),
    };
    result.map_err(|e| {
        BROWSER.with(|b| {
            let mut b = b.borrow_mut();
            b.loading.retain(|waiting| waiting != id);
            b.opening = false;
        });
        failed(e)
    })
}

/// Crée un environnement WebView2 à part, avec son propre dossier de données.
unsafe fn create() -> windows::core::Result<()> {
    if crate::window::parent().is_invalid() {
        return Err(windows::core::Error::empty());
    }
    let folder = crate::log::dir()
        .ok_or_else(windows::core::Error::empty)?
        .join("browse");
    std::fs::create_dir_all(&folder).map_err(|_| windows::core::Error::empty())?;
    let folder = HSTRING::from(folder.to_string_lossy().into_owned());
    let done =
        CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |result, env| {
            let created = result
                .and_then(|_| env.ok_or_else(windows::core::Error::empty))
                .and_then(|env| controller(&env));
            if let Err(error) = created {
                fail(&failed(error));
            }
            Ok(())
        }));
    CreateCoreWebView2EnvironmentWithOptions(
        PCWSTR::null(),
        &folder,
        None::<&ICoreWebView2EnvironmentOptions>,
        &done,
    )
}

unsafe fn controller(env: &ICoreWebView2Environment) -> windows::core::Result<()> {
    let parent = crate::window::parent();
    let done = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(|result, ctrl| {
        let ready = result
            .and_then(|_| ctrl.ok_or_else(windows::core::Error::empty))
            .and_then(|ctrl| ready(ctrl));
        if let Err(error) = ready {
            fail(&failed(error));
        }
        Ok(())
    }));
    env.CreateCoreWebView2Controller(parent, &done)
}

unsafe fn ready(controller: ICoreWebView2Controller) -> windows::core::Result<()> {
    let view = controller.CoreWebView2()?;
    let settings = view.Settings()?;
    settings.SetIsWebMessageEnabled(false)?;
    settings.SetAreHostObjectsAllowed(false)?;

    let mut token = 0;
    view.add_NavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                let mut url = PWSTR::null();
                args.Uri(&mut url)?;
                let url = take_pwstr(url);
                if !web(&url) && url != "about:blank" {
                    args.SetCancel(true)?;
                }
            }
            describe(true);
            Ok(())
        })),
        &mut token,
    )?;
    view.add_NavigationCompleted(
        &NavigationCompletedEventHandler::create(Box::new(|_, args| {
            let mut fine = BOOL(0);
            let mut status = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
            if let Some(args) = args {
                args.IsSuccess(&mut fine)?;
                let _ = args.WebErrorStatus(&mut status);
            }
            // Une redirection ou nouvelle navigation annule la précédente : ne pas afficher d'erreur.
            if !fine.as_bool() && status == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
                return Ok(());
            }
            let state = describe(false);
            if !fine.as_bool() {
                crate::log::line(&format!("navigateur Work : échec navigation ({status:?})"));
            }
            for id in BROWSER.with(|b| std::mem::take(&mut b.borrow_mut().loading)) {
                answer(
                    &id,
                    if fine.as_bool() {
                        Ok(state.clone())
                    } else {
                        Err(format!("Impossible de charger la page (code WebView2 : {}).", status.0))
                    },
                );
            }
            Ok(())
        })),
        &mut token,
    )?;
    view.add_SourceChanged(
        &SourceChangedEventHandler::create(Box::new(|_, _| {
            describe(false);
            Ok(())
        })),
        &mut token,
    )?;
    view.add_DocumentTitleChanged(
        &DocumentTitleChangedEventHandler::create(Box::new(|_, _| {
            describe(false);
            Ok(())
        })),
        &mut token,
    )?;
    // Un lien prévu pour une nouvelle fenêtre s'ouvre dans la même page.
    view.add_NewWindowRequested(
        &NewWindowRequestedEventHandler::create(Box::new(|view, args| {
            if let (Some(view), Some(args)) = (view, args) {
                let mut url = PWSTR::null();
                args.Uri(&mut url)?;
                args.SetHandled(true)?;
                let url = take_pwstr(url);
                if web(&url) {
                    view.Navigate(&HSTRING::from(url))?;
                }
            }
            Ok(())
        })),
        &mut token,
    )?;

    let (bounds, shown, wanted) = BROWSER.with(|b| {
        let mut b = b.borrow_mut();
        b.controller = Some(controller.clone());
        b.view = Some(view.clone());
        b.opening = false;
        (b.bounds, b.shown, b.wanted.take())
    });
    controller.SetBounds(bounds)?;
    controller.SetIsVisible(shown)?;
    if let Some(url) = wanted {
        view.Navigate(&HSTRING::from(url))?;
    }
    Ok(())
}

/// Adresse, titre et boutons à afficher dans le panneau.
unsafe fn describe(loading: bool) -> Value {
    let Some(view) = view() else {
        return Value::Null;
    };
    let (mut url, mut title) = (PWSTR::null(), PWSTR::null());
    let (mut back, mut forward) = (BOOL(0), BOOL(0));
    let _ = view.Source(&mut url);
    let _ = view.DocumentTitle(&mut title);
    let _ = view.CanGoBack(&mut back);
    let _ = view.CanGoForward(&mut forward);
    let state = json!({
        "url": take_pwstr(url),
        "title": take_pwstr(title),
        "back": back.as_bool(),
        "forward": forward.as_bool(),
        "loading": loading,
    });
    crate::work::push(json!({ "browse": state }));
    state
}
