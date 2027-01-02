//! Onglet « FS Plus » des réglages, et proposition des mises à jour de l'addon.
//! Rien n'est téléchargé ni installé sans un clic sur « Installer ».

use crate::{chrome::listen, control, desktop, settings};
use std::cell::{Cell, RefCell};
use wasm_bindgen::{prelude::*, JsCast};
use web_sys::{Document, Element, Event, HtmlElement};

pub const ID: &str = "fs-plus";
const TAB: &str = "fsplus";
const PAGE: &str = "fs-plus-page";
const CARD: &str = "fs-card";
/// Icône étincelles (FS Plus) dans la barre latérale des réglages.
const ICON: &str = "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z";

#[derive(Clone, Default)]
struct State {
    auto: bool,
    version: String,
    status: String,
    new: String,
    hash: String,
    /// Les versions alpha sont aussi proposées.
    alpha: bool,
    /// Nouveautés de la version proposée, sans caractère `|`.
    notes: String,
}

impl State {
    fn read(text: &str) -> Self {
        let mut parts = text.split('|');
        let mut next = || parts.next().unwrap_or_default().to_owned();
        let auto = next() == "1";
        let version = next();
        let status = next();
        let new = next();
        let hash = next();
        let alpha = next() == "1";
        Self {
            auto,
            version,
            status,
            new,
            hash,
            alpha,
            notes: next(),
        }
    }

    /// Une version attend une réponse.
    fn offered(&self) -> bool {
        ["available", "skipped", "failed"].contains(&self.status.as_str())
    }
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
    /// Raccourci global actif pour montrer ou cacher l'application.
    static HOTKEY: Cell<bool> = const { Cell::new(false) };
    /// L'onglet FS Plus est choisi dans les réglages.
    static ACTIVE: Cell<bool> = const { Cell::new(false) };
}

fn html(french: bool) -> String {
    let t = |fr: &'static str, en: &'static str| if french { fr } else { en };
    let hotkey = if settings::mac() {
        t(
            "Raccourci global Ctrl+Option+F",
            "Global shortcut Ctrl+Option+F",
        )
    } else {
        t(
            "Raccourci global Ctrl+Alt+F",
            "Global shortcut Ctrl+Alt+F",
        )
    };
    format!(
        r#"<div id="fs-plus-root" class="fs-ctrl">
  <section class="fs-ctrl-section">
    <div class="fs-ctrl-row">
      <div class="fs-ctrl-copy">
        <h3 id="fs-auto-label">{auto_title}</h3>
        <p id="fs-auto-hint">{intro}</p>
      </div>
      <button type="button" role="switch" class="lg-switch fs-ctrl-switch" id="fs-auto" aria-labelledby="fs-auto-label" aria-describedby="fs-auto-hint" aria-checked="false"></button>
    </div>
    <div class="fs-line" style="margin-top:12px">
      <span id="fs-status" role="status"></span>
      <div class="fs-actions" style="margin-top:0">
        <button type="button" class="lg-button" data-fs="check">{check}</button>
        <button type="button" class="lg-button" data-fs="force">{force}</button>
      </div>
    </div>
    <div id="fs-offer"></div>
  </section>
  <section class="fs-ctrl-section">
    <div class="fs-ctrl-row">
      <div class="fs-ctrl-copy">
        <h3 id="fs-alpha-label">{alpha}</h3>
        <p id="fs-alpha-hint">{alpha_hint}</p>
      </div>
      <button type="button" role="switch" class="lg-switch fs-ctrl-switch" id="fs-alpha" aria-labelledby="fs-alpha-label" aria-describedby="fs-alpha-hint" aria-checked="false"></button>
    </div>
  </section>
  <section class="fs-ctrl-section">
    <div class="fs-ctrl-row">
      <div class="fs-ctrl-copy">
        <h3 id="fs-hotkey-label">{hotkey}</h3>
        <p id="fs-hotkey-hint">{hotkey_hint}</p>
      </div>
      <button type="button" role="switch" class="lg-switch fs-ctrl-switch" id="fs-hotkey" aria-labelledby="fs-hotkey-label" aria-describedby="fs-hotkey-hint" aria-checked="false"></button>
    </div>
  </section>
  <section class="fs-ctrl-section">
    <h3>{diag_title}</h3>
    <p id="fs-diag"></p>
    <div class="fs-line" style="margin-top:12px">
      <span class="text-muted-foreground text-xs">{reload_hint}</span>
      <button type="button" class="lg-button" data-fs="reload">{reload}</button>
    </div>
  </section>
</div>"#,
        auto_title = t("Mises à jour au démarrage", "Check updates at startup"),
        intro = t(
            "Chercher les mises à jour de l'addon au démarrage. Rien n'est installé sans ton accord.",
            "Look for addon updates at startup. Nothing is installed without your consent."
        ),
        check = t("Vérifier maintenant", "Check now"),
        force = t("Forcer la mise à jour", "Force update"),
        alpha = t("Recevoir aussi les versions alpha", "Also receive alpha versions"),
        alpha_hint = t(
            "Sinon, seules les versions finales sont proposées.",
            "Otherwise, only final versions are offered."
        ),
        hotkey = hotkey,
        hotkey_hint = t(
            "Affiche ou masque rapidement la fenêtre FranceStudent IA.",
            "Quickly show or hide the FranceStudent IA window."
        ),
        diag_title = t("Diagnostic et interface", "Diagnostics & interface"),
        reload = t("Recharger l'interface", "Reload interface"),
        reload_hint = t(
            "Si l'interface se comporte mal après une mise à jour de FranceStudent IA, recharge-la.",
            "If the interface misbehaves after a FranceStudent IA update, reload it."
        ),
    )
}

