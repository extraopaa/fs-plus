//! Appairage éphémère. Le serveur HTTP local n'accepte que la signalisation WebRTC.
use qrcodegen::{QrCode, QrCodeEcc};
use serde_json::json;
use std::net::{IpAddr, UdpSocket};
use std::sync::{atomic::{AtomicU64, Ordering::SeqCst}, Mutex};
use std::time::{Duration, Instant};
use tiny_http::{Method, Response, Server};
use webview2_com::{CapturePreviewCompletedHandler, Microsoft::Web::WebView2::Win32::*};
use windows::Win32::{System::Com::{STATSTG, STATFLAG_NONAME, STREAM_SEEK_SET}, UI::Shell::SHCreateMemStream};

static GENERATION: AtomicU64 = AtomicU64::new(0);
static ANSWER: Mutex<Option<(u64,String)>> = Mutex::new(None);
const MOBILE: &str = include_str!("mobile.html");

fn start(offer: String, generation: u64) -> Option<String> {
    // Choisit l'interface par défaut sans émettre de datagramme.
    let route = UdpSocket::bind("0.0.0.0:0").ok()?;
    route.connect("192.0.2.1:9").ok()?;
    let IpAddr::V4(ip) = route.local_addr().ok()?.ip() else { return None };
    if !ip.is_private() { return None; }
    let server = Server::http((ip,0)).ok()?;
    let addr = server.server_addr().to_ip()?;
    let mut random = [0u8; 24];
    getrandom::fill(&mut random).ok()?;
    let key: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let url = format!("http://{addr}/#{key}");
    let qr = QrCode::encode_text(&url, QrCodeEcc::Medium).ok()?;
    let size = qr.size();
    let mut cells = String::new();
    for y in 0..size {
        for x in 0..size { cells.push(if qr.get_module(x,y) {'1'} else {'0'}); }
    }
    std::thread::spawn(move || {
        let until = Instant::now() + Duration::from_secs(120);
        while GENERATION.load(SeqCst) == generation && Instant::now() < until {
            let Ok(request) = server.recv_timeout(Duration::from_millis(150)) else {break};
            let Some(mut req) = request else {continue};
            let header = |name: &str, value: &str| req.headers().iter().any(|h|
                h.field.as_str().as_str().eq_ignore_ascii_case(name) && h.value.as_str() == value);
            let local = matches!(req.remote_addr().map(|a| a.ip()), Some(IpAddr::V4(v)) if v.is_private());
            let mut answer = None;
            let (code, mime, body) = if !local || !header("Host", &addr.to_string()) {
                (403, "text/plain", "")
            } else if req.method() == &Method::Get && req.url() == "/" {
                (200,"text/html; charset=utf-8", MOBILE)
            } else if !header("X-FS-Pair", &key) {
                (403,"text/plain","")
            } else if req.method() == &Method::Get && req.url() == "/offer" {
                (200,"text/plain",offer.as_str())
            } else if req.method() == &Method::Post && req.url() == "/answer"
                && header("Origin",&format!("http://{addr}")) && matches!(req.body_length(), Some(1..=16384)) {
                let mut sdp = String::new();
                if std::io::Read::read_to_string(req.as_reader(), &mut sdp).is_ok()
                    && sdp.starts_with("v=0") && sdp.contains("a=fingerprint:sha-256 ") {
                    answer = Some(sdp);
                    (200,"text/plain","OK")
                } else { (400,"text/plain","") }
            } else { (404,"text/plain","") };
            let mut reply = Response::from_string(body).with_status_code(code);
            for (name,value) in [("Content-Type",mime),("Cache-Control","no-store"),("Referrer-Policy","no-referrer"),
                ("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'")] {
                if let Ok(h) = tiny_http::Header::from_bytes(name,value) {reply.add_header(h);}
            }
            let _ = req.respond(reply);
            if let Some(value) = answer {
                if let Ok(mut a) = ANSWER.lock() {
                    if generation == GENERATION.load(SeqCst) && Instant::now() < until { *a = Some((generation,value)); }
                }
                break;
            }
        }
    });
    Some(json!({"size":size,"cells":cells,"addr":addr.to_string()}).to_string())
}

