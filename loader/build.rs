//! Assemble le script de la page : le module du verre et son chargeur.

use std::{env, fs, path::Path};

fn main() {
    let pkg = Path::new("../glass/pkg");
    let (glue, module) = (pkg.join("glass.js"), pkg.join("glass_module.js"));
    println!("cargo:rerun-if-changed={}", glue.display());
    println!("cargo:rerun-if-changed={}", module.display());
    println!("cargo:rerun-if-changed=src/page.js");
    println!("cargo:rerun-if-changed=src/pc.js");
    println!("cargo:rerun-if-changed=src/follow.js");
    let read = |path: &Path| {
        fs::read_to_string(path).expect("lancer build.ps1, qui compile d'abord glass/")
    };
    let page = read(Path::new("src/page.js"))
        .replace("/*PC*/", &read(Path::new("src/pc.js")))
        .replace("/*FOLLOW*/", &read(Path::new("src/follow.js")))
        .replace("/*MODULE*/", &read(&module))
        .replace("/*GLUE*/", &read(&glue));
    fs::write(
        Path::new(&env::var("OUT_DIR").unwrap()).join("page.js"),
        page,
    )
    .unwrap();
}
