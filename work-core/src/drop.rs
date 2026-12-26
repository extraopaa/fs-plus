//! Fichiers déposés dans la fenêtre (glisser-déposer) : lus pour la page, qui les ajoute à la
//! conversation. Rien n'est écrit ni envoyé sur le réseau : les octets repartent en base64 vers
//! la page, qui reconstruit les fichiers et les confie à la zone de saisie de l'application.

use serde_json::{json, Value};
use std::fs;
use std::path::Path;

/// Taille maximale d'un fichier déposé (64 Mo).
const MAX_FILE: u64 = 64 * 1024 * 1024;
/// Nombre maximal de fichiers lus en une fois.
const MAX_FILES: usize = 20;

/// Lit les fichiers déposés. `request` : `{ "paths": ["C:\\...\\photo.png", ...] }`.
/// Réponse : `{ "files": [{ "name", "type", "data" }], "skipped": [{ "name", "reason" }] }`
/// où `data` est le contenu en base64 et `reason` vaut `folder`, `tooLarge`, `tooMany` ou
/// `unreadable`.
pub fn files(request: &Value) -> Result<Value, String> {
    let Some(paths) = request["paths"].as_array() else {
        return Err("Aucun fichier déposé.".into());
    };
    let mut list = Vec::new();
    let mut skipped = Vec::new();
    let mut kept = 0usize;
    for path in paths.iter().filter_map(Value::as_str) {
        let path = Path::new(path);
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "fichier".into());
        let meta = match fs::metadata(path) {
            Ok(meta) => meta,
            Err(_) => {
                skipped.push(json!({ "name": name, "reason": "unreadable" }));
                continue;
            }
        };
        if meta.is_dir() {
            skipped.push(json!({ "name": name, "reason": "folder" }));
            continue;
        }
        if !meta.is_file() {
            skipped.push(json!({ "name": name, "reason": "unreadable" }));
            continue;
        }
        if kept >= MAX_FILES {
            skipped.push(json!({ "name": name, "reason": "tooMany" }));
            continue;
        }
        if meta.len() > MAX_FILE {
            skipped.push(json!({ "name": name, "reason": "tooLarge" }));
            continue;
        }
        match fs::read(path) {
            Ok(bytes) => {
                kept += 1;
                list.push(json!({ "name": name, "type": mime(path), "data": base64(&bytes) }));
            }
            Err(_) => skipped.push(json!({ "name": name, "reason": "unreadable" })),
        }
    }
    Ok(json!({ "files": list, "skipped": skipped }))
}

/// Type MIME d'après l'extension (images, documents et médias courants).
fn mime(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" | "jpe" | "jfif" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "heic" => "image/heic",
        "heif" => "image/heif",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "tif" | "tiff" => "image/tiff",
        "pdf" => "application/pdf",
        "txt" | "text" | "log" => "text/plain",
        "md" | "markdown" => "text/markdown",
        "csv" => "text/csv",
        "tsv" => "text/tab-separated-values",
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "xml" => "application/xml",
        "json" => "application/json",
        "js" | "mjs" | "cjs" => "text/javascript",
        "py" => "text/x-python",
        "rtf" => "application/rtf",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "odt" => "application/vnd.oasis.opendocument.text",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ods" => "application/vnd.oasis.opendocument.spreadsheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "odp" => "application/vnd.oasis.opendocument.presentation",
        "zip" => "application/zip",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "ogg" => "audio/ogg",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        _ => "",
    }
}

/// Base64 standard avec remplissage.
pub(crate) fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encode() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"photo!"), "cGhvdG8h");
    }

    #[test]
    fn types() {
        assert_eq!(mime(Path::new("a/B.PNG")), "image/png");
        assert_eq!(mime(Path::new("notes.txt")), "text/plain");
        assert_eq!(mime(Path::new("sans-extension")), "");
    }
}