/// Bloc repliable des nouveautés de la version proposée.
fn notes_html(state: &State, french: bool) -> String {
    if state.notes.is_empty() {
        return String::new();
    }
    let title = if french {
        "Nouveautés de cette version"
    } else {
        "What's new in this version"
    };
    format!(
        "<details class=\"fs-hash\"><summary>{title}</summary>\
         <div data-fs-notes style=\"white-space:pre-wrap\"></div></details>"
    )
}

/// Remplit le bloc des nouveautés par son texte, jamais par du HTML.
fn fill_notes(root: &Element, state: &State) {
    if let Ok(Some(node)) = root.query_selector("[data-fs-notes]") {
        node.set_text_content(Some(&state.notes));
    }
}

/// Ce qu'il faut pour décider : le lien, l'empreinte et les choix.
fn choices(state: &State, french: bool, later: bool) -> String {
    let t = |fr: &'static str, en: &'static str| if french { fr } else { en };
    let hash: String = state.hash.chars().filter(char::is_ascii_hexdigit).collect();
    let button = |action: &str, class: &str, text: &str| {
        format!("<button type=\"button\" class=\"{class}\" data-fs=\"{action}\">{text}</button>")
    };
    let mut html = button(
        "page",
        "fs-link",
        t(
            "Voir les changements et le code",
            "See the changes and the code",
        ),
    );
    html += &format!(
        "<details class=\"fs-hash\"><summary>{}</summary><code>{hash}</code></details>",
        t("Empreinte SHA-256 du fichier", "File SHA-256 hash")
    );
    html += &notes_html(state, french);
    html += "<div class=\"fs-actions\">";
    html += &button("install", "lg-button fs-main", t("Installer", "Install"));
    if later {
        html += &button("later", "lg-button", t("Plus tard", "Later"));
    }
    if state.status != "skipped" {
        html += &button(
            "skip",
            "lg-button",
            t("Ignorer cette version", "Skip this version"),
        );
    }
    html + "</div>"
}

