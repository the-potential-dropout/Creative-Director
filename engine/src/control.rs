//! Lets AI tools and scripts drive the running app: an MCP server on standard input/output, and a command line.
//! Both talk to the desktop app over this computer's loopback address, using the private key the app wrote for this user.
use crate::Res;
use serde_json::{json, Value};
use std::{
    io::{BufRead, Read, Write},
    net::TcpStream,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const INSTRUCTIONS: &str = "Creative Director is a video editor, animation, font, 3D and maths studio running on this computer. Start with get_state. Use look_at_media to see footage before choosing parts of it, add things with the add_ and import_ tools, and call preview often to look at your work and fix what is wrong. Call help for the maths and diagram language, and list_options for valid looks, transitions, fonts and formats. Files are given as full paths on this computer. Save with save_project and finish with export_video.";

fn dir() -> PathBuf { PathBuf::from(std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default()).join(".creative-director") }
fn settings() -> Res<Value> {
    let p = std::env::var_os("CREATIVE_DIRECTOR_CONTROL").map(PathBuf::from).unwrap_or_else(|| dir().join("control.json"));
    let t = std::fs::read_to_string(p).map_err(|_| "AI control is off. Open the Creative Director desktop app, press AI, and turn on \"Let AI apps control Creative Director\".".to_string())?;
    serde_json::from_str(&t).map_err(|e| e.to_string())
}
fn http(method: &str, path: &str, body: Option<&Value>) -> Res<Value> {
    let s = settings()?;
    let port = s["port"].as_u64().ok_or("The control file is damaged. Turn AI control off and on again in the app.")? as u16;
    let mut t = TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(800)).map_err(|_| "closed".to_string())?;
    let b = body.map(|v| v.to_string()).unwrap_or_default();
    write!(t, "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{b}", s["token"].as_str().unwrap_or(""), b.len()).map_err(|e| e.to_string())?;
    let mut raw = Vec::new();
    t.read_to_end(&mut raw).map_err(|e| e.to_string())?;
    let cut = raw.windows(4).position(|w| w == b"\r\n\r\n").ok_or("The app closed the connection.")?;
    let head = String::from_utf8_lossy(&raw[..cut]);
    let v: Value = serde_json::from_slice(&raw[cut + 4..]).map_err(|_| format!("Unexpected answer from the app: {}", head.lines().next().unwrap_or("")))?;
    if head.split_whitespace().nth(1) == Some("200") { Ok(v) } else { Err(v["error"].as_str().unwrap_or("The app refused the request.").to_string()) }
}
/// Talk to the app, opening it first if it isn't running.
fn ask(method: &str, path: &str, body: Option<&Value>) -> Res<Value> {
    match http(method, path, body) {
        Err(e) if e == "closed" => {
            let s = settings()?;
            let exe = s["exe"].as_str().filter(|e| !e.is_empty()).ok_or("Creative Director isn't open. Open the desktop app and try again.")?;
            let args: Vec<&str> = s["args"].as_array().map(|a| a.iter().filter_map(|v| v.as_str()).collect()).unwrap_or_default();
            let mut c = std::process::Command::new(exe);
            c.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
            c.env_remove("ELECTRON_RUN_AS_NODE");
            keep_pipes_private();
            c.spawn().map_err(|_| "Creative Director isn't open and could not be started.".to_string())?;
            let t0 = Instant::now();
            loop {
                std::thread::sleep(Duration::from_millis(500));
                match http("GET", "/v1/ready", None) { Ok(_) => return http(method, path, body), Err(e) if t0.elapsed() > Duration::from_secs(40) => return Err(if e == "closed" { "Creative Director did not start in time.".into() } else { e }), _ => {} }
            }
        }
        r => r,
    }
}
/// Windows hands every inheritable handle to a new program. Without this, the app we open would hold on to our output pipe
/// and whoever called us would wait for it until the app was closed.
fn keep_pipes_private() {
    #[cfg(windows)]
    {
        use std::os::windows::io::{AsRawHandle, RawHandle};
        extern "system" { fn SetHandleInformation(h: RawHandle, mask: u32, flags: u32) -> i32; }
        for h in [std::io::stdin().as_raw_handle(), std::io::stdout().as_raw_handle(), std::io::stderr().as_raw_handle()] {
            // SAFETY: these are this process's own standard handles; clearing the inherit flag (1) has no other effect.
            unsafe { SetHandleInformation(h, 1, 0); }
        }
    }
}
fn tools() -> Res<Value> {
    match http("GET", "/v1/tools", None) {
        Ok(v) => Ok(v["tools"].clone()),
        // the app keeps a copy of its tool list, so AI apps can list them before it is open
        Err(e) => std::fs::read_to_string(dir().join("tools.json")).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).map(|v| v["tools"].clone()).ok_or(e),
    }
}

