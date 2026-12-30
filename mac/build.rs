//! Assemble le script de la page : contrôle du PC, suivi, cartes d'actions, mode Work, verre et ajouts macOS.

use std::{env, fs, path::Path};

/// Échappe un texte pour une chaîne JavaScript entre guillemets.
fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 16);
    for c in text.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            '\u{2028}' => out.push_str("\\u2028"),
            '\u{2029}' => out.push_str("\\u2029"),
            c => out.push(c),
        }
    }
    out
}

/// Isole une partie du script : si elle échoue, le reste de FS Plus continue de marcher
/// et l'erreur part dans le journal.
fn guard(name: &str, code: &str) -> String {
    format!(
        "// {name}\ntry {{\n{code}\n}} catch (e) {{\n  try {{ window.chrome.webview.postMessage('fsplus:report:{name} : ' + ((e && e.stack) || e)); }} catch (_) {{}}\n}}\n"
    )
}

fn main() {
    let pkg = Path::new("../glass/pkg");
    let (glue, module) = (pkg.join("glass.js"), pkg.join("glass_module.js"));
    println!("cargo:rerun-if-changed={}", glue.display());
    println!("cargo:rerun-if-changed={}", module.display());
    for file in ["page.js", "notes.js", "pc.js", "follow.js", "actions.js", "mcp.js", "appqueue.js", "import.js"] {
        println!("cargo:rerun-if-changed=../loader/src/{file}");
    }
    let work_dir = Path::new("../loader/src/work");
    for file in [
        "work.css",
        "colocs.css",
        "plan.css",
        "logic.js",
        "ui.js",
        "skills.js",
        "market.js",
        "colocs-core.js",
        "colocs.js",
        "plan-core.js",
        "quota-core.js",
        "import-core.js",
        "import.css",
        "plan.js",
        "comp.js",
        "app.js",
        "extras-core.js",
        "extras.js",
        "extras.css",
        "quota.js",
        "quota.css",
        "lumo.js",
        "lumo.css",
    ] {
        println!("cargo:rerun-if-changed={}", work_dir.join(file).display());
    }
    println!("cargo:rerun-if-changed=src/shim.js");
    let read = |path: &Path| {
        fs::read_to_string(path).expect("construire d'abord le verre (glass/pkg), voir mac/build.sh")
    };
    let mut work = String::new();
    if work_dir.is_dir() {
        let mut css = fs::read_to_string(work_dir.join("work.css")).unwrap_or_default();
        if let Ok(extra) = fs::read_to_string(work_dir.join("colocs.css")) {
            css.push('\n');
            css.push_str(&extra);
        }
        if let Ok(extra) = fs::read_to_string(work_dir.join("plan.css")) {
            css.push('\n');
            css.push_str(&extra);
        }
        if let Ok(extra) = fs::read_to_string(work_dir.join("extras.css")) {
            css.push('\n');
            css.push_str(&extra);
        }
        if let Ok(extra) = fs::read_to_string(work_dir.join("quota.css")) {
            css.push('\n');
            css.push_str(&extra);
        }
        if let Ok(extra) = fs::read_to_string(work_dir.join("import.css")) {
            css.push('\n');
            css.push_str(&extra);
        }
        if let Ok(extra) = fs::read_to_string(work_dir.join("lumo.css")) {
            css.push('\n');
            css.push_str(&extra);
        }
        work.push_str(&format!("window.__fspWorkCss = \"{}\";\n", escape(&css)));
        for part in ["logic.js", "ui.js", "skills.js", "market.js", "colocs-core.js", "colocs.js", "plan-core.js", "quota-core.js", "import-core.js", "plan.js", "comp.js", "app.js", "extras-core.js", "extras.js", "quota.js", "lumo.js"] {
            if let Ok(source) = fs::read_to_string(work_dir.join(part)) {
                work.push_str(&source);
                work.push('\n');
            }
        }
    }
    let page = read(Path::new("../loader/src/page.js"))
        .replace("/*NOTES*/", &guard("consignes", &read(Path::new("../loader/src/notes.js"))))
        .replace("/*PC*/", &guard("pc", &read(Path::new("../loader/src/pc.js"))))
        .replace("/*FOLLOW*/", &guard("suivi", &read(Path::new("../loader/src/follow.js"))))
        .replace("/*ACTIONS*/", &guard("cartes", &read(Path::new("../loader/src/actions.js"))))
        .replace("/*MCP*/", &guard("mcp", &read(Path::new("../loader/src/mcp.js"))))
        .replace("/*WORK*/", &guard("mode Work", &work))
        .replace("/*QUEUE*/", &guard("file app", &read(Path::new("../loader/src/appqueue.js"))))
        .replace("/*IMPORT*/", &guard("import", &read(Path::new("../loader/src/import.js"))))
        .replace("/*MODULE*/", &read(&module))
        .replace("/*GLUE*/", &read(&glue));
    fs::write(
        Path::new(&env::var("OUT_DIR").unwrap()).join("page.js"),
        page,
    )
    .unwrap();
}