fn sentence(state: &State, french: bool) -> String {
    let new = &state.new;
    let detail = match (state.status.as_str(), french) {
        ("checking", true) => "recherche en cours…".into(),
        ("checking", false) => "checking…".into(),
        ("current", true) => "à jour".into(),
        ("current", false) => "up to date".into(),
        ("error", true) => "vérification impossible pour le moment".into(),
        ("error", false) => "could not check right now".into(),
        ("unset", true) => "mises à jour pas encore disponibles".into(),
        ("unset", false) => "updates not available yet".into(),
        ("available", true) => format!("la version {new} est disponible"),
        ("available", false) => format!("version {new} is available"),
        ("skipped", true) => format!("la version {new} est ignorée"),
        ("skipped", false) => format!("version {new} is skipped"),
        ("installing", true) => format!("installation de la version {new}…"),
        ("installing", false) => format!("installing version {new}…"),
        ("failed", true) => format!("la version {new} n'a pas pu être installée, rien n'a changé"),
        ("failed", false) => format!("version {new} could not be installed, nothing changed"),
        ("ready", true) => format!("la version {new} sera active au prochain démarrage de l'app"),
        ("ready", false) => format!("version {new} will be active the next time the app starts"),
        _ => return format!("Version {}", state.version),
    };
    format!("Version {} : {detail}", state.version)
}

/// Ligne de diagnostic : version de l'addon, verre, contrôle du PC, dernière erreur.
fn diag(doc: &Document) -> String {
    let state = STATE.with(|s| s.borrow().clone());
    let french = settings::french(doc);
    let glass = doc
        .document_element()
        .is_some_and(|h| h.has_attribute("data-lg-on"));
    let control = control::summary(french);
    let last = desktop::last_report();
    let last = if last.is_empty() {
        if french { "aucune".to_owned() } else { "none".to_owned() }
    } else {
        last
    };
    if french {
        format!(
            "FS Plus {} · Liquid Glass : {} · Contrôle du PC : {} · Dernière erreur : {}",
            state.version,
            if glass { "actif" } else { "désactivé" },
            control,
            last
        )
    } else {
        format!(
            "FS Plus {} · Liquid Glass: {} · PC control: {} · Last error: {}",
            state.version,
            if glass { "on" } else { "off" },
            control,
            last
        )
    }
}

pub fn refresh_diag(doc: &Document) {
    if let Some(line) = doc.get_element_by_id("fs-diag") {
        line.set_text_content(Some(&diag(doc)));
    }
}

