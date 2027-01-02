//! Assemble le script de la page : contrôle du PC, suivi, cartes d'actions, mode Work, verre et chargeur.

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

/// Ajoute les informations de version Windows (onglet Détails du fichier). Un fichier sans
/// aucune information (ni société, ni description, ni version) est plus souvent signalé à tort
/// par les antivirus.
fn resource() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let version = env::var("CARGO_PKG_VERSION").unwrap_or_default();
    let full = format!("{version}.0");
    let mut res = winresource::WindowsResource::new();
    res.set("CompanyName", "FS Plus");
    res.set("ProductName", "FS Plus");
    res.set("FileDescription", "FS Plus - addon for FranceStudent IA");
    res.set("InternalName", "msimg32.dll");
    res.set("OriginalFilename", "msimg32.dll");
    res.set("FileVersion", &full);
    res.set("ProductVersion", &full);
    res.set("LegalCopyright", "MIT License - https://github.com/hugoberl/fs-plus");
    res.set(
        "Comments",
        "Open source addon for FranceStudent IA: https://github.com/hugoberl/fs-plus",
    );
    if let Err(e) = res.compile() {
        println!("cargo:warning=informations de version non ajoutees : {e}");
    }
}

fn main() {
    resource();
    let pkg = Path::new("../glass/pkg");
    let (glue, module) = (pkg.join("glass.js"), pkg.join("glass_module.js"));
    println!("cargo:rerun-if-changed={}", glue.display());
    println!("cargo:rerun-if-changed={}", module.display());
    println!("cargo:rerun-if-changed=../loader/src/page.js");
    println!("cargo:rerun-if-changed=../loader/src/notes.js");
    println!("cargo:rerun-if-changed=../loader/src/pc.js");
    println!("cargo:rerun-if-changed=../loader/src/follow.js");
    println!("cargo:rerun-if-changed=../loader/src/actions.js");
    println!("cargo:rerun-if-changed=../loader/src/mcp.js");
    println!("cargo:rerun-if-changed=../loader/src/appqueue.js");
    println!("cargo:rerun-if-changed=../loader/src/import.js");
    println!("cargo:rerun-if-changed=../vendor/markdown-it/markdown-it.min.js");
    println!("cargo:rerun-if-changed=../loader/src/docs.js");
    println!("cargo:rerun-if-changed=../loader/src/remote.js");
    println!("cargo:rerun-if-changed=../loader/src/mobile.html");
    println!("cargo:rerun-if-changed=src/shim.js");
    println!("cargo:rerun-if-changed=src/work/work.css");
    println!("cargo:rerun-if-changed=src/work/colocs.css");
    println!("cargo:rerun-if-changed=src/work/plan.css");
    println!("cargo:rerun-if-changed=src/work/extras.css");
    println!("cargo:rerun-if-changed=src/work/quota.css");
    println!("cargo:rerun-if-changed=src/work/import.css");
    println!("cargo:rerun-if-changed=src/work/lumo.css");
    for part in ["logic.js", "ui.js", "skills.js", "market.js", "colocs-core.js", "colocs.js", "plan-core.js", "quota-core.js", "import-core.js", "plan.js", "comp.js", "app.js", "extras-core.js", "extras.js", "quota.js", "lumo.js"] {
        println!("cargo:rerun-if-changed=src/work/{part}");
    }
    let read = |path: &Path| {
        fs::read_to_string(path).expect("construire d'abord le verre (glass/pkg), voir mac/build.sh")
    };
    let work_dir = Path::new("src/work");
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
        .replace("/*DOCS*/", &guard("documents", &read(Path::new("../loader/src/docs.js")).replace("/*MARKDOWN_IT*/", &read(Path::new("../vendor/markdown-it/markdown-it.min.js")))))
        .replace("/*REMOTE*/", &guard("télécommande", &read(Path::new("../loader/src/remote.js"))))
        .replace("/*MODULE*/", &read(&module))
        .replace("/*GLUE*/", &read(&glue));
    fs::write(
        Path::new(&env::var("OUT_DIR").unwrap()).join("page.js"),
        page,
    )
    .unwrap();
}
