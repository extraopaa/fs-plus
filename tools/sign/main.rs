//! Signature des versions. La clé privée reste hors du dépôt :
//! `%USERPROFILE%\.fs-plus\release.key`, ou le fichier indiqué par `FS_PLUS_KEY`.
//!
//!   sign key           affiche la clé publique (crée la clé au besoin)
//!   sign file <version> <fichier> <annonce> <page> signe un composant Windows
//!   sign mac  <version> <fichier> <annonce> <page> signe un composant macOS

use ed25519_dalek::{Signer, SigningKey};
use sha2::{Digest, Sha256};
use std::{env, fs, path::PathBuf};

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn key(create: bool) -> SigningKey {
    let path = env::var_os("FS_PLUS_KEY")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(env::var_os("USERPROFILE").expect("USERPROFILE"))
                .join(".fs-plus")
                .join("release.key")
        });
    if !path.exists() {
        assert!(create, "clé privée absente");
        let mut seed = [0u8; 32];
        getrandom::fill(&mut seed).expect("hasard");
        fs::create_dir_all(path.parent().expect("dossier")).expect("dossier de la clé");
        fs::write(&path, seed).expect("écriture de la clé");
    }
    let seed = fs::read(path).expect("lecture de la clé");
    SigningKey::from_bytes(&seed.try_into().expect("clé privée abîmée"))
}

/// Signe un fichier : l'annonce contient sa version, son empreinte et sa page.
fn announce(domain: &str, version: &str, file: &str, manifest: &str, page: &str) {
    assert!(page.starts_with("https://"), "page des changements en https");
    let hash = hex(&Sha256::digest(fs::read(file).expect("lecture du fichier")));
    let signature = key(false).sign(format!("{domain}\n{version}\n{hash}\n{page}").as_bytes());
    let text = format!(
        "{version}\n{hash}\n{page}\n{}\n",
        hex(&signature.to_bytes())
    );
    fs::write(manifest, text).expect("écriture de l'annonce");
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["key"] => println!("{}", hex(key(true).verifying_key().as_bytes())),
        ["file", version, file, manifest, page] => announce("fs-plus", version, file, manifest, page),
        ["mac", version, file, manifest, page] => {
            announce("fs-plus-mac", version, file, manifest, page)
        }
        _ => {
            eprintln!("sign key | sign file|mac <version> <fichier> <annonce> <page>");
            std::process::exit(1);
        }
    }
}
