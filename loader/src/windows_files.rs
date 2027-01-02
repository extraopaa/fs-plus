//! Garde-fous communs à l'installateur Windows et à la mise à jour.
//! La marque identifie un format local. Elle ne remplace pas la signature des publications.
use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::os::windows::fs::MetadataExt;
use std::path::Path;
use windows::core::HSTRING;
use windows::Win32::Storage::FileSystem::{MoveFileW, FILE_ATTRIBUTE_REPARSE_POINT};

pub const FILE: &str = "msimg32.dll";
pub const HOST: &str = "francestudent-gpt.exe";
pub const MAX_SIZE: usize = 30 << 20;
const MARK: &[u8] = b"FS-PLUS-ADDON";

fn denied(reason: &'static str) -> io::Error {
    io::Error::new(ErrorKind::PermissionDenied, reason)
}

fn regular(path: &Path, directory: bool) -> io::Result<fs::Metadata> {
    let meta = fs::symlink_metadata(path)?;
    if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0
        || (directory && !meta.is_dir()) || (!directory && !meta.is_file())
    {
        return Err(denied("lien ou type de fichier inattendu"));
    }
    Ok(meta)
}

fn check_folder(dir: &Path) -> io::Result<()> {
    regular(dir, true)?;
    regular(&dir.join(HOST), false)?;
    Ok(())
}

fn marked(bytes: &[u8]) -> bool {
    bytes.len() <= MAX_SIZE && bytes.starts_with(b"MZ")
        && bytes.windows(MARK.len()).any(|w| w == MARK)
}

/// Refuser les fichiers inconnus au lieu de les traiter comme absents.
pub fn present(file: &Path) -> io::Result<bool> {
    let meta = match regular(file, false) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
        result => result?,
    };
    if meta.len() > MAX_SIZE as u64 || !marked(&fs::read(file)?) {
        return Err(denied("fichier non reconnu, aucune modification autorisée"));
    }
    Ok(true)
}

fn move_without_overwrite(from: &Path, to: &Path) -> io::Result<()> {
    let from = HSTRING::from(from.as_os_str());
    let to = HSTRING::from(to.as_os_str());
    // Contrairement à rename, refuse de remplacer une destination apparue entre-temps.
    unsafe { MoveFileW(&from, &to) }.map_err(io::Error::other)
}

#[allow(dead_code, reason = "réservé au désinstallateur dans ce module partagé")]
pub fn remove(dir: &Path) -> io::Result<()> {
    check_folder(dir)?;
    let file = dir.join(FILE);
    if present(&file)? {
        // Désinstallation explicite juste après une mise à jour, avant le redémarrage.
        let old = file.with_extension("dll.old");
        if present(&old).unwrap_or(false) {
            fs::remove_file(old)?;
        }
        fs::remove_file(file)?;
    }
    Ok(())
}

#[allow(dead_code, reason = "réservé au démarrage du chargeur dans ce module partagé")]
pub fn cleanup_backup(dir: &Path) -> io::Result<()> {
    check_folder(dir)?;
    let file = dir.join(FILE);
    let old = file.with_extension("dll.old");
    if present(&old)? && present(&file)? {
        fs::remove_file(old)?;
    }
    Ok(())
}

