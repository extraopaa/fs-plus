//! Connexion GitHub de FS Plus : autorisation dans le navigateur (OAuth, PKCE S256, retour sur
//! `http://localhost:<port>/callback`), jetons gardés dans `<données FS Plus>/github.json` et
//! rafraîchis automatiquement quand ils expirent.
//!
//! Le client OAuth est l'app publique du serveur MCP GitHub officiel : ses identifiants sont lus
//! dans le binaire installé par FS Plus (`github-mcp-server`, informations de build Go), aucun
//! secret n'est inscrit dans le code de FS Plus. Le serveur officiel ne garde pas le jeton qu'il
//! obtient lui-même par OAuth (mémoire seulement) : FS Plus transmet donc son propre jeton au
//! serveur à chaque lancement, par la variable d'environnement `GITHUB_PERSONAL_ACCESS_TOKEN`
//! (voir `mcp.rs`).

use crate::oauth;
use crate::web;
use serde_json::{json, Value};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const AUTHORIZE_URL: &str = "https://github.com/login/oauth/authorize";
const TOKEN_URL: &str = "https://github.com/login/oauth/access_token";
const USER_URL: &str = "https://api.github.com/user";
/// Scopes demandés par défaut par le serveur MCP officiel (les scopes à risque restent réservés).
const SCOPES: &str = "repo read:org read:user user:email read:packages write:packages read:project project gist notifications";
const CLIENT_ID_KEY: &str = "OAuthClientID=";
const CLIENT_SECRET_KEY: &str = "OAuthClientSecret=";
/// Marge avant expiration : le jeton est rafraîchi s'il expire dans moins de 2 minutes.
const REFRESH_MARGIN: u64 = 120;

/// Adresses GitHub (un faux serveur local dans les tests).
struct Endpoints {
    authorize: String,
    token: String,
    user: String,
}

impl Endpoints {
    fn github() -> Self {
        Self {
            authorize: AUTHORIZE_URL.to_owned(),
            token: TOKEN_URL.to_owned(),
            user: USER_URL.to_owned(),
        }
    }
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Fichier qui garde le compte et les jetons GitHub.
fn file(data_dir: &Path) -> PathBuf {
    data_dir.join("github.json")
}

fn read_record(data_dir: &Path) -> Option<Value> {
    let text = std::fs::read_to_string(file(data_dir)).ok()?;
    let value: Value = serde_json::from_str(&text).ok()?;
    value.is_object().then_some(value)
}

fn write_record(data_dir: &Path, record: &Value) -> Result<(), String> {
    if std::fs::create_dir_all(data_dir).is_err() {
        return Err("FS Plus folder not found.".into());
    }
    let content = serde_json::to_string_pretty(record)
        .map_err(|e| format!("cannot write github.json: {e}"))?;
    std::fs::write(file(data_dir), format!("{content}\n"))
        .map_err(|e| format!("cannot write github.json: {e}"))
}

fn text<'a>(record: &'a Value, key: &str) -> &'a str {
    record
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
}

/// Login GitHub enregistré (vide si aucun compte).
pub fn login(data_dir: &Path) -> String {
    read_record(data_dir)
        .map(|record| {
            let login = text(&record, "login");
            if login.chars().count() <= 100 && !login.contains(['\r', '\n']) {
                login.to_owned()
            } else {
                String::new()
            }
        })
        .unwrap_or_default()
}

/// Vrai si le compte enregistré a un jeton utilisable : jeton d'accès encore valable, ou jeton
/// de rafraîchissement encore valable (le jeton d'accès sera rafraîchi au prochain appel).
pub fn token_ready(data_dir: &Path) -> bool {
    let Some(record) = read_record(data_dir) else {
        return false;
    };
    let now = now_secs();
    if !text(&record, "access_token").is_empty() {
        match record.get("expires_at").and_then(Value::as_u64) {
            None => return true,
            Some(expires_at) if now + 60 < expires_at => return true,
            _ => {}
        }
    }
    if text(&record, "refresh_token").is_empty() {
        return false;
    }
    match record.get("refresh_expires_at").and_then(Value::as_u64) {
        None => true,
        Some(expires_at) => now + 60 < expires_at,
    }
}

