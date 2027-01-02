//! Boutons, champs et liens de la fenêtre active, tels que Windows les décrit aux lecteurs d'écran.
//! Leur position exacte évite à l'IA de viser à l'œil.

use super::desk::{self, View};
use super::Outcome;
use std::time::Duration;
use windows::core::{Interface, Result};
use windows::Win32::Foundation::{HWND, POINT};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::*;
use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

const MAX: usize = 150;
/// Plafond d'éléments collectés pour éviter de figer les grosses fenêtres.
const MAX_COLLECT: usize = 250;
/// Longueur maximale du texte renvoyé par `read`.
const TEXT_MAX: usize = 8_000;
const KINDS: [(UIA_CONTROLTYPE_ID, &str); 15] = [
    (UIA_ButtonControlTypeId, "button"),
    (UIA_SplitButtonControlTypeId, "button"),
    (UIA_EditControlTypeId, "field"),
    (UIA_DocumentControlTypeId, "document"),
    (UIA_HyperlinkControlTypeId, "link"),
    (UIA_CheckBoxControlTypeId, "checkbox"),
    (UIA_RadioButtonControlTypeId, "radio"),
    (UIA_ComboBoxControlTypeId, "list"),
    (UIA_MenuItemControlTypeId, "menu"),
    (UIA_TabItemControlTypeId, "tab"),
    (UIA_ListItemControlTypeId, "item"),
    (UIA_TreeItemControlTypeId, "item"),
    (UIA_DataItemControlTypeId, "item"),
    (UIA_SliderControlTypeId, "slider"),
    (UIA_TextControlTypeId, "text"),
];

/// Un bouton, champ ou lien lisible de la fenêtre active.
#[derive(Clone)]
pub struct Found {
    pub kind: &'static str,
    pub name: String,
    pub point: POINT,
    pub enabled: bool,
    pub password: bool,
}

/// Minuscules sans accents, pour comparer des libellés.
pub fn fold(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars().flat_map(char::to_lowercase) {
        let plain = match c {
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => "a",
            'æ' => "ae",
            'ç' => "c",
            'è' | 'é' | 'ê' | 'ë' => "e",
            'ì' | 'í' | 'î' | 'ï' => "i",
            'ñ' => "n",
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' => "o",
            'œ' => "oe",
            'ù' | 'ú' | 'û' | 'ü' => "u",
            'ý' | 'ÿ' => "y",
            _ => {
                out.push(c);
                continue;
            }
        };
        out.push_str(plain);
    }
    out
}

/// Boutons, champs et liens de la fenêtre active, dont le nom contient `needle` (sans tenir
/// compte de la casse ni des accents). Sans `needle`, toute la liste.
pub fn list_matching(view: &View, needle: &str) -> std::result::Result<String, String> {
    let window = unsafe { GetForegroundWindow() };
    let found =
        unsafe { collect(window) }.map_err(|e| format!("This window cannot be read ({e})."))?;
    let query = fold(needle.trim());
    let title = desk::title(window);
    let mut lines = vec![if query.is_empty() {
        format!("Window: {title}")
    } else {
        format!("Window: {title} — elements matching \"{}\":", needle.trim())
    }];
    let mut matched = 0usize;
    let mut more = false;
    for item in &found {
        // Les textes servent à `read` et `waitfor` ; la liste reste courte et cliquable.
        if item.kind == "text" {
            continue;
        }
        if !query.is_empty() && !fold(&item.name).contains(&query) {
            continue;
        }
        let Some((x, y)) = view.inside(item.point) else {
            continue;
        };
        if lines.len() > MAX {
            more = true;
            break;
        }
        matched += 1;
        lines.push(format!("{}{}", short(item, Some((x, y))), disabled(item)));
    }
    if matched == 0 {
        return Ok(if query.is_empty() {
            "Nothing readable in this window: use the screenshot.".into()
        } else {
            format!(
                "No element in \"{title}\" matches \"{}\". Use fsplus elements for the full list.",
                needle.trim()
            )
        });
    }
    if more {
        lines.push("… more elements not listed".into());
    }
    Ok(lines.join("\n"))
}

fn disabled(item: &Found) -> &'static str {
    if item.enabled {
        ""
    } else {
        " (disabled)"
    }
}

