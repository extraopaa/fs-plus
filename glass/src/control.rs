//! Onglet « Contrôle du PC » des réglages : son entrée dans la navigation et sa page.

use crate::{chrome::listen, desktop, settings};
use std::cell::{Cell, RefCell};
use wasm_bindgen::{prelude::*, JsCast};
use web_sys::{Document, Element, Event, HtmlElement};

const ID: &str = "fs-control";
/// Entrée ajoutée dans la navigation des réglages.
const TAB: &str = "control";
/// Page du contrôle, insérée dans la zone de contenu des réglages.
const PAGE: &str = "fs-control-page";
/// Icône de pointeur (souris).
const ICON: &str = "m4 4 7.07 17 2.51-7.39L21 11.07z";

thread_local! {
    static STATUS: RefCell<String> = RefCell::new("off".into());
    /// Demander l'accord avant chaque clic ou frappe.
    static CONFIRM: Cell<bool> = const { Cell::new(false) };
    /// L'onglet Contrôle du PC est choisi.
    static ACTIVE: Cell<bool> = const { Cell::new(false) };
}

fn html(french: bool) -> String {
    let t = |fr: &'static str, en: &'static str| if french { fr } else { en };
    let mac = settings::mac();
    let permissions = if mac {
        format!(
            "<section class=\"fs-ctrl-section\">\
             <h3>{title}</h3>\
             <p>{sub}</p>\
             <ul><li>{a}</li><li>{b}</li></ul>\
             </section>",
            title = t("Autorisations macOS", "macOS permissions"),
            sub = t(
                "Dans Réglages Système › Confidentialité et sécurité :",
                "In System Settings › Privacy & Security:",
            ),
            a = t(
                "Accessibilité : souris, clavier et Échap ×2.",
                "Accessibility: mouse, keyboard and Esc ×2.",
            ),
            b = t(
                "Enregistrement de l'écran : captures.",
                "Screen Recording: screenshots.",
            ),
        )
    } else {
        String::new()
    };
    let confirm_hint = if mac {
        t(
            "Demande ton accord dans une fenêtre avant chaque clic, frappe ou commande.",
            "Asks for your consent in a dialog before every click, keystroke or command.",
        )
    } else {
        t(
            "Windows · 15 min maximum, sans reprise automatique. La confirmation des gestes est réactivée à chaque arrêt. Arrête la télécommande mobile avant de commencer.",
            "Windows · Up to 15 minutes, no automatic restart. Action confirmations reset on stop. Disconnect mobile control first.",
        )
    };
    format!(
        r#"<div id="fs-control-root" class="fs-ctrl" data-state="off">
  <section class="fs-ctrl-section">
    <div class="fs-ctrl-row">
      <div class="fs-ctrl-copy">
        <h3 id="fs-control-label">{allow}</h3>
        <p id="fs-control-hint">{off_hint}</p>
      </div>
      <button type="button" role="switch" class="lg-switch fs-ctrl-switch" id="fs-control-on" aria-labelledby="fs-control-label" aria-describedby="fs-control-hint" aria-checked="false"></button>
    </div>
    <div class="fs-ctrl-status-row">
      <span class="fs-ctrl-dot" aria-hidden="true"></span>
      <span id="fs-control-status" role="status">{off}</span>
    </div>
    <div class="fs-ctrl-stop-row">
      <button type="button" class="fs-ctrl-stop" data-fs-ctrl="stop">{stop}</button>
      <span class="fs-ctrl-key">{esc}</span>
    </div>
  </section>
  <section class="fs-ctrl-section">
    <div class="fs-ctrl-row">
      <div class="fs-ctrl-copy">
        <h3 id="fs-control-confirm-label">{confirm}</h3>
        <p id="fs-control-confirm-hint">{confirm_hint}</p>
      </div>
      <button type="button" role="switch" class="lg-switch fs-ctrl-switch" id="fs-control-confirm" aria-labelledby="fs-control-confirm-label" aria-describedby="fs-control-confirm-hint" aria-checked="false"></button>
    </div>
  </section>
  <section class="fs-ctrl-section">
    <h3>{prereq}</h3>
    <p>{prereq_sub}</p>
    <ul><li>{p1}</li><li>{p2}</li><li>{p3}</li></ul>
  </section>
  {permissions}
  <details class="fs-ctrl-section">
    <summary>{use_title}</summary>
    <p>{use_body}</p>
  </details>
  <details class="fs-ctrl-section">
    <summary>{limits_title}</summary>
    <ul><li>{k1}</li><li>{k2}</li><li>{k3}</li><li>{k4}</li></ul>
  </details>
</div>"#,
        allow = t("Autoriser le contrôle du PC", "Allow PC control"),
        off = t("Désactivé", "Off"),
        off_hint = t(
            "Autorise l'IA à voir l'écran et à agir sur ce PC.",
            "Lets the AI see the screen and act on this PC.",
        ),
        stop = t("Arrêter le contrôle", "Stop control"),
        esc = t(
            "Appuie deux fois sur <kbd>Échap</kbd> pour arrêter.",
            "Press <kbd>Esc</kbd> twice to stop.",
        ),
        confirm = t("Demander avant chaque action", "Ask before every action"),
        confirm_hint = confirm_hint,
        prereq = t("Prérequis", "Requirements"),
        prereq_sub = t(
            "Vérifie ces réglages dans Paramètres › Ordinateur.",
            "Check these settings in Settings › Computer.",
        ),
        p1 = t(
            "Activer les outils sur cet ordinateur.",
            "Turn on tools on this computer.",
        ),
        p2 = t(
            "Choisir un dossier de travail.",
            "Choose a working folder.",
        ),
        p3 = t("Autoriser les commandes.", "Allow commands."),
        permissions = permissions,
        use_title = t("Utiliser le contrôle du PC", "Using PC control"),
        use_body = t(
            "Active le contrôle, réponds à la demande d'autorisation, puis décris l'action dans une nouvelle conversation Claude ou GPT. Tu peux reprendre la main à tout moment.",
            "Turn on control, accept the permission prompt, then describe the action in a new Claude or GPT chat. You can take back control at any time.",
        ),
        limits_title = t("Captures, quota et limites", "Screenshots, quota and limits"),
        k1 = t(
            "L'IA peut voir tout l'écran. Ferme les fenêtres contenant des informations privées.",
            "The AI sees the whole screen. Close windows with private information.",
        ),
        k2 = t(
            "Les captures sont envoyées à France Student et au fournisseur du modèle, puis effacées après un jour.",
            "Screenshots are sent to France Student and the model provider, then erased after one day.",
        ),
        k3 = t(
            "Chaque commande compte comme un message dans ton quota quotidien. Une courte consigne est ajoutée au premier message.",
            "Each command counts as a message in your daily quota. A short note is added to your first message.",
        ),
        k4 = t(
            "Les terminaux, la fenêtre Exécuter, le registre et les champs de mot de passe sont bloqués.",
            "Terminals, the Run dialog, the Registry and password fields are blocked.",
        ),
    )
}

