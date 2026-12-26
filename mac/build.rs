//! Assemble le script de la page : le module du verre, son chargeur et les ajouts macOS.

use std::{env, fs, path::Path};

fn main() {
    let pkg = Path::new("../glass/pkg");
    let (glue, module) = (pkg.join("glass.js"), pkg.join("glass_module.js"));
    println!("cargo:rerun-if-changed={}", glue.display());
    println!("cargo:rerun-if-changed={}", module.display());
    println!("cargo:rerun-if-changed=../loader/src/page.js");
    println!("cargo:rerun-if-changed=../loader/src/pc.js");
    println!("cargo:rerun-if-changed=../loader/src/follow.js");
    println!("cargo:rerun-if-changed=src/shim.js");
    let read = |path: &Path| {
        fs::read_to_string(path).expect("construire d'abord le verre (glass/pkg), voir mac/build.sh")
    };
    let page = read(Path::new("../loader/src/page.js"))
        .replace("/*PC*/", &read(Path::new("../loader/src/pc.js")))
        .replace("/*FOLLOW*/", &read(Path::new("../loader/src/follow.js")))
        .replace("/*MODULE*/", &read(&module))
        .replace("/*GLUE*/", &read(&glue));
    fs::write(
        Path::new(&env::var("OUT_DIR").unwrap()).join("page.js"),
        page,
    )
    .unwrap();
}