fn short(item: &Found, at: Option<(i32, i32)>) -> String {
    let what = if item.password {
        format!("{} \"{}\" (password field)", item.kind, item.name)
    } else {
        format!("{} \"{}\"", item.kind, item.name)
    };
    match at {
        Some((x, y)) => format!("{what} ({x}, {y})"),
        None => format!("{what} ({}, {})", item.point.x, item.point.y),
    }
}

/// Cherche un élément de la fenêtre active par son libellé, sans tenir compte de la casse
/// ni des accents. Une erreur claire dit si rien ne correspond ou si plusieurs éléments
/// correspondent.
pub fn find(label: &str, kind: Option<&str>) -> Outcome<Found> {
    let query = fold(label.trim());
    if query.is_empty() {
        return Err("Give the name of an element. See: fsplus elements".into());
    }
    let window = unsafe { GetForegroundWindow() };
    let all =
        unsafe { collect(window) }.map_err(|e| format!("This window cannot be read ({e})."))?;
    let wanted = kind.map(str::to_lowercase);
    let pool: Vec<&Found> = all
        .iter()
                .filter(|e| wanted.as_deref().is_none_or(|k| e.kind == k))
        .filter(|e| e.kind != "text")
        .filter(|e| !fold(&e.name).trim().is_empty())
        .collect();
    let tiers: [fn(&str, &str) -> bool; 3] = [
        |name, query| name == query,
        |name, query| name.starts_with(query),
        |name, query| name.contains(query),
    ];
    for test in tiers {
        let hits: Vec<&Found> = pool
            .iter()
            .copied()
            .filter(|e| test(fold(&e.name).trim(), &query))
            .collect();
        match hits.len() {
            0 => continue,
            1 => {
                let found = hits[0];
                if found.password {
                    return Err(
                        "This is a password field: ask the user to type it themselves.".into(),
                    );
                }
                if !found.enabled {
                    return Err(format!(
                        "The {} \"{}\" is disabled.",
                        found.kind, found.name
                    ));
                }
                return Ok(found.clone());
            }
            _ => return Err(several(label, &hits)),
        }
    }
    Err(none(label, wanted.as_deref(), &pool, &desk::title(window)))
}

fn several(label: &str, hits: &[&Found]) -> String {
    let mut list: Vec<String> = hits
        .iter()
        .take(8)
        .map(|e| format!("{}{}", short(e, None), disabled(e)))
        .collect();
    if hits.len() > 8 {
        list.push(format!("… and {} more", hits.len() - 8));
    }
    format!(
        "Several elements match \"{label}\": {}. Use a longer name, or click by position with fsplus elements and click x y.",
        list.join(", ")
    )
}

fn none(label: &str, kind: Option<&str>, pool: &[&Found], title: &str) -> String {
    let what = match kind {
        Some(k) => format!("No {k}"),
        None => "No element".to_string(),
    };
    if pool.is_empty() {
        return format!(
            "{what} is readable in the active window \"{title}\": use the screenshot."
        );
    }
    let mut names: Vec<String> = pool
        .iter()
        .take(8)
        .map(|e| format!("{}{}", short(e, None), disabled(e)))
        .collect();
    if pool.len() > 8 {
        names.push(format!("… and {} more", pool.len() - 8));
    }
    format!(
        "{what} matches \"{label}\" in the active window. Readable: {}. See: fsplus elements.",
        names.join(", ")
    )
}

/// Un libellé lisible de la fenêtre active contient-il ce texte ? Pour `waitfor`.
pub fn appears(label: &str) -> Option<String> {
    let needle = fold(label.trim());
    if needle.is_empty() {
        return None;
    }
    let window = unsafe { GetForegroundWindow() };
    let all = unsafe { collect(window) }.ok()?;
    all.into_iter()
        .find(|e| fold(&e.name).contains(&needle))
        .map(|e| format!("{} \"{}\"", e.kind, e.name))
}

/// Texte visible de la fenêtre active, pour `fsplus read`.
pub fn text() -> Outcome<String> {
    let window = unsafe { GetForegroundWindow() };
    let title = desk::title(window);
    let parts =
        unsafe { texts(window) }.map_err(|e| format!("This window cannot be read ({e})."))?;
    let joined = parts.join("\n").trim().to_string();
    if joined.is_empty() {
        return Ok(format!(
            "Window: {title}\nNothing readable in this window: use the screenshot."
        ));
    }
    let chars: Vec<char> = joined.chars().collect();
    let body = if chars.len() > TEXT_MAX {
        format!(
            "{}\n[text cut at {TEXT_MAX} characters]",
            chars[..TEXT_MAX].iter().collect::<String>()
        )
    } else {
        joined
    };
    Ok(format!("Window: {title}\n{body}"))
}

