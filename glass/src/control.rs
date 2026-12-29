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

const ICON_POINTER: &str = r#"<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.04 4.69a.5.5 0 0 1 .65-.65l16 6.5a.5.5 0 0 1-.06.95l-6.13 1.58a2 2 0 0 0-1.44 1.43l-1.58 6.13a.5.5 0 0 1-.95.06z"/></svg>"#;
const ICON_SHIELD: &str = r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 6v5c0 4.4 2.9 8.2 7 10 4.1-1.8 7-5.6 7-10V6z"/><path d="m9 12 2 2 4-4"/></svg>"#;
const ICON_SLIDERS: &str = r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M18.5 7H20M4 17h2M11.5 17H20"/><circle cx="15.8" cy="7" r="2.4"/><circle cx="8.8" cy="17" r="2.4"/></svg>"#;
const ICON_EYE: &str = r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.7 12 5.7 21.5 12 21.5 12 18 18.3 12 18.3 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.9"/></svg>"#;
const ICON_STOP: &str = r#"<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2.6"/></svg>"#;
const ICON_CHECK: &str = r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 12.5 4 4 8-8.5"/></svg>"#;

fn html(french: bool) -> String {
    let t = |fr: &'static str, en: &'static str| if french { fr } else { en };
    let mac = settings::mac();
    let title = t("Contrôle du PC", "PC control");
    let confirm = t("Demander avant chaque action", "Ask before every action");
    let confirm_hint = if mac {
        t(
            "L'IA demande ton accord dans une fenêtre avant chaque clic, chaque frappe ou chaque commande.",
            "The AI asks for your consent in a dialog before every click, keystroke or command.",
        )
    } else {
        t(
            "L'IA demande ton accord dans une fenêtre Windows avant chaque clic, chaque frappe ou chaque commande.",
            "The AI asks for your consent in a Windows dialog before every click, keystroke or command.",
        )
    };
    let setup = t(
        "À activer dans Paramètres › Ordinateur",
        "Turn on in Settings › Computer",
    );
    let setup_sub = t(
        "Sinon, l'IA ne peut pas agir sur ton PC.",
        "Otherwise, the AI cannot act on your PC.",
    );
    let permissions = if mac {
        format!(
            "<section class=\"fs-ctrl-card fs-ctrl-setup\">\
             <div class=\"fs-ctrl-setup-head\">\
             <span class=\"fs-ctrl-icon fs-ctrl-icon-soft\" aria-hidden=\"true\">{icon}</span>\
             <div><b>{title}</b><p>{sub}</p></div></div>\
             <ul class=\"fs-ctrl-checks\">{a}{b}</ul></section>",
            icon = ICON_SHIELD,
            title = t("Autorisations macOS", "macOS permissions"),
            sub = t(
                "Dans Réglages Système › Confidentialité et sécurité :",
                "In System Settings › Privacy & Security:",
            ),
            a = format!(
                "<li>{}<span>{}</span></li>",
                ICON_CHECK,
                t(
                    "Accessibilité : souris, clavier et Échap ×2",
                    "Accessibility: mouse, keyboard and Esc ×2"
                )
            ),
            b = format!(
                "<li>{}<span>{}</span></li>",
                ICON_CHECK,
                t(
                    "Enregistrement de l'écran : captures",
                    "Screen Recording: screenshots"
                )
            ),
        )
    } else {
        String::new()
    };
    let item = |num: u8, head: &str, body: &str| {
        format!("<li><span class=\"fs-ctrl-num\">{num}</span><div><b>{head}</b><p>{body}</p></div></li>")
    };
    let check = |text: &str| format!("<li>{ICON_CHECK}<span>{text}</span></li>");
    format!(
        r#"<div id="fs-control-root" class="fs-ctrl" data-state="off">
  <section class="fs-ctrl-card fs-ctrl-hero">
    <div class="fs-ctrl-row">
      <span class="fs-ctrl-icon" aria-hidden="true">{pointer}</span>
      <div class="fs-ctrl-copy">
        <div class="fs-ctrl-heading"><span class="fs-ctrl-dot" aria-hidden="true"></span><span class="fs-ctrl-state" id="fs-control-status" role="status">{off}</span></div>
        <p class="fs-ctrl-hint" id="fs-control-hint">{off_hint}</p>
      </div>
      <button type="button" role="switch" class="lg-switch fs-ctrl-switch" id="fs-control-on" aria-label="{title}"></button>
    </div>
    <div class="fs-ctrl-stop-row">
      <button type="button" class="fs-ctrl-stop" data-fs-ctrl="stop">{stop_icon}<span>{stop}</span></button>
      <span class="fs-ctrl-kbd">{esc}</span>
    </div>
  </section>
  <section class="fs-ctrl-card">
    <div class="fs-ctrl-row">
      <span class="fs-ctrl-icon fs-ctrl-icon-soft" aria-hidden="true">{shield}</span>
      <div class="fs-ctrl-copy"><span class="fs-ctrl-label">{confirm}</span><p class="fs-ctrl-hint">{confirm_hint}</p></div>
      <button type="button" role="switch" class="lg-switch fs-ctrl-switch" id="fs-control-confirm" aria-label="{confirm}"></button>
    </div>
  </section>
  <section class="fs-ctrl-card">
    <h3 class="fs-ctrl-h">{how}</h3>
    <ol class="fs-ctrl-steps-list">{step1}{step2}{step3}</ol>
  </section>
  <section class="fs-ctrl-card fs-ctrl-setup">
    <div class="fs-ctrl-setup-head">
      <span class="fs-ctrl-icon fs-ctrl-icon-soft" aria-hidden="true">{sliders}</span>
      <div><b>{setup}</b><p>{setup_sub}</p></div>
    </div>
    <ul class="fs-ctrl-checks">{setup_a}{setup_b}{setup_c}</ul>
  </section>
  {permissions}
  <section class="fs-ctrl-card">
    <h3 class="fs-ctrl-h"><span class="fs-ctrl-h-icon" aria-hidden="true">{eye}</span>{know}</h3>
    <ul class="fs-ctrl-bullets"><li>{k1}</li><li>{k2}</li><li>{k3}</li><li>{k4}</li></ul>
  </section>
</div>"#,
        pointer = ICON_POINTER,
        shield = ICON_SHIELD,
        sliders = ICON_SLIDERS,
        eye = ICON_EYE,
        stop_icon = ICON_STOP,
        title = title,
        off = t("Désactivé", "Off"),
        off_hint = t(
            "Active le contrôle pour laisser l'IA voir l'écran et agir sur ton PC.",
            "Turn on control to let the AI see the screen and act on your PC.",
        ),
        stop = t("Arrêter le contrôle", "Stop control"),
        esc = t(
            "<kbd>Échap</kbd> ×2 pour arrêter",
            "<kbd>Esc</kbd> ×2 to stop",
        ),
        confirm = confirm,
        confirm_hint = confirm_hint,
        how = t("Comment ça marche", "How it works"),
        step1 = item(
            1,
            t("Active le contrôle", "Turn on control"),
            t(
                "Allume l'interrupteur et accepte la demande.",
                "Flip the switch and accept the prompt.",
            ),
        ),
        step2 = item(
            2,
            t("Demande à l'IA", "Ask the AI"),
            t(
                "Dans une nouvelle conversation Claude ou GPT : « Ouvre Paint et dessine une maison ».",
                "In a new Claude or GPT chat: “Open Paint and draw a house”.",
            ),
        ),
        step3 = item(
            3,
            t("Garde la main", "Stay in control"),
            t(
                "Ta souris reste libre. Échap deux fois de suite arrête tout.",
                "Your mouse stays free. Press Esc twice to stop everything.",
            ),
        ),
        setup = setup,
        setup_sub = setup_sub,
        setup_a = check(t("Les outils sont activés", "Tools are turned on")),
        setup_b = check(t(
            "Un dossier de travail est choisi",
            "A working folder is chosen",
        )),
        setup_c = check(t(
            "Les commandes ne sont pas désactivées",
            "Commands are not turned off",
        )),
        permissions = permissions,
        know = t("À savoir", "Good to know"),
        k1 = t(
            "Reste devant ton PC : l'IA voit tout l'écran. Ferme ce qui est privé.",
            "Stay at your PC: the AI sees the whole screen. Close anything private.",
        ),
        k2 = t(
            "Chaque commande compte comme un message dans ta limite du jour. Une courte consigne est ajoutée à ton premier message.",
            "Each command counts as a message in your daily limit. A short note is added to your first message.",
        ),
        k3 = t(
            "Les captures sont envoyées à France Student et au fournisseur du modèle, puis effacées après un jour.",
            "Screenshots are sent to France Student and the model provider, then erased after one day.",
        ),
        k4 = t(
            "Terminaux, fenêtre Exécuter, registre et champs de mot de passe : refusés.",
            "Terminals, Run dialog, Registry and password fields: refused.",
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
            if ACTIVE.get() {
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
            if let Ok(html) = real.dyn_into::<HtmlElement>() {
                let _ = html.style().remove_property("display");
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

/// Ajoute l'onglet dans la navigation des réglages et, s'il est choisi, sa page à la place
/// du contenu de la section affichée. Appelé à chaque balayage de la page.
pub fn mount(doc: &Document) -> Result<(), JsValue> {
    let Some(scroll) = doc.query_selector("[role=dialog] [data-settings-scroll]")? else {
        ACTIVE.set(false);
        return Ok(());
    };
    let french = settings::french(doc);
    let label = if french { "Contrôle du PC" } else { "PC control" };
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
                "<section id=\"{ID}\" class=\"border-border border-b pb-4 sm:pb-5\">{}</section>",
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
        let marked = scroll.query_selector_all("[data-fs-hidden]")?;
        for i in 0..marked.length() {
            if let Some(el) = marked.item(i).and_then(|e| e.dyn_into::<Element>().ok()) {
                let _ = el.remove_attribute("data-fs-hidden");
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
