//! Runs the FFmpeg that is installed on this computer, if there is one. Creative Director doesn't ship FFmpeg.
use crate::{Cancel, Progress, Res};
use std::{
    io::{BufRead, BufReader, Read},
    process::{Command, Stdio},
    sync::OnceLock,
};

pub fn command(name: &str) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(name);
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); } // no console window
    // Apps opened from the Mac Finder don't see Homebrew's folder
    #[cfg(target_os = "macos")]
    { let p = std::env::var("PATH").unwrap_or_default(); c.env("PATH", format!("{p}:/opt/homebrew/bin:/usr/local/bin")); }
    c
}
pub fn available() -> bool {
    static OK: OnceLock<bool> = OnceLock::new();
    *OK.get_or_init(|| command("ffmpeg").arg("-version").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success()))
}
pub fn duration(path: &str) -> f64 {
    command("ffprobe").args(["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]).stdin(Stdio::null()).output().ok()
        .and_then(|o| String::from_utf8_lossy(&o.stdout).trim().parse().ok()).unwrap_or(0.0)
}

/// How many channels the first sound track has; 0 when there is none.
pub fn channels(path: &str) -> u32 {
    command("ffprobe").args(["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels", "-of", "csv=p=0", path]).stdin(Stdio::null()).output().ok()
        .and_then(|o| String::from_utf8_lossy(&o.stdout).trim().trim_end_matches(',').parse().ok()).unwrap_or(0)
}

/// Make an editable copy. `height` > 0 makes a smaller, quick-to-scrub working copy.
pub fn convert(path: &str, audio_only: bool, height: u32, out: &str, cancel: &Cancel, progress: &Progress) -> Res<()> {
    let total = duration(path).max(0.001);
    let mut c = command("ffmpeg");
    c.args(["-nostdin", "-y", "-v", "error", "-progress", "pipe:1", "-i", path]);
    if audio_only { c.args(["-vn", "-c:a", "aac", "-b:a", "192k"]); } else {
        let vf = if height > 0 { format!("scale=-2:'min({height},trunc(ih/2)*2)'") } else { "scale=trunc(iw/2)*2:trunc(ih/2)*2".into() };
        c.args(["-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", if height > 0 { "23" } else { "18" }, "-pix_fmt", "yuv420p", "-g", if height > 0 { "15" } else { "60" }, "-vf", &vf, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"]);
    }
    let mut child = c.arg(out).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    let mut err = child.stderr.take().ok_or("no log")?;
    let log = std::thread::spawn(move || { let mut s = String::new(); let _ = err.read_to_string(&mut s); s });
    for line in BufReader::new(child.stdout.take().ok_or("no output")?).lines().map_while(Result::ok) {
        if cancel.hit() { let _ = child.kill(); let _ = child.wait(); let _ = std::fs::remove_file(out); return Err("cancelled".into()); }
        if let Some(us) = line.strip_prefix("out_time_us=").and_then(|v| v.parse::<f64>().ok()) { progress((us / 1e6 / total).clamp(0.0, 1.0)); }
    }
    let ok = child.wait().map_err(|e| e.to_string())?.success();
    let log = log.join().unwrap_or_default();
    if ok { Ok(()) } else { let _ = std::fs::remove_file(out); Err(log.lines().last().unwrap_or("The file is damaged or in a format FFmpeg can't read.").to_string()) }
}