unsafe fn collect(window: HWND) -> Result<Vec<Found>> {
    let service: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_ALL)?;
    if let Ok(service) = service.cast::<IUIAutomation2>() {
        // Une application bloquée ne doit pas bloquer l'IA.
        let _ = service.SetTransactionTimeout(2_500);
    }
    let cache = service.CreateCacheRequest()?;
    for property in [
        UIA_NamePropertyId,
        UIA_ControlTypePropertyId,
        UIA_BoundingRectanglePropertyId,
        UIA_IsEnabledPropertyId,
        UIA_IsPasswordPropertyId,
    ] {
        cache.AddProperty(property)?;
    }
    let shown =
        service.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false))?;
    let all = service.ElementFromHandle(window)?.FindAllBuildCache(
        TreeScope_Descendants,
        &shown,
        &cache,
    )?;
    let mut found = Vec::new();
    for i in 0..all.Length()? {
        if found.len() >= MAX_COLLECT {
            break;
        }
        // Un élément peut disparaître pendant la lecture.
        if let Ok(Some(item)) = describe(&all.GetElement(i)?) {
            found.push(item);
        }
    }
    Ok(found)
}

unsafe fn describe(element: &IUIAutomationElement) -> Result<Option<Found>> {
    let kind = element.CachedControlType()?;
    let Some((_, kind)) = KINDS.iter().find(|(k, _)| *k == kind) else {
        return Ok(None);
    };
    let name = element.CachedName().map(|n| n.to_string());
    let name: String = name.unwrap_or_default().chars().take(80).collect();
    let r = element.CachedBoundingRectangle()?;
    if r.right <= r.left || r.bottom <= r.top || (name.trim().is_empty() && *kind != "field") {
        return Ok(None);
    }
    Ok(Some(Found {
        kind,
        name: name.trim().to_string(),
        point: POINT {
            x: (r.left + r.right) / 2,
            y: (r.top + r.bottom) / 2,
        },
        enabled: element.CachedIsEnabled()?.as_bool(),
        password: element.CachedIsPassword().map(|b| b.as_bool()).unwrap_or(false),
    }))
}

/// Applications modernes (UWP, WinUI, îlots XAML) : elles ignorent les messages souris postés.
/// Le pointeur de l'IA y agit par l'interface d'accessibilité, sans toucher à la souris réelle.
pub fn modern(window: HWND) -> bool {
    const CLASSES: [&str; 6] = [
        "Windows.UI.Core.CoreWindow",
        "ApplicationFrameInputSinkWindow",
        "WinUIDesktopWin32WindowClass",
        "ApplicationFrameWindow",
        "Windows.UI.Composition.DesktopWindowContentBridge",
        "Microsoft.UI.Content.DesktopChildSiteBridge",
    ];
    CLASSES.contains(&desk::class(window).as_str())
}

unsafe fn service() -> Result<IUIAutomation> {
    let service: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_ALL)?;
    if let Ok(service) = service.cast::<IUIAutomation2>() {
        let _ = service.SetTransactionTimeout(2_500);
    }
    Ok(service)
}

/// Élément sous un point de l'écran, puis ses parents, du plus proche au plus loin.
unsafe fn chain(service: &IUIAutomation, point: POINT, depth: usize) -> Vec<IUIAutomationElement> {
    let mut list = Vec::new();
    let Ok(mut element) = service.ElementFromPoint(point) else {
        return list;
    };
    let walker = service.RawViewWalker().ok();
    for _ in 0..depth {
        let parent = walker
            .as_ref()
            .and_then(|w| w.GetParentElement(&element).ok());
        list.push(element);
        match parent {
            Some(parent) => element = parent,
            None => break,
        }
    }
    list
}