/// Libellé court et phrase d'aide pour l'état courant.
fn state_text(french: bool) -> (&'static str, &'static str) {
    let (fr, en) = STATUS.with(|s| match s.borrow().as_str() {
        "asking" => (
            ("En attente de ton accord", "Réponds à la fenêtre pour autoriser ou refuser."),
            (
                "Waiting for your consent",
                "Answer the dialog to allow or refuse.",
            ),
        ),
        "ready" => (
            ("Prêt", "Demande à l'IA de faire quelque chose sur ton PC."),
            ("Ready", "Ask the AI to do something on your PC."),
        ),
        "stopped" => (
            ("Arrêté", "Contrôle arrêté. Rallume l'interrupteur pour recommencer."),
            ("Stopped", "Control stopped. Turn the switch back on to start again."),
        ),
        _ => (
            ("Désactivé", "Active le contrôle pour laisser l'IA voir l'écran et agir sur ton PC."),
            ("Off", "Turn on control to let the AI see the screen and act on your PC."),
        ),
    });
    if french {
        fr
    } else {
        en
    }
}

/// Résumé court de l'état, pour le diagnostic de la section FS Plus.
pub fn summary(french: bool) -> String {
    let (fr, en) = STATUS.with(|s| match s.borrow().as_str() {
        "asking" => ("en attente d'accord", "waiting for consent"),
        "ready" => ("prêt", "ready"),
        "stopped" => ("arrêté", "stopped"),
        _ => ("désactivé", "off"),
    });
    if french {
        fr.into()
    } else {
        en.into()
    }
}

fn tab_class(mobile: bool, active: bool) -> String {
    let base = if mobile {
        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors "
    } else {
        "flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors md:w-full "
    };
    let state = if active {
        "bg-accent text-accent-foreground font-medium"
    } else {
        "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
    };
    format!("{base}{state}")
}

const ACTIVE_TOKENS: [&str; 3] = ["bg-accent", "text-accent-foreground", "font-medium"];

fn is_active_class(class: &str) -> bool {
    class.split_whitespace().any(|c| ACTIVE_TOKENS.contains(&c))
}