pub fn mcp() {
    let out = Arc::new(Mutex::new(std::io::stdout()));
    let send = |out: &Mutex<std::io::Stdout>, v: Value| { let mut o = out.lock().unwrap(); let _ = writeln!(o, "{v}"); let _ = o.flush(); };
    let mut jobs = vec![];
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        if line.trim().is_empty() { continue; }
        let Ok(m) = serde_json::from_str::<Value>(&line) else { send(&out, json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": "Invalid JSON"}})); continue };
        let Some(id) = m.get("id").cloned() else { continue }; // a notification
        let ok = |r: Value| json!({"jsonrpc": "2.0", "id": id, "result": r});
        match m["method"].as_str().unwrap_or("") {
            "initialize" => send(&out, ok(json!({ "protocolVersion": m["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"), "capabilities": {"tools": {}}, "serverInfo": {"name": "creative-director", "title": "Creative Director", "version": env!("CARGO_PKG_VERSION")}, "instructions": INSTRUCTIONS }))),
            "ping" => send(&out, ok(json!({}))),
            "tools/list" => send(&out, match tools() { Ok(t) => ok(json!({"tools": t})), Err(e) => json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32000, "message": e}}) }),
            "resources/list" => send(&out, ok(json!({"resources": []}))),
            "prompts/list" => send(&out, ok(json!({"prompts": []}))),
            "tools/call" => {
                let (out, p) = (out.clone(), m["params"].clone());
                jobs.push(std::thread::spawn(move || {
                    let r = ask("POST", "/v1/call", Some(&json!({"name": p["name"], "arguments": p["arguments"]}))).unwrap_or_else(|e| json!({"content": [{"type": "text", "text": e}], "isError": true}));
                    let mut o = out.lock().unwrap();
                    let _ = writeln!(o, "{}", json!({"jsonrpc": "2.0", "id": id, "result": r}));
                    let _ = o.flush();
                }));
            }
            _ => send(&out, json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": "Method not found"}})),
        }
    }
    for j in jobs { let _ = j.join(); }
}

pub fn cli_tools() -> i32 {
    match tools() {
        Ok(Value::Array(a)) => { for t in a { println!("{}\n    {}", t["name"].as_str().unwrap_or(""), t["description"].as_str().unwrap_or("")); } 0 }
        Ok(_) => 0,
        Err(e) => { eprintln!("{e}"); 1 }
    }
}
/// `call <tool> [json | -]` prints the answer. Pictures are written to the temp folder and their path printed.
pub fn cli_call(name: &str, args: Option<&str>) -> i32 {
    let text = match args { Some("-") => { let mut s = String::new(); let _ = std::io::stdin().read_to_string(&mut s); s } Some(a) => a.to_string(), None => "{}".into() };
    let Ok(a) = serde_json::from_str::<Value>(&text) else { eprintln!("The options must be JSON, for example '{{\"at\": 2}}'. Use - to read them from standard input."); return 2 };
    match ask("POST", "/v1/call", Some(&json!({"name": name, "arguments": a}))) {
        Err(e) => { eprintln!("{e}"); 1 }
        Ok(r) => {
            for (i, c) in r["content"].as_array().into_iter().flatten().enumerate() {
                if c["type"] == "image" {
                    let ext = if c["mimeType"] == "image/png" { "png" } else { "jpg" };
                    let f = std::env::temp_dir().join(format!("creative-director-{}-{i}.{ext}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)));
                    if let Some(b) = unbase64(c["data"].as_str().unwrap_or("")) { if std::fs::write(&f, b).is_ok() { println!("{}", f.display()); } }
                } else { println!("{}", c["text"].as_str().unwrap_or("")); }
            }
            i32::from(r["isError"] == true)
        }
    }
}
fn unbase64(s: &str) -> Option<Vec<u8>> {
    let (mut out, mut acc, mut bits) = (Vec::with_capacity(s.len() * 3 / 4), 0u32, 0);
    for b in s.bytes() {
        let v = match b { b'A'..=b'Z' => b - b'A', b'a'..=b'z' => b - b'a' + 26, b'0'..=b'9' => b - b'0' + 52, b'+' => 62, b'/' => 63, b'=' => break, _ => return None };
        acc = acc << 6 | v as u32;
        bits += 6;
        if bits >= 8 { bits -= 8; out.push((acc >> bits) as u8); acc &= (1 << bits) - 1; }
    }
    Some(out)
}
#[cfg(test)]
mod tests { #[test] fn base64() { assert_eq!(super::unbase64("SGVsbG8=").unwrap(), b"Hello"); assert!(super::unbase64("a b").is_none()); } }