/// L'équivalent d'un clic de souris sur un élément accessible (bouton, case, onglet, curseur...).
unsafe fn press_element(element: &IUIAutomationElement, point: POINT) -> Option<bool> {
    if let Ok(pattern) =
        element.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId)
    {
        if pattern.Invoke().is_ok() {
            return Some(true);
        }
    }
    if let Ok(pattern) = element.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId)
    {
        if pattern.Toggle().is_ok() {
            return Some(true);
        }
    }
    if let Ok(pattern) =
        element.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId)
    {
        let selected = pattern
            .CurrentIsSelected()
            .map(|b| b.as_bool())
            .unwrap_or(false);
        if selected || pattern.Select().is_ok() {
            return Some(true);
        }
    }
    if let Ok(pattern) = element
        .GetCurrentPatternAs::<IUIAutomationExpandCollapsePattern>(UIA_ExpandCollapsePatternId)
    {
        if let Ok(state) = pattern.CurrentExpandCollapseState() {
            let done = if state == ExpandCollapseState_Expanded {
                pattern.Collapse()
            } else {
                pattern.Expand()
            };
            if done.is_ok() {
                return Some(true);
            }
        }
    }
    if let Ok(pattern) =
        element.GetCurrentPatternAs::<IUIAutomationRangeValuePattern>(UIA_RangeValuePatternId)
    {
        let read_only = pattern
            .CurrentIsReadOnly()
            .map(|b| b.as_bool())
            .unwrap_or(true);
        if !read_only {
            if let (Ok(min), Ok(max), Ok(rect)) = (
                pattern.CurrentMinimum(),
                pattern.CurrentMaximum(),
                element.CurrentBoundingRectangle(),
            ) {
                let width = (rect.right - rect.left) as f64;
                let height = (rect.bottom - rect.top) as f64;
                if width > 0.0 && height > 0.0 && max > min {
                    // La valeur suit la position du clic sur le curseur.
                    let fraction = if width >= height {
                        (point.x - rect.left) as f64 / width
                    } else {
                        (rect.bottom - point.y) as f64 / height
                    };
                    let value = min + fraction.clamp(0.0, 1.0) * (max - min);
                    if pattern.SetValue(value).is_ok() {
                        return Some(true);
                    }
                }
            }
        }
    }
    None
}

/// Clic dans une application moderne par son interface accessible, sans la souris réelle.
pub fn tap(point: POINT, button: &str, count: i32) -> Outcome<bool> {
    unsafe {
        let service = service().map_err(|e| format!("This window cannot be read ({e})."))?;
        match button {
            "left" => {
                let mut done = false;
                for _ in 0..count.clamp(1, 3) {
                    let elements = chain(&service, point, 16);
                    let mut hit = false;
                    for element in &elements {
                        if let Some(ok) = press_element(element, point) {
                            hit = ok;
                            break;
                        }
                    }
                    if !hit && !elements.is_empty() {
                        // Champ, texte, document : le focus suffit pour taper ensuite.
                        for element in &elements {
                            if element.SetFocus().is_ok() {
                                hit = true;
                                break;
                            }
                        }
                    }
                    done |= hit;
                    std::thread::sleep(Duration::from_millis(80));
                }
                Ok(done)
            }
            "right" => {
                let elements = chain(&service, point, 16);
                let focused = elements.iter().any(|element| element.SetFocus().is_ok());
                if !focused {
                    return Err("This app does not accept a right click from the AI pointer. \
            Use keys (menu) instead."
                        .into());
                }
                // Touche Menu : ouvre le menu contextuel de l'élément actif.
                super::input::press("shift+f10", 1)?;
                Ok(true)
            }
            _ => Err("The middle button is not available in this app with the AI pointer: \
      use click or keys."
                .into()),
        }
    }
}

/// Molette dans une application moderne, par son interface accessible.
pub fn scroll_at(point: POINT, direction: &str, amount: i32) -> Outcome<bool> {
    unsafe {
        let service = service().map_err(|e| format!("This window cannot be read ({e})."))?;
        let elements = chain(&service, point, 20);
        for element in &elements {
            let Ok(pattern) =
                element.GetCurrentPatternAs::<IUIAutomationScrollPattern>(UIA_ScrollPatternId)
            else {
                continue;
            };
            let (horizontal, vertical) = match direction {
                "up" => (ScrollAmount_NoAmount, ScrollAmount_SmallDecrement),
                "down" => (ScrollAmount_NoAmount, ScrollAmount_SmallIncrement),
                "left" => (ScrollAmount_SmallDecrement, ScrollAmount_NoAmount),
                "right" => (ScrollAmount_SmallIncrement, ScrollAmount_NoAmount),
                _ => return Err("direction must be up, down, left or right.".into()),
            };
            let along = |flag: Result<windows::core::BOOL>| flag.map(|b| b.as_bool()).unwrap_or(false);
            let can = match direction {
                "up" | "down" => along(pattern.CurrentVerticallyScrollable()),
                _ => along(pattern.CurrentHorizontallyScrollable()),
            };
            if !can {
                // Rien à faire défiler ici, comme une molette sur une page fixe.
                return Ok(true);
            }
            // Une encoche de molette vaut environ trois petites lignes.
            let steps = (amount.clamp(1, 30) * 3).min(90);
            let mut moved = false;
            for _ in 0..steps {
                super::allowed()?;
                if pattern.Scroll(horizontal, vertical).is_err() {
                    break;
                }
                moved = true;
                std::thread::sleep(Duration::from_millis(15));
            }
            return Ok(moved);
        }
        Ok(false)
    }
}