/// Même classe sans la mise en valeur de l'onglet choisi.
fn dimmed(class: &str) -> String {
    let mut out: Vec<&str> = class
        .split_whitespace()
        .filter(|c| !ACTIVE_TOKENS.contains(c))
        .collect();
    if !out.contains(&"text-muted-foreground") {
        out.extend(["text-muted-foreground", "hover:bg-accent/60", "hover:text-foreground"]);
    }
    out.join(" ")
}

fn make_tab(doc: &Document, mobile: bool, label: &str) -> Result<Element, JsValue> {
    let button = doc.create_element("button")?;
    button.set_attribute("type", "button")?;
    button.set_attribute("data-fs-tab", TAB)?;
    button.set_class_name(&tab_class(mobile, false));
    let ns = "http://www.w3.org/2000/svg";
    let svg = doc.create_element_ns(Some(ns), "svg")?;
    for (name, value) in [
        ("class", "size-4 shrink-0"),
        ("viewBox", "0 0 24 24"),
        ("fill", "none"),
        ("stroke", "currentColor"),
        ("stroke-width", "2"),
        ("stroke-linecap", "round"),
        ("stroke-linejoin", "round"),
        ("aria-hidden", "true"),
    ] {
        svg.set_attribute(name, value)?;
    }
    let path = doc.create_element_ns(Some(ns), "path")?;
    path.set_attribute("d", ICON)?;
    svg.append_child(&path)?;
    button.append_child(&svg)?;
    let span = doc.create_element("span")?;
    span.set_text_content(Some(label));
    button.append_child(&span)?;
    Ok(button)
}

/// Une entrée « Contrôle du PC » après « Apparence », dans chaque barre de navigation des réglages.
fn ensure_tabs(doc: &Document, label: &str) -> Result<(), JsValue> {
    let navs = doc.query_selector_all("[role=dialog] nav")?;
    for i in 0..navs.length() {
        let Some(nav) = navs.item(i).and_then(|n| n.dyn_into::<Element>().ok()) else {
            continue;
        };
        let buttons = nav.query_selector_all("button")?;
        let mut appearance = None;
        for j in 0..buttons.length() {
            let Some(button) = buttons.item(j).and_then(|b| b.dyn_into::<Element>().ok()) else {
                continue;
            };
            let text = button.text_content().unwrap_or_default();
            if matches!(text.trim(), "Apparence" | "Appearance") {
                appearance = Some(button);
                break;
            }
        }
        let Some(appearance) = appearance else {
            continue;
        };
        let button = match nav.query_selector(&format!("[data-fs-tab={TAB}]"))? {
            Some(button) => button,
            None => {
                let mobile = appearance.class_name().contains("rounded-xl");
                let button = make_tab(doc, mobile, label)?;
                if let Some(parent) = appearance.parent_node() {
                    parent.insert_before(&button, appearance.next_sibling().as_ref())?;
                }
                button
            }
        };
        if let Some(span) = button.query_selector("span")? {
            if span.text_content().as_deref() != Some(label) {
                span.set_text_content(Some(label));
            }
        }
        let mobile = button.class_name().contains("rounded-xl");
        let class = tab_class(mobile, ACTIVE.get());
        if button.class_name() != class {
            button.set_class_name(&class);
        }
        // Un seul onglet en valeur : ceux de l'application sont éteints pendant que le nôtre est choisi.
        for j in 0..buttons.length() {
            let Some(other) = buttons.item(j).and_then(|b| b.dyn_into::<Element>().ok()) else {
                continue;
            };
            if other.get_attribute("data-fs-tab").is_some() {
                continue;
            }
            if ACTIVE.get() || crate::addon::is_active() {
                let current = other.class_name();
                if is_active_class(&current) {
                    let _ = other.set_attribute("data-fs-tab-class", &current);
                    other.set_class_name(&dimmed(&current));
                }
            } else if let Some(original) = other.get_attribute("data-fs-tab-class") {
                // L'application a pu réécrire la classe entre-temps : on ne restaure que la nôtre.
                if other.class_name() == dimmed(&original) {
                    other.set_class_name(&original);
                }
                let _ = other.remove_attribute("data-fs-tab-class");
            }
        }
    }
    Ok(())
}