/// Empreinte courte d'un jeton (SHA-256 tronqué, jamais le jeton en clair).
pub(crate) fn mark(token: &str) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(token.as_bytes());
    digest.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

/// Empreinte courte du jeton d'accès enregistré (change quand le jeton est rafraîchi).
pub fn token_mark(data_dir: &Path) -> String {
    let Some(record) = read_record(data_dir) else {
        return String::new();
    };
    let token = text(&record, "access_token");
    if token.is_empty() {
        String::new()
    } else {
        mark(token)
    }
}

/// Efface `github.json` (compte et jetons). Sans erreur s'il n'y est plus.
pub fn remove(data_dir: &Path) {
    let path = file(data_dir);
    if path.is_file() {
        let _ = std::fs::remove_file(path);
    }
}

// --- Client OAuth du serveur officiel ----------------------------------------------------------

/// Valeur qui suit `key` dans les octets du binaire (identifiants OAuth des informations de build
/// Go du serveur officiel).
fn after_key(data: &[u8], key: &str) -> Option<String> {
    let needle = key.as_bytes();
    let mut from = 0;
    while let Some(offset) = data[from..].windows(needle.len()).position(|w| w == needle) {
        let start = from + offset + needle.len();
        let end = data[start..]
            .iter()
            .position(|b| !(b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.')))
            .map(|n| start + n)
            .unwrap_or(data.len());
        if end > start && end - start <= 128 {
            if let Ok(value) = std::str::from_utf8(&data[start..end]) {
                if value.len() >= 8 {
                    return Some(value.to_owned());
                }
            }
        }
        from = start;
    }
    None
}

/// Client OAuth public du serveur MCP officiel, lu dans le binaire installé par FS Plus.
fn client_from_binary(binary: &Path) -> Option<(String, String)> {
    let data = std::fs::read(binary).ok()?;
    let id = after_key(&data, CLIENT_ID_KEY)?;
    let secret = after_key(&data, CLIENT_SECRET_KEY)?;
    Some((id, secret))
}

// --- Requêtes jeton et profil -------------------------------------------------------------------

enum TokenError {
    /// Le jeton de rafraîchissement est refusé (reconnexion nécessaire).
    Terminal(String),
    /// Erreur passagère (réseau, serveur) : le jeton gardé pourra servir plus tard.
    Retry(String),
}

fn post_token(url: &str, body: &str, kind: &str) -> Result<Value, TokenError> {
    let headers = vec![
        (
            "Content-Type".to_owned(),
            "application/x-www-form-urlencoded".to_owned(),
        ),
        ("Accept".to_owned(), "application/json".to_owned()),
        ("User-Agent".to_owned(), "FS-Plus".to_owned()),
    ];
    let reply = web::request(
        "POST",
        url,
        &headers,
        Some(body.as_bytes()),
        Duration::from_secs(30),
    )
    .map_err(|e| TokenError::Retry(format!("{kind}: {e}")))?;
    let status = reply.status;
    let text = String::from_utf8_lossy(
        &web::read_all(reply, 512 * 1024).map_err(|e| TokenError::Retry(format!("{kind}: {e}")))?,
    )
    .into_owned();
    let value = serde_json::from_str::<Value>(&text).ok();
    if let Some(error) = value
        .as_ref()
        .and_then(|value| value.get("error"))
        .and_then(Value::as_str)
        .filter(|error| !error.is_empty())
    {
        let detail = value
            .as_ref()
            .and_then(|value| value.get("error_description"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let message = if detail.is_empty() {
            format!("{kind}: {error}")
        } else {
            format!("{kind}: {error} ({})", oauth::clip(detail, 160))
        };
        return Err(TokenError::Terminal(message));
    }
    if !(200..300).contains(&status) {
        let message = format!("{kind}: HTTP {status}: {}", oauth::clip(&text, 200));
        return Err(if status == 429 || status >= 500 {
            TokenError::Retry(message)
        } else {
            TokenError::Terminal(message)
        });
    }
    value
        .filter(Value::is_object)
        .ok_or_else(|| TokenError::Retry(format!("{kind}: invalid answer")))
}

/// Recopie les jetons et dates de la réponse GitHub dans l'enregistrement.
fn apply_tokens(record: &mut Value, answer: &Value, now: u64) {
    if let Some(token) = answer
        .get("access_token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
    {
        record["access_token"] = json!(token);
    }
    match answer.get("expires_in").and_then(Value::as_f64) {
        Some(seconds) => record["expires_at"] = json!(now + seconds.max(0.0) as u64),
        None => {
            if let Some(obj) = record.as_object_mut() {
                obj.remove("expires_at");
            }
        }
    }
    if let Some(refresh) = answer
        .get("refresh_token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
    {
        record["refresh_token"] = json!(refresh);
    }
    match answer
        .get("refresh_token_expires_in")
        .and_then(Value::as_f64)
    {
        Some(seconds) => record["refresh_token_expires_at"] = json!(now + seconds.max(0.0) as u64),
        None => {
            if let Some(obj) = record.as_object_mut() {
                obj.remove("refresh_token_expires_at");
            }
        }
    }
    if let Some(scope) = answer
        .get("scope")
        .and_then(Value::as_str)
        .filter(|scope| !scope.is_empty())
    {
        record["scope"] = json!(scope);
    }
    record["obtained_at"] = json!(now);
}

fn fetch_login(url: &str, token: &str) -> Result<String, String> {
    let headers = vec![
        ("Authorization".to_owned(), format!("Bearer {token}")),
        (
            "Accept".to_owned(),
            "application/vnd.github+json".to_owned(),
        ),
        ("User-Agent".to_owned(), "FS-Plus".to_owned()),
        ("X-GitHub-Api-Version".to_owned(), "2022-11-28".to_owned()),
    ];
    let reply = web::request("GET", url, &headers, None, Duration::from_secs(30))
        .map_err(|e| format!("github sign in: {e}"))?;
    let status = reply.status;
    let text = String::from_utf8_lossy(
        &web::read_all(reply, 512 * 1024).map_err(|e| format!("github sign in: {e}"))?,
    )
    .into_owned();
    if status != 200 {
        return Err(format!("github sign in: GitHub answered {status}"));
    }
    let value: Value = serde_json::from_str(&text)
        .map_err(|_| "github sign in: unexpected answer from GitHub".to_owned())?;
    let login = value
        .get("login")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if login.is_empty() || login.chars().count() > 100 || login.contains(['\r', '\n', '"', '\\']) {
        return Err("github sign in: unexpected answer from GitHub".into());
    }
    Ok(login.to_owned())
}

// --- Connexion ----------------------------------------------------------------------------------

/// Connexion complète : autorisation GitHub dans le navigateur, échange du code (PKCE), profil du
/// compte, jetons écrits dans `github.json`. Bloquant (240 s au plus). Renvoie le login GitHub.
pub fn connect(
    data_dir: &Path,
    binary: &Path,
    open: &dyn Fn(&str) -> Result<(), String>,
) -> Result<String, String> {
    let (client_id, client_secret) = client_from_binary(binary)
        .ok_or_else(|| "github sign in: no OAuth client in the GitHub MCP server".to_owned())?;
    connect_with(
        data_dir,
        &client_id,
        &client_secret,
        &Endpoints::github(),
        open,
    )
}

fn connect_with(
    data_dir: &Path,
    client_id: &str,
    client_secret: &str,
    endpoints: &Endpoints,
    open: &dyn Fn(&str) -> Result<(), String>,
) -> Result<String, String> {
    if std::fs::create_dir_all(data_dir).is_err() {
        return Err("FS Plus folder not found.".into());
    }
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("github sign in: cannot listen on this PC ({e})"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("github sign in: {e}"))?
        .port();
    // GitHub n'exige pas de port fixe pour une redirection loopback : le serveur officiel
    // enregistre `http://localhost/callback` et écoute sur 127.0.0.1 avec un port aléatoire.
    let redirect_uri = format!("http://localhost:{port}/callback");
    let random = |len: usize| -> Result<Vec<u8>, String> {
        oauth::random_bytes(len).map_err(|_| "github sign in: random generator failed".to_owned())
    };
    let verifier = oauth::b64url(&random(48)?);
    let challenge = oauth::pkce_challenge(&verifier);
    let state = oauth::b64url(&random(16)?);
    let query = [
        ("response_type", "code".to_owned()),
        ("client_id", client_id.to_owned()),
        ("redirect_uri", redirect_uri.clone()),
        ("scope", SCOPES.to_owned()),
        ("state", state.clone()),
        ("code_challenge", challenge),
        ("code_challenge_method", "S256".to_owned()),
    ];
    let separator = if endpoints.authorize.contains('?') {
        '&'
    } else {
        '?'
    };
    let url = format!(
        "{}{separator}{}",
        endpoints.authorize,
        query
            .iter()
            .map(|(key, value)| format!("{}={}", oauth::percent(key), oauth::percent(value)))
            .collect::<Vec<_>>()
            .join("&")
    );
    open(&url).map_err(|_| "github browser: cannot open the browser".to_owned())?;
    let code = oauth::wait_callback(listener, &state).map_err(|e| e.replacen("oauth ", "github ", 1))?;

    // Échange du code contre un jeton (GitHub demande le client_secret même avec PKCE).
    let now = now_secs();
    let body = oauth::form_body(&[
        ("grant_type", "authorization_code"),
        ("client_id", client_id),
        ("client_secret", client_secret),
        ("code", code.as_str()),
        ("redirect_uri", redirect_uri.as_str()),
        ("code_verifier", verifier.as_str()),
    ]);
    let answer = post_token(&endpoints.token, &body, "github sign in").map_err(|e| match e {
        TokenError::Terminal(message) | TokenError::Retry(message) => message,
    })?;
    let access_token = answer
        .get("access_token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
        .ok_or_else(|| "github sign in: no access_token".to_owned())?
        .to_owned();
    let login = fetch_login(&endpoints.user, &access_token)?;
    let mut record = json!({
        "login": login,
        "oauth": true,
        "access_token": access_token,
        "client_id": client_id,
        "client_secret": client_secret,
        "obtained_at": now,
    });
    apply_tokens(&mut record, &answer, now);
    write_record(data_dir, &record)?;
    Ok(login)
}

/// Jeton d'accès GitHub valide, rafraîchi s'il expire dans moins de 2 minutes. En cas de refus
/// définitif du jeton de rafraîchissement, les jetons sont effacés : le compte reste affiché et
/// la page propose **Reconnecter**.
pub fn access_token(data_dir: &Path) -> Result<String, String> {
    access_token_at(data_dir, TOKEN_URL)
}

fn access_token_at(data_dir: &Path, token_url: &str) -> Result<String, String> {
    let Some(record) = read_record(data_dir) else {
        return Err("github refresh: not connected".into());
    };
    let token = text(&record, "access_token").to_owned();
    let expires_at = record.get("expires_at").and_then(Value::as_u64);
    let now = now_secs();
    if !token.is_empty() {
        match expires_at {
            Some(expires_at) if now + REFRESH_MARGIN >= expires_at => {}
            _ => return Ok(token),
        }
    }
    let refresh = text(&record, "refresh_token").to_owned();
    if refresh.is_empty() {
        invalidate(data_dir, &record);
        return Err("github refresh: expired, reconnect GitHub".into());
    }
    if let Some(refresh_expires_at) = record.get("refresh_expires_at").and_then(Value::as_u64) {
        if now + REFRESH_MARGIN >= refresh_expires_at {
            invalidate(data_dir, &record);
            return Err("github refresh: expired, reconnect GitHub".into());
        }
    }
    let client_id = text(&record, "client_id").to_owned();
    let client_secret = text(&record, "client_secret").to_owned();
    if client_id.is_empty() || client_secret.is_empty() {
        return Err("github refresh: invalid token file".into());
    }
    let body = oauth::form_body(&[
        ("grant_type", "refresh_token"),
        ("refresh_token", refresh.as_str()),
        ("client_id", client_id.as_str()),
        ("client_secret", client_secret.as_str()),
    ]);
    let answer = match post_token(token_url, &body, "github refresh") {
        Ok(answer) => answer,
        Err(TokenError::Retry(message)) => return Err(message),
        Err(TokenError::Terminal(message)) => {
            invalidate(data_dir, &record);
            return Err(message);
        }
    };
    let new_token = answer
        .get("access_token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
        .ok_or_else(|| "github refresh: no access_token".to_owned())?
        .to_owned();
    let mut updated = record.clone();
    apply_tokens(&mut updated, &answer, now);
    updated["access_token"] = json!(new_token);
    write_record(data_dir, &updated)?;
    Ok(new_token)
}

/// Efface les jetons d'un compte refusé mais garde le login (la page propose Reconnecter).
fn invalidate(data_dir: &Path, record: &Value) {
    let mut cleaned = record.clone();
    if let Some(obj) = cleaned.as_object_mut() {
        for key in [
            "access_token",
            "refresh_token",
            "expires_at",
            "refresh_token_expires_at",
        ] {
            obj.remove(key);
        }
        obj.insert("oauth".into(), json!(true));
    }
    if cleaned
        .get("login")
        .and_then(Value::as_str)
        .is_some_and(|login| !login.is_empty())
    {
        let _ = write_record(data_dir, &cleaned);
    } else {
        remove(data_dir);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpStream;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::thread::JoinHandle;

    #[derive(Default)]
    struct Seen {
        challenge: String,
        exchange: Option<HashMap<String, String>>,
        refresh: Option<HashMap<String, String>>,
        refresh_fails: bool,
    }

    struct Mock {
        port: u16,
        stop: Arc<AtomicBool>,
        seen: Arc<Mutex<Seen>>,
        handle: Option<JoinHandle<()>>,
    }

    impl Mock {
        fn start() -> Mock {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            listener.set_nonblocking(true).unwrap();
            let stop = Arc::new(AtomicBool::new(false));
            let seen = Arc::new(Mutex::new(Seen::default()));
            let stop_thread = stop.clone();
            let seen_thread = seen.clone();
            let handle = std::thread::spawn(move || {
                while !stop_thread.load(Ordering::SeqCst) {
                    match listener.accept() {
                        Ok((mut sock, _)) => {
                            let _ = sock.set_nonblocking(false);
                            let _ = sock.set_read_timeout(Some(Duration::from_secs(3)));
                            let mut reader = BufReader::new(sock.try_clone().unwrap());
                            let mut line = String::new();
                            if reader.read_line(&mut line).is_err() {
                                continue;
                            }
                            let mut words = line.split_whitespace();
                            let method = words.next().unwrap_or("").to_owned();
                            let target = words.next().unwrap_or("").to_owned();
                            let mut headers: Vec<(String, String)> = Vec::new();
                            loop {
                                let mut raw = String::new();
                                if reader.read_line(&mut raw).is_err() {
                                    break;
                                }
                                let trimmed = raw.trim_end_matches(['\r', '\n']);
                                if trimmed.is_empty() {
                                    break;
                                }
                                if let Some((key, value)) = trimmed.split_once(':') {
                                    headers.push((
                                        key.trim().to_ascii_lowercase(),
                                        value.trim().to_owned(),
                                    ));
                                }
                            }
                            let length: usize = headers
                                .iter()
                                .find(|(key, _)| key == "content-length")
                                .and_then(|(_, value)| value.parse().ok())
                                .unwrap_or(0);
                            let mut body = vec![0u8; length];
                            if length > 0 {
                                let _ = reader.read_exact(&mut body);
                            }
                            let text = String::from_utf8_lossy(&body).into_owned();
                            let (code, answer) =
                                route(&method, &target, &headers, &text, &seen_thread);
                            let head = format!(
                                "HTTP/1.1 {code} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                                if code == 200 { "OK" } else { "ERR" },
                                answer.len()
                            );
                            let _ = sock.write_all(head.as_bytes());
                            let _ = sock.write_all(answer.as_bytes());
                            let _ = sock.flush();
                        }
                        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(10));
                        }
                        Err(_) => break,
                    }
                }
            });
            Mock {
                port,
                stop,
                seen,
                handle: Some(handle),
            }
        }

        fn base(&self) -> String {
            format!("http://127.0.0.1:{}", self.port)
        }

        fn endpoints(&self) -> Endpoints {
            let base = self.base();
            Endpoints {
                authorize: format!("{base}/authorize"),
                token: format!("{base}/token"),
                user: format!("{base}/user"),
            }
        }
    }

    impl Drop for Mock {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
            if let Some(handle) = self.handle.take() {
                let _ = handle.join();
            }
        }
    }

    fn form(body: &str) -> HashMap<String, String> {
        let mut fields = HashMap::new();
        for pair in body.split('&') {
            if let Some((key, value)) = pair.split_once('=') {
                fields.insert(oauth::percent_decode(key), oauth::percent_decode(value));
            }
        }
        fields
    }

    fn route(
        method: &str,
        target: &str,
        headers: &[(String, String)],
        body: &str,
        seen: &Arc<Mutex<Seen>>,
    ) -> (u16, String) {
        if method == "POST" && target == "/token" {
            let fields = form(body);
            match fields.get("grant_type").map(String::as_str) {
                Some("authorization_code") => {
                    assert_eq!(
                        fields.get("client_id").map(String::as_str),
                        Some("Ov23liTestClient")
                    );
                    assert_eq!(
                        fields.get("client_secret").map(String::as_str),
                        Some("test-secret")
                    );
                    assert_eq!(fields.get("code").map(String::as_str), Some("test-code"));
                    let redirect = fields.get("redirect_uri").cloned().unwrap_or_default();
                    assert!(
                        redirect.starts_with("http://localhost:") && redirect.ends_with("/callback"),
                        "redirect: {redirect}"
                    );
                    let verifier = fields.get("code_verifier").cloned().unwrap_or_default();
                    let challenge = seen.lock().unwrap().challenge.clone();
                    assert_eq!(
                        oauth::pkce_challenge(&verifier),
                        challenge,
                        "code_verifier must match the challenge"
                    );
                    seen.lock().unwrap().exchange = Some(fields);
                    let answer = json!({
                        "access_token": "ghu-first",
                        "expires_in": 28800,
                        "refresh_token": "ghr-first",
                        "refresh_token_expires_in": 15897600,
                        "token_type": "bearer",
                        "scope": "repo,gist",
                    });
                    return (200, answer.to_string());
                }
                Some("refresh_token") => {
                    let failing = {
                        let mut guard = seen.lock().unwrap();
                        guard.refresh = Some(fields.clone());
                        guard.refresh_fails
                    };
                    if failing {
                        let answer = json!({
                            "error": "bad_refresh_token",
                            "error_description": "The refresh token passed is incorrect or expired.",
                        });
                        return (200, answer.to_string());
                    }
                    assert_eq!(
                        fields.get("refresh_token").map(String::as_str),
                        Some("ghr-first")
                    );
                    assert_eq!(
                        fields.get("client_id").map(String::as_str),
                        Some("Ov23liTestClient")
                    );
                    assert_eq!(
                        fields.get("client_secret").map(String::as_str),
                        Some("test-secret")
                    );
                    let answer = json!({
                        "access_token": "ghu-second",
                        "expires_in": 28800,
                        "refresh_token": "ghr-second",
                        "refresh_token_expires_in": 15897600,
                        "token_type": "bearer",
                    });
                    return (200, answer.to_string());
                }
                _ => {
                    return (
                        400,
                        json!({ "error": "unsupported_grant_type" }).to_string(),
                    )
                }
            }
        }
        if method == "GET" && target == "/user" {
            let auth = headers
                .iter()
                .find(|(key, _)| key == "authorization")
                .map(|(_, value)| value.clone());
            assert_eq!(auth.as_deref(), Some("Bearer ghu-first"));
            return (200, json!({ "login": "octocat", "id": 1 }).to_string());
        }
        (404, json!({ "error": "not_found" }).to_string())
    }

    /// Simule le navigateur : relève les paramètres de l'URL d'autorisation, puis appelle la
    /// redirection locale avec `query` dans un autre fil.
    fn fake_browser(
        seen: Arc<Mutex<Seen>>,
        query: &'static str,
        url: &str,
    ) -> Result<(), String> {
        let query_text = url.split_once('?').map(|(_, q)| q).unwrap_or("");
        let mut params: HashMap<String, String> = HashMap::new();
        for pair in query_text.split('&') {
            if let Some((key, value)) = pair.split_once('=') {
                params.insert(oauth::percent_decode(key), oauth::percent_decode(value));
            }
        }
        assert_eq!(
            params.get("response_type").map(String::as_str),
            Some("code")
        );
        assert_eq!(
            params.get("client_id").map(String::as_str),
            Some("Ov23liTestClient")
        );
        assert_eq!(
            params.get("code_challenge_method").map(String::as_str),
            Some("S256")
        );
        assert_eq!(
            params.get("scope").map(String::as_str),
            Some(SCOPES),
            "scope must be the official default set"
        );
        let challenge = params.get("code_challenge").cloned().unwrap_or_default();
        assert!(!challenge.is_empty());
        seen.lock().unwrap().challenge = challenge;
        let state = params.get("state").cloned().unwrap_or_default();
        let redirect = params.get("redirect_uri").cloned().unwrap_or_default();
        let port: u16 = redirect
            .strip_prefix("http://localhost:")
            .and_then(|rest| rest.strip_suffix("/callback"))
            .and_then(|port| port.parse().ok())
            .unwrap_or_else(|| panic!("redirect loopback: {redirect}"));
        std::thread::spawn(move || {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            let path = query.replace("STATE", &state);
            let request = format!(
                "GET /callback?{path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"
            );
            stream.write_all(request.as_bytes()).unwrap();
            let mut reply = String::new();
            let _ = stream.read_to_string(&mut reply);
        });
        Ok(())
    }

    #[test]
    fn extracts_oauth_client_from_binary() {
        let base = crate::temp_dir("github-client");
        let binary = base.join("github-mcp-server.exe");
        let mut bytes = vec![0u8; 64];
        bytes.extend_from_slice(
            b"-X github.com/github/github-mcp-server/v2/internal/buildinfo.OAuthClientID=Ov23liTestClient -X github.com/github/github-mcp-server/v2/internal/buildinfo.OAuthClientSecret=test-secret\0",
        );
        bytes.extend_from_slice(b"buildinfo.OAuthClientID\0");
        std::fs::write(&binary, &bytes).unwrap();
        assert_eq!(
            client_from_binary(&binary),
            Some(("Ov23liTestClient".to_owned(), "test-secret".to_owned()))
        );
        let empty = base.join("empty.exe");
        std::fs::write(&empty, b"rien").unwrap();
        assert_eq!(client_from_binary(&empty), None);
        assert_eq!(client_from_binary(&base.join("absent.exe")), None);
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn full_github_flow_refresh_and_disconnect() {
        let mock = Mock::start();
        let base = crate::temp_dir("github-flow");
        let seen = mock.seen.clone();
        let seen_open = mock.seen.clone();
        let open = move |url: &str| fake_browser(seen_open.clone(), "code=test-code&state=STATE", url);
        let login = connect_with(
            &base,
            "Ov23liTestClient",
            "test-secret",
            &mock.endpoints(),
            &open,
        )
        .unwrap();
        assert_eq!(login, "octocat");
        assert_eq!(super::login(&base), "octocat");
        assert!(token_ready(&base));
        let record = read_record(&base).unwrap();
        assert_eq!(record["access_token"], "ghu-first");
        assert_eq!(record["refresh_token"], "ghr-first");
        assert_eq!(record["oauth"], true);
        assert!(record["expires_at"].as_u64().unwrap() > now_secs());
        assert!(seen.lock().unwrap().exchange.is_some());
        let first_mark = token_mark(&base);
        let token_url = format!("{}/token", mock.base());

        // Jeton encore valable : aucun rafraîchissement.
        assert_eq!(access_token_at(&base, &token_url).unwrap(), "ghu-first");
        assert!(seen.lock().unwrap().refresh.is_none());

        // Jeton expiré : rafraîchissement, nouveaux jetons (le refresh token tourne).
        let mut expired = record.clone();
        expired["expires_at"] = json!(now_secs() - 10);
        write_record(&base, &expired).unwrap();
        assert!(token_ready(&base));
        assert_eq!(access_token_at(&base, &token_url).unwrap(), "ghu-second");
        let after = read_record(&base).unwrap();
        assert_eq!(after["access_token"], "ghu-second");
        assert_eq!(after["refresh_token"], "ghr-second");
        assert_eq!(after["login"], "octocat");
        assert_ne!(token_mark(&base), first_mark);
        assert!(seen.lock().unwrap().refresh.is_some());

        // Rafraîchissement refusé : jetons effacés, login gardé, page en « À reconnecter ».
        let mut expired = after.clone();
        expired["expires_at"] = json!(now_secs() - 10);
        write_record(&base, &expired).unwrap();
        seen.lock().unwrap().refresh_fails = true;
        let error = access_token_at(&base, &token_url).unwrap_err();
        assert!(
            error.starts_with("github refresh: bad_refresh_token"),
            "error: {error}"
        );
        assert!(!token_ready(&base));
        assert_eq!(super::login(&base), "octocat");
        let cleaned = read_record(&base).unwrap();
        assert!(cleaned.get("access_token").is_none());
        assert!(cleaned.get("refresh_token").is_none());

        // Déconnexion : fichier effacé.
        remove(&base);
        assert!(!base.join("github.json").exists());
        assert_eq!(super::login(&base), "");
        assert!(access_token_at(&base, &token_url)
            .unwrap_err()
            .contains("not connected"));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn token_ready_requires_a_usable_token() {
        let base = crate::temp_dir("github-ready");
        assert!(!token_ready(&base));
        let write = |record: Value| write_record(&base, &record).unwrap();
        let now = now_secs();
        write(json!({ "login": "octocat", "oauth": true }));
        assert!(!token_ready(&base));
        write(json!({ "login": "octocat", "oauth": true, "access_token": "a" }));
        assert!(token_ready(&base));
        write(json!({
            "login": "octocat", "oauth": true, "access_token": "a", "expires_at": now - 5
        }));
        assert!(!token_ready(&base));
        write(json!({
            "login": "octocat", "oauth": true, "access_token": "a",
            "expires_at": now - 5, "refresh_token": "r", "refresh_expires_at": now + 3600
        }));
        assert!(token_ready(&base));
        write(json!({
            "login": "octocat", "oauth": true, "refresh_token": "r",
            "refresh_expires_at": now - 5
        }));
        assert!(!token_ready(&base));
        write(json!({
            "login": "octocat", "oauth": true, "access_token": "a", "expires_at": now + 3600
        }));
        assert!(token_ready(&base));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn denied_authorization_and_missing_client() {
        let base = crate::temp_dir("github-denied");
        let seen = Arc::new(Mutex::new(Seen::default()));
        let open = move |url: &str| {
            fake_browser(
                seen.clone(),
                "error=access_denied&state=STATE",
                url,
            )
        };
        let endpoints = Endpoints {
            authorize: "https://github.com/login/oauth/authorize".to_owned(),
            token: "http://127.0.0.1:9/token".to_owned(),
            user: "http://127.0.0.1:9/user".to_owned(),
        };
        let error = connect_with(
            &base,
            "Ov23liTestClient",
            "test-secret",
            &endpoints,
            &open,
        )
        .unwrap_err();
        assert!(
            error.starts_with("github denied: access_denied"),
            "error: {error}"
        );
        assert!(!base.join("github.json").exists());

        // Sans client OAuth dans le binaire, la connexion est refusée.
        let fake = base.join("fake.exe");
        std::fs::write(&fake, b"pas de client").unwrap();
        let error = connect(&base, &fake, &|_| Ok(())).unwrap_err();
        assert!(error.starts_with("github sign in:"), "error: {error}");
        assert!(login(&base).is_empty());
        let _ = std::fs::remove_dir_all(base);
    }
}