pub fn save(dir: &Path, bytes: &[u8], update_only: bool) -> io::Result<()> {
    check_folder(dir)?;
    if !marked(bytes) {
        return Err(denied("composant FS Plus invalide"));
    }
    let file = dir.join(FILE);
    let old = file.with_extension("dll.old");
    let new = file.with_extension("dll.new");
    let installed = present(&file)?;
    if update_only && !installed {
        return Err(denied("composant absent, mise à jour annulée"));
    }
    if present(&old)? {
        return Err(denied("sauvegarde existante, vérifier l'installation précédente"));
    }

    // Ne jamais tronquer un fichier préexistant ou un lien. Vérifier l'écriture
    // avant de toucher à la version en service, y compris en cas de disque plein.
    let mut staged = OpenOptions::new().create_new(true).write(true).open(&new)?;
    let result = staged.write_all(bytes).and_then(|_| staged.sync_all());
    drop(staged);
    let commit = || -> io::Result<()> {
        result?;
        if regular(&new, false)?.len() != bytes.len() as u64 || fs::read(&new)? != bytes {
            return Err(denied("contenu modifié pendant l'écriture"));
        }
        if installed {
            if !present(&file)? { return Err(denied("le composant a disparu")); }
            move_without_overwrite(&file, &old)?;
        }
        if let Err(e) = move_without_overwrite(&new, &file) {
            if installed && present(&old).unwrap_or(false) {
                move_without_overwrite(&old, &file)?;
            }
            return Err(e);
        }
        Ok(())
    };
    let result = commit();
    if result.is_err() && regular(&new, false).is_ok_and(|m| m.len() <= bytes.len() as u64)
        && fs::read(&new).is_ok_and(|data| bytes.starts_with(&data))
    {
        let _ = fs::remove_file(&new);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    const FIRST: &[u8] = b"MZ--FS-PLUS-ADDON--fixture-1";
    const SECOND: &[u8] = b"MZ--FS-PLUS-ADDON--fixture-2";

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("fs-file-test-{}-{}",
                std::process::id(), std::thread::current().name().unwrap().replace(':', "_")));
            fs::create_dir(&path).unwrap();
            fs::write(path.join(HOST), b"fixture").unwrap();
            Self(path)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            for name in [HOST, FILE, "msimg32.dll.old", "msimg32.dll.new", "sentinel"] {
                let _ = fs::remove_file(self.0.join(name));
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn retains_previous_version_until_next_start() {
        let dir = Fixture::new();
        let file = dir.0.join(FILE);
        assert!(save(&dir.0, FIRST, true).is_err());
        assert!(save(&dir.0, b"invalid", false).is_err());
        save(&dir.0, FIRST, false).unwrap();
        save(&dir.0, SECOND, true).unwrap();
        assert_eq!(fs::read(&file).unwrap(), SECOND);
        let backup = file.with_extension("dll.old");
        assert_eq!(fs::read(&backup).unwrap(), FIRST);
        cleanup_backup(&dir.0).unwrap();
        assert!(!backup.exists());
        remove(&dir.0).unwrap();
        assert!(!file.exists());
    }

    #[test]
    fn uninstall_before_restart_leaves_no_stale_backup_and_preserves_unknown_files() {
        let dir = Fixture::new();
        let old = dir.0.join(FILE).with_extension("dll.old");
        save(&dir.0, FIRST, false).unwrap();
        save(&dir.0, SECOND, true).unwrap();
        remove(&dir.0).unwrap();
        assert!(!old.exists());
        save(&dir.0, FIRST, false).unwrap();
        fs::write(&old, b"foreign").unwrap();
        remove(&dir.0).unwrap();
        assert_eq!(fs::read(&old).unwrap(), b"foreign");
    }

    #[test]
    fn refuses_unrelated_files_and_preserves_existing_version() {
        let dir = Fixture::new();
        let file = dir.0.join(FILE);
        fs::write(&file, b"foreign").unwrap();
        assert!(remove(&dir.0).is_err());
        assert!(save(&dir.0, SECOND, false).is_err());
        assert_eq!(fs::read(&file).unwrap(), b"foreign");
        fs::write(&file, FIRST).unwrap();
        let old = file.with_extension("dll.old");
        fs::write(&old, b"foreign").unwrap();
        assert!(cleanup_backup(&dir.0).is_err());
        assert!(save(&dir.0, SECOND, true).is_err());
        assert_eq!(fs::read(old).unwrap(), b"foreign");
        assert_eq!(fs::read(file).unwrap(), FIRST);
    }

    #[test]
    fn refuses_preexisting_staging_link() {
        let dir = Fixture::new();
        let file = dir.0.join(FILE);
        fs::write(&file, FIRST).unwrap();
        let sentinel = dir.0.join("sentinel");
        fs::write(&sentinel, b"do not change").unwrap();
        let staged = file.with_extension("dll.new");
        // Les environnements isolés peuvent interdire les liens physiques.
        if let Err(e) = fs::hard_link(&sentinel, &staged) {
            assert_eq!(e.kind(), ErrorKind::PermissionDenied);
            fs::write(&staged, b"do not change").unwrap();
        }
        assert!(save(&dir.0, SECOND, true).is_err());
        assert_eq!(fs::read(staged).unwrap(), b"do not change");
        assert_eq!(fs::read(sentinel).unwrap(), b"do not change");
        assert_eq!(fs::read(file).unwrap(), FIRST);
    }
}