/// Titre en haut de la page des réglages : celui de l'application est masqué pendant que
/// l'onglet est choisi, et un titre « Contrôle du PC » prend sa place.
fn title(scroll: &Element, ours: bool, label: &str) -> Result<(), JsValue> {
    let Some(header) = scroll.first_element_child() else {
        return Ok(());
    };
    // `.tracking-tight` est aussi la classe de notre propre titre : on ignore le nôtre.
    let Some(real) = header.query_selector(".tracking-tight:not([data-fs-tab-title])")? else {
        return Ok(());
    };
    let own = header.query_selector(&format!("[data-fs-tab-title={TAB}]"))?;
    if !ours {
        if let Some(own) = own {
            own.remove();
            if !crate::addon::is_active() {
                if let Ok(html) = real.dyn_into::<HtmlElement>() {
                    let _ = html.style().remove_property("display");
                }
            }
        }
        return Ok(());
    }
    if let Ok(html) = real.clone().dyn_into::<HtmlElement>() {
        if html.style().get_property_value("display").ok().as_deref() != Some("none") {
            let _ = html.style().set_property("display", "none");
        }
    }
    let own = match own {
        Some(own) => own,
        None => {
            let own = real
                .owner_document()
                .ok_or_else(|| JsValue::from_str("document"))?
                .create_element("div")?;
            own.set_class_name(&real.class_name());
            own.set_attribute("data-fs-tab-title", TAB)?;
            if let Some(parent) = real.parent_node() {
                parent.insert_before(&own, Some(&real))?;
            }
            own
        }
    };
    if own.text_content().as_deref() != Some(label) {
        own.set_text_content(Some(label));
    }
    Ok(())
}

pub fn is_active() -> bool {
    ACTIVE.get()
}

pub fn deactivate(doc: &Document) {
    if ACTIVE.replace(false) {
        let _ = mount(doc);
    }
}

/// Ajoute l'onglet dans la navigation des réglages et, s'il est choisi, sa page à la place
/// du contenu de la section affichée. Appelé à chaque balayage de la page.
pub fn mount(doc: &Document) -> Result<(), JsValue> {
    let Some(scroll) = doc.query_selector("[role=dialog] [data-settings-scroll]")? else {
        ACTIVE.set(false);
        return Ok(());
    };
    let french = settings::french(doc);
    let label = if french { "Contrôle PC" } else { "PC control" };
    ensure_tabs(doc, label)?;
    if ACTIVE.get() {
        let lang = if french { "1" } else { "0" };
        if let Some(old) = scroll.query_selector(&format!("#{PAGE}"))? {
            if old.get_attribute("data-fs-fr").as_deref() != Some(lang) {
                old.remove();
            }
        }
        if scroll.query_selector(&format!("#{PAGE}"))?.is_none() {
            let page = doc.create_element("div")?;
            page.set_id(PAGE);
            page.set_attribute("data-fs-fr", lang)?;
            page.set_class_name("space-y-4 pb-4 sm:space-y-5 sm:pb-0");
            page.set_inner_html(&format!(
                "<section id=\"{ID}\">{}</section>",
                html(french)
            ));
            scroll.append_child(&page)?;
        }
        // Le contenu de la section affichée par l'application reste monté mais caché.
        let children = scroll.children();
        for i in 1..children.length() {
            if let Some(child) = children.item(i) {
                if child.id() != PAGE && !child.has_attribute("data-fs-hidden") {
                    let _ = child.set_attribute("data-fs-hidden", "");
                }
            }
        }
        title(&scroll, true, label)?;
        show(doc);
    } else {
        if let Some(page) = scroll.query_selector(&format!("#{PAGE}"))? {
            page.remove();
        }
        if !crate::addon::is_active() {
            let marked = scroll.query_selector_all("[data-fs-hidden]")?;
            for i in 0..marked.length() {
                if let Some(el) = marked.item(i).and_then(|e| e.dyn_into::<Element>().ok()) {
                    let _ = el.remove_attribute("data-fs-hidden");
                }
            }
        }
        title(&scroll, false, label)?;
    }
    Ok(())
}

fn on() -> bool {
    STATUS.with(|s| ["asking", "ready"].contains(&s.borrow().as_str()))
}

fn confirm_on() -> bool {
    CONFIRM.with(|c| c.get())
}