static APPROVED: Mutex<Option<(u64,Instant)>> = Mutex::new(None);
pub fn active() -> bool {
    APPROVED.lock().is_ok_and(|a| a.is_some_and(|(id,until)|
        id == GENERATION.load(SeqCst) && Instant::now() < until))
}
pub fn stop() { GENERATION.fetch_add(1,SeqCst); }
pub fn receive(value: &str, view: &ICoreWebView2, window: windows::Win32::Foundation::HWND) {
    match value {
        "stop" => stop(),
        "poll" => {
            let answer = ANSWER.lock().ok().and_then(|mut a| a.take());
            if let Some((id,sdp)) = answer {
                if id == GENERATION.load(SeqCst) { crate::window::send("remote",&json!({"answer":sdp}).to_string()); }
            }
        }
        "frame" => {
            if active() { let _ = unsafe { preview(view) }; }
        }
        _ if (value.starts_with("confirm:") || value.starts_with("viewing:")) && value.len() == 16 && value[8..].bytes().all(|b| b.is_ascii_hexdigit()) => {
            use windows::Win32::UI::WindowsAndMessaging::*;
            if matches!(crate::control::status(), "ready" | "asking") {
                crate::window::send("remote",r#"{"busy":true}"#);
                return;
            }
            let id = GENERATION.load(SeqCst);
            let access = if value.starts_with("viewing:") {
                "Lecture seule des conversations et de la fenêtre FranceStudent."
            } else {
                "Lecture et contrôle de FranceStudent, y compris les conversations, les outils et les actions du compte."
            };
            let text = windows::core::HSTRING::from(format!("Le téléphone affiche-t-il le code {} ?\n\n{access}\nAutoriser cet accès pendant 30 minutes ?\n\nRefusez si ce téléphone n’est pas le vôtre.", &value[8..]));
            let yes = unsafe { MessageBoxW(Some(window), &text, windows::core::w!("FS Plus · Télécommande"), MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING) } == IDYES;
            if id != GENERATION.load(SeqCst) { return; }
            if yes {
                if let Ok(mut a) = APPROVED.lock() {
                    *a = Some((id,Instant::now()+Duration::from_secs(1800)));
                }
            }
            crate::window::send("remote",&json!({"approved":yes}).to_string());
        }
        _ if value.starts_with("start:v=0") && value.len() < 16384 => {
            if matches!(crate::control::status(), "ready" | "asking") {
                crate::window::send("remote",r#"{"busy":true}"#);
                return;
            }
            let id = GENERATION.fetch_add(1,SeqCst)+1;
            let data = start(value[6..].to_string(), id);
            crate::window::send("remote",data.as_deref().unwrap_or(r#"{"error":true}"#));
        }
        _ => {}
    }
}

// Capture de la WebView principale uniquement, sans capture du bureau Windows.
unsafe fn preview(view: &ICoreWebView2) -> windows::core::Result<()> {
    let Some(stream) = SHCreateMemStream(None) else {return Ok(())};
    let copy = stream.clone();
    let id = GENERATION.load(SeqCst);
    let callback = CapturePreviewCompletedHandler::create(Box::new(move |result| {
        result?;
        if GENERATION.load(SeqCst) != id {return Ok(())}
        let mut info = STATSTG::default();
        copy.Stat(&mut info, STATFLAG_NONAME)?;
        if info.cbSize > 4_000_000 { return Ok(()) }
        let mut bytes = vec![0u8; info.cbSize as usize];
        copy.Seek(0, STREAM_SEEK_SET, None)?;
        let mut read = 0;
        copy.Read(bytes.as_mut_ptr().cast(),bytes.len() as u32,Some(&mut read)).ok()?;
        crate::window::send("remote-frame",&crate::live::base64(&bytes[..read as usize]));
        Ok(())
    }));
    view.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_JPEG,&stream,&callback)
}