fn refresh_hotkey(doc: &Document) {
    if let Some(switch) = doc.get_element_by_id("fs-hotkey") {
        let on = HOTKEY.with(|h| h.get());
        let _ = switch.set_attribute("aria-checked", if on { "true" } else { "false" });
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

fn dimmed(class: &str) -> String {
    let mut out: Vec<&str> = class
        .split_whitespace()
        .filter(|c| !ACTIVE_TOKENS.contains(&c))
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

fn ensure_tabs(doc: &Document, label: &str) -> Result<(), JsValue> {
    let navs = doc.query_selector_all("[role=dialog] nav")?;
    for i in 0..navs.length() {
        let Some(nav) = navs.item(i).and_then(|n| n.dyn_into::<Element>().ok()) else {
            continue;
        };
        let anchor = nav.query_selector("[data-fs-tab=control]")?.or_else(|| {
            let buttons = nav.query_selector_all("button").ok()?;
            for j in 0..buttons.length() {
                if let Some(button) = buttons.item(j).and_then(|b| b.dyn_into::<Element>().ok()) {
                    let text = button.text_content().unwrap_or_default();
                    if matches!(text.trim(), "Apparence" | "Appearance") {
                        return Some(button);
                    }
                }
            }
            None
        });
        let Some(anchor) = anchor else {
            continue;
        };
        let button = match nav.query_selector(&format!("[data-fs-tab={TAB}]"))? {
            Some(button) => button,
            None => {
                let mobile = anchor.class_name().contains("rounded-xl");
                let button = make_tab(doc, mobile, label)?;
                if let Some(parent) = anchor.parent_node() {
                    parent.insert_before(&button, anchor.next_sibling().as_ref())?;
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
        let buttons = nav.query_selector_all("button")?;
        for j in 0..buttons.length() {
            let Some(other) = buttons.item(j).and_then(|b| b.dyn_into::<Element>().ok()) else {
                continue;
            };
            if other.get_attribute("data-fs-tab").is_some() {
                continue;
            }
            if ACTIVE.get() || control::is_active() {
                let current = other.class_name();
                if is_active_class(&current) {
                    let _ = other.set_attribute("data-fs-tab-class", &current);
                    other.set_class_name(&dimmed(&current));
                }
            } else if let Some(original) = other.get_attribute("data-fs-tab-class") {
                if other.class_name() == dimmed(&original) {
                    other.set_class_name(&original);
                }
                let _ = other.remove_attribute("data-fs-tab-class");
            }
        }
    }
    Ok(())
}

fn title(scroll: &Element, ours: bool, label: &str) -> Result<(), JsValue> {
    let Some(header) = scroll.first_element_child() else {
        return Ok(());
    };
    let Some(real) = header.query_selector(".tracking-tight:not([data-fs-tab-title])")? else {
        return Ok(());
    };
    let own = header.query_selector(&format!("[data-fs-tab-title={TAB}]"))?;
    if !ours {
        if let Some(own) = own {
            own.remove();
            if !control::is_active() {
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

/// Ajoute l'onglet « FS Plus » dans les réglages et affiche sa page quand il est sélectionné.
pub fn mount(doc: &Document) -> Result<(), JsValue> {
    let Some(scroll) = doc.query_selector("[role=dialog] [data-settings-scroll]")? else {
        ACTIVE.set(false);
        return Ok(());
    };
    let french = settings::french(doc);
    let label = "FS Plus";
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
            page.set_inner_html(&format!("<section id=\"{ID}\">{}</section>", html(french)));
            scroll.append_child(&page)?;
            close_card(doc);
        }
        let children = scroll.children();
        for i in 1..children.length() {
            if let Some(child) = children.item(i) {
                if child.id() != PAGE && !child.has_attribute("data-fs-hidden") {
                    let _ = child.set_attribute("data-fs-hidden", "");
                }
            }
        }
        title(&scroll, true, label)?;
        show(doc)?;
    } else {
        if let Some(page) = scroll.query_selector(&format!("#{PAGE}"))? {
            page.remove();
        }
        if !control::is_active() {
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

fn show(doc: &Document) -> Result<(), JsValue> {
    let state = STATE.with(|s| s.borrow().clone());
    let french = settings::french(doc);
    if let Some(switch) = doc.get_element_by_id("fs-auto") {
        switch.set_attribute("aria-checked", if state.auto { "true" } else { "false" })?;
    }
    if let Some(switch) = doc.get_element_by_id("fs-alpha") {
        switch.set_attribute("aria-checked", if state.alpha { "true" } else { "false" })?;
    }
    refresh_hotkey(doc);
    if let Some(line) = doc.get_element_by_id("fs-status") {
        line.set_text_content(Some(&sentence(&state, french)));
    }
    if let Some(offer) = doc.get_element_by_id("fs-offer") {
        let html = if state.offered() {
            choices(&state, french, false)
        } else {
            String::new()
        };
        offer.set_inner_html(&html);
        fill_notes(&offer, &state);
    }
    let busy = ["checking", "installing", "ready"].contains(&state.status.as_str());
    for sel in ["[data-fs=check]", "[data-fs=force]"] {
        if let Some(btn) = doc.query_selector(sel)? {
            btn.toggle_attribute_with_force("disabled", busy)?;
        }
    }
    refresh_diag(doc);
    Ok(())
}

fn close_card(doc: &Document) {
    if let Some(card) = doc.get_element_by_id(CARD) {
        card.remove();
    }
}

/// Carte en bas de la fenêtre. Elle attend une réponse, sans bloquer l'application.
fn card(doc: &Document, state: &State) -> Result<(), JsValue> {
    let open = doc.get_element_by_id(CARD);
    let wanted = match state.status.as_str() {
        "available" => true,
        // La suite n'est affichée que si la réponse a été donnée dans la carte.
        "installing" | "ready" | "failed" => open.is_some(),
        _ => false,
    };
    close_card(doc);
    // Les mêmes choix sont déjà à l'écran quand l'onglet FS Plus est ouvert.
    if !wanted || doc.get_element_by_id(ID).is_some() {
        return Ok(());
    }
    let french = settings::french(doc);
    let card = doc.create_element("div")?;
    card.set_id(CARD);
    card.set_attribute("role", "status")?;
    card.set_inner_html("<b>FS Plus</b><p></p>");
    if let Some(text) = card.query_selector("p")? {
        text.set_text_content(Some(&sentence(state, french)));
    }
    let rest = if state.offered() {
        choices(state, french, true)
    } else if state.status == "ready" {
        "<div class=\"fs-actions\"><button type=\"button\" class=\"lg-button\" data-fs=\"later\">OK</button></div>".into()
    } else {
        String::new()
    };
    card.insert_adjacent_html("beforeend", &rest)?;
    fill_notes(&card, state);
    doc.body().ok_or("body")?.append_child(&card)?;
    Ok(())
}

pub fn start(doc: &Document) -> Result<(), JsValue> {
    let page = doc.clone();
    desktop::on_update(move |text| {
        let state = State::read(text);
        let before = STATE.with(|s| s.replace(state.clone()));
        let mut done = show(&page);
        if before.status != state.status {
            done = done.and_then(|_| card(&page, &state));
        }
        if let Err(e) = done {
            desktop::report(&format!("mise à jour non affichée : {e:?}"));
        }
    });
    let page = doc.clone();
    desktop::on_hotkey(move |value| {
        HOTKEY.with(|h| h.set(value == "1"));
        refresh_hotkey(&page);
    });
    let page = doc.clone();
    listen(doc, "click", move |e: Event| {
        // Un vrai clic seulement : aucun script de la page ne peut accepter à la place de la personne.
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
            control::deactivate(&page);
            if !ACTIVE.get() {
                ACTIVE.set(true);
                if let Err(err) = mount(&page) {
                    desktop::report(&format!("onglet FS Plus : {err:?}"));
                }
            }
            return;
        }
        if ACTIVE.get() && target.closest("nav button").ok().flatten().is_some() {
            ACTIVE.set(false);
            if let Err(err) = mount(&page) {
                desktop::report(&format!("onglet FS Plus : {err:?}"));
            }
            return;
        }
        if target.id() == "fs-auto" {
            let on = target.get_attribute("aria-checked").as_deref() == Some("true");
            return desktop::update(if on { "manual" } else { "auto" });
        }
        if target.id() == "fs-alpha" {
            let on = target.get_attribute("aria-checked").as_deref() == Some("true");
            return desktop::update(if on { "stable" } else { "alpha" });
        }
        if target.id() == "fs-hotkey" {
            let on = target.get_attribute("aria-checked").as_deref() == Some("true");
            return desktop::hotkey(if on { "off" } else { "on" });
        }
        match target.get_attribute("data-fs").as_deref() {
            Some("later") => close_card(&page),
            Some("reload") => {
                let _ = js_sys::eval("window.location.reload()");
            }
            Some(action @ ("check" | "force" | "page" | "install" | "skip")) => {
                desktop::update(action)
            }
            _ => {}
        }
    })?;
    desktop::update("status");
    desktop::hotkey("status");
    Ok(())
}