/// Bandeau d'arrêt dans la page, sur macOS seulement : le bandeau natif n'existe que
/// sous Windows. Affiché quand le contrôle est prêt.
fn banner(doc: &Document) {
    let show = settings::mac() && STATUS.with(|s| s.borrow().as_str() == "ready");
    let Some(body) = doc.body() else {
        return;
    };
    let existing = doc.get_element_by_id("fs-control-banner");
    if !show {
        if let Some(el) = existing {
            let _ = el.remove_attribute("data-on");
        }
        return;
    }
    let french = settings::french(doc);
    let (text, stop) = if french {
        ("L'IA contrôle ton PC", "Arrêter")
    } else {
        ("The AI is controlling your PC", "Stop")
    };
    let el = match existing {
        Some(el) => el,
        None => {
            let Ok(el) = doc.create_element("div") else {
                return;
            };
            el.set_id("fs-control-banner");
            let _ = el.set_attribute("role", "status");
            let _ = body.append_child(&el);
            el
        }
    };
    match el.query_selector("span").ok().flatten() {
        Some(span) => {
            if span.text_content().as_deref() != Some(text) {
                span.set_text_content(Some(text));
            }
            if let Some(button) = doc.get_element_by_id("fs-control-stop") {
                if button.text_content().as_deref() != Some(stop) {
                    button.set_text_content(Some(stop));
                }
            }
        }
        None => {
            let (Ok(span), Ok(button)) = (doc.create_element("span"), doc.create_element("button"))
            else {
                return;
            };
            span.set_text_content(Some(text));
            button.set_id("fs-control-stop");
            let _ = button.set_attribute("type", "button");
            button.set_text_content(Some(stop));
            let _ = el.append_child(&span);
            let _ = el.append_child(&button);
        }
    }
    if !el.has_attribute("data-on") {
        let _ = el.set_attribute("data-on", "");
    }
}

/// Met à jour les interrupteurs et l'état, sans rien réécrire s'ils sont déjà justes.
fn show(doc: &Document) {
    if let Some(root) = doc.get_element_by_id("fs-control-root") {
        let want = STATUS.with(|s| s.borrow().clone());
        if root.get_attribute("data-state").as_deref() != Some(want.as_str()) {
            let _ = root.set_attribute("data-state", &want);
        }
    }
    if let Some(switch) = doc.get_element_by_id("fs-control-on") {
        let want = if on() { "true" } else { "false" };
        if switch.get_attribute("aria-checked").as_deref() != Some(want) {
            let _ = switch.set_attribute("aria-checked", want);
        }
    }
    if let Some(switch) = doc.get_element_by_id("fs-control-confirm") {
        let want = if confirm_on() { "true" } else { "false" };
        if switch.get_attribute("aria-checked").as_deref() != Some(want) {
            let _ = switch.set_attribute("aria-checked", want);
        }
    }
    let (label, hint) = state_text(settings::french(doc));
    if let Some(line) = doc.get_element_by_id("fs-control-status") {
        if line.text_content().as_deref() != Some(label) {
            line.set_text_content(Some(label));
        }
    }
    if let Some(line) = doc.get_element_by_id("fs-control-hint") {
        if line.text_content().as_deref() != Some(hint) {
            line.set_text_content(Some(hint));
        }
    }
    banner(doc);
}

pub fn start(doc: &Document) -> Result<(), JsValue> {
    let page = doc.clone();
    desktop::on_control(move |value| {
        // `<état>|<confirmation>` : l'ancien format sans `|` reste accepté.
        let (status, confirm) = value.split_once('|').unwrap_or((value, ""));
        STATUS.with(|s| *s.borrow_mut() = status.to_owned());
        CONFIRM.with(|c| c.set(confirm == "1"));
        show(&page);
        crate::addon::refresh_diag(&page);
    });
    let page = doc.clone();
    listen(doc, "click", move |e: Event| {
        // Un vrai clic seulement. Le composant demande ensuite l'accord dans une fenêtre de Windows.
        if !e.is_trusted() {
            return;
        }
        let Some(target) = e.target().and_then(|t| t.dyn_into::<Element>().ok()) else {
            return;
        };
        if target
            .closest(&format!("[data-fs-tab={TAB}]"))
            .ok()
            .flatten()
            .is_some()
        {
            crate::addon::deactivate(&page);
            if !ACTIVE.get() {
                ACTIVE.set(true);
                if let Err(err) = mount(&page) {
                    desktop::report(&format!("onglet contrôle : {err:?}"));
                }
            }
            return;
        }
        // Un autre onglet des réglages : on rend la main à l'application.
        if ACTIVE.get() && target.closest("nav button").ok().flatten().is_some() {
            ACTIVE.set(false);
            if let Err(err) = mount(&page) {
                desktop::report(&format!("onglet contrôle : {err:?}"));
            }
            return;
        }
        if target.id() == "fs-control-on" {
            desktop::control(if on() { "off" } else { "on" });
        } else if target.id() == "fs-control-confirm" {
            desktop::control(if confirm_on() { "noconfirm" } else { "confirm" });
        } else if target.id() == "fs-control-stop"
            || target
                .closest("[data-fs-ctrl=stop]")
                .ok()
                .flatten()
                .is_some()
        {
            desktop::control("off");
        }
    })?;
    desktop::control("status");
    Ok(())
}
