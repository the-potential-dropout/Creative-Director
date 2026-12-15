//! Creative Director's native engine.
//!   cd-engine serve             heavy work for the desktop app (JSON lines on standard input/output)
//!   cd-engine mcp               MCP server, so AI apps can use Creative Director
//!   cd-engine tools             list what can be done
//!   cd-engine call <tool> JSON  do it, from a terminal or a script
mod audio;
mod control;
mod ffmpeg;

use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, Write},
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex},
};

pub type Res<T> = Result<T, String>;
pub type Progress<'a> = dyn Fn(f64) + Sync + 'a;
#[derive(Clone, Default)]
pub struct Cancel(Arc<AtomicBool>);
impl Cancel { pub fn hit(&self) -> bool { self.0.load(Ordering::Relaxed) } }

fn job(m: &Value, cancel: &Cancel, progress: &Progress) -> Res<Value> {
    let s = |k: &str| m[k].as_str().map(str::to_owned).ok_or(format!("Missing {k}"));
    match m["op"].as_str().unwrap_or("") {
        "info" => Ok(json!({ "ffmpeg": ffmpeg::available(), "threads": rayon::current_num_threads(), "version": env!("CARGO_PKG_VERSION") })),
        "envelope" => match audio::envelope(&s("path")?, cancel)? {
            None => Ok(Value::Null),
            Some(e) => { audio::write_envelope(&e, &s("out")?)?; Ok(json!({ "rate": 100, "n": e.0.len(), "dur": e.2 })) }
        },
        "mix" => { let x: audio::Mix = serde_json::from_value(m["mix"].clone()).map_err(|e| e.to_string())?; Ok(json!(audio::mix(&x, cancel, progress)?)) }
        "convert" => { ffmpeg::convert(&s("path")?, m["audio"] == true, m["height"].as_u64().unwrap_or(0) as u32, &s("out")?, cancel, progress)?; Ok(json!(true)) }
        o => Err(format!("Unknown job {o}")),
    }
}

fn serve() {
    let out = Arc::new(Mutex::new(std::io::stdout()));
    let live: Arc<Mutex<HashMap<u64, Cancel>>> = Default::default();
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let Ok(m) = serde_json::from_str::<Value>(&line) else { continue };
        let id = m["id"].as_u64().unwrap_or(0);
        if m["op"] == "cancel" { if let Some(c) = live.lock().unwrap().get(&id) { c.0.store(true, Ordering::Relaxed); } continue; }
        let (out, live2, c) = (out.clone(), live.clone(), Cancel::default());
        live.lock().unwrap().insert(id, c.clone());
        std::thread::spawn(move || {
            let say = |v: Value| { let mut o = out.lock().unwrap(); let _ = writeln!(o, "{v}"); let _ = o.flush(); };
            let last = Mutex::new(-1.0);
            let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| job(&m, &c, &|p| { let mut l = last.lock().unwrap(); if p - *l > 0.01 { *l = p; say(json!({ "id": id, "progress": p })); } }))).unwrap_or_else(|_| Err("The engine hit a problem with this file.".into()));
            live2.lock().unwrap().remove(&id);
            say(match r { Ok(v) => json!({ "id": id, "ok": v }), Err(e) => json!({ "id": id, "error": e }) });
        });
    }
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let code = match a.first().map(String::as_str) {
        Some("serve") => { serve(); 0 }
        Some("mcp") => { control::mcp(); 0 }
        Some("tools") => control::cli_tools(),
        Some("call") if a.len() > 1 => control::cli_call(&a[1], a.get(2).map(String::as_str)),
        _ => { println!("Creative Director engine {}\n\n  mcp                 MCP server for AI apps (Claude, Codex, Gemini and others)\n  tools               list the available tools\n  call <tool> [JSON]  run one tool, for example: call get_state\n                      use - instead of JSON to read it from standard input", env!("CARGO_PKG_VERSION")); 0 }
    };
    std::process::exit(code);
}