/// Le champ qui a le focus est-il un champ mot de passe ? (Pour refuser `type` et `paste`.)
pub fn focused_password() -> bool {
    unsafe {
        let service: IUIAutomation = match CoCreateInstance(&CUIAutomation8, None, CLSCTX_ALL) {
            Ok(service) => service,
            Err(_) => return false,
        };
        if let Ok(service) = service.cast::<IUIAutomation2>() {
            let _ = service.SetTransactionTimeout(3_000);
        }
        let Ok(element) = service.GetFocusedElement() else {
            return false;
        };
        element
            .CurrentIsPassword()
            .map(|b| b.as_bool())
            .unwrap_or(false)
    }
}

/// Texte porté par la fenêtre elle-même (documents, pages web).
unsafe fn texts(window: HWND) -> Result<Vec<String>> {
    let service: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_ALL)?;
    if let Ok(service) = service.cast::<IUIAutomation2>() {
        let _ = service.SetTransactionTimeout(8_000);
    }
    let root = service.ElementFromHandle(window)?;
    let mut parts: Vec<String> = Vec::new();
    if let Some(found) = pattern_text(&root) {
        let found = found.trim().to_string();
        if !found.is_empty() {
            parts.push(found);
        }
    }
    if parts.is_empty() {
        // Documents, champs et textes visibles de la fenêtre.
        let cache = service.CreateCacheRequest()?;
        for property in [
            UIA_ControlTypePropertyId,
            UIA_NamePropertyId,
            UIA_IsPasswordPropertyId,
        ] {
            cache.AddProperty(property)?;
        }
        let shown =
            service.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false))?;
        let all = root.FindAllBuildCache(TreeScope_Descendants, &shown, &cache)?;
        for i in 0..all.Length()? {
            let Ok(element) = all.GetElement(i) else {
                continue;
            };
            let Ok(kind) = element.CachedControlType() else {
                continue;
            };
            // Jamais le contenu d'un champ mot de passe.
            if element.CachedIsPassword().map(|b| b.as_bool()).unwrap_or(false) {
                continue;
            }
            let text = if kind == UIA_DocumentControlTypeId || kind == UIA_EditControlTypeId {
                pattern_text(&element).or_else(|| value_text(&element))
            } else if [
                UIA_TextControlTypeId,
                UIA_HyperlinkControlTypeId,
                UIA_ListItemControlTypeId,
                UIA_DataItemControlTypeId,
                UIA_TabItemControlTypeId,
            ]
            .contains(&kind)
            {
                element.CachedName().ok().map(|name| name.to_string())
            } else {
                None
            };
            if let Some(found) = text {
                let found = found.trim().to_string();
                if !found.is_empty() && !parts.contains(&found) {
                    parts.push(found);
                }
            }
            if parts.len() >= 150 {
                break;
            }
        }
    }
    Ok(parts)
}

unsafe fn pattern_text(element: &IUIAutomationElement) -> Option<String> {
    let pattern: IUIAutomationTextPattern = element.GetCurrentPatternAs(UIA_TextPatternId).ok()?;
    let range = pattern.DocumentRange().ok()?;
    let value = range.GetText(-1).ok()?.to_string();
    (!value.trim().is_empty()).then_some(value)
}

unsafe fn value_text(element: &IUIAutomationElement) -> Option<String> {
    let pattern: IUIAutomationValuePattern = element.GetCurrentPatternAs(UIA_ValuePatternId).ok()?;
    let value = pattern.CurrentValue().ok()?.to_string();
    (!value.trim().is_empty()).then_some(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_fold() {
        assert_eq!(fold("Enregistrer"), "enregistrer");
        assert_eq!(fold("Terminé — Écran"), "termine — ecran");
        assert_eq!(fold("Cœur"), "coeur");
    }
}
