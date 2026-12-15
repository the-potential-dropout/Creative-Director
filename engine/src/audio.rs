//! Sound: streaming decode, loudness envelopes, pitch-keeping time-stretch and the export mixer.
//! Files are read as a stream, so an hour-long recording never has to fit in memory.
use crate::{ffmpeg, Cancel, Progress, Res};
use rayon::prelude::*;
use std::{
    collections::BTreeMap,
    fs::File,
    io::{BufWriter, Read, Write},
    path::Path,
    process::Stdio,
    sync::Mutex,
};
use symphonia::core::{
    audio::SampleBuffer, codecs::{DecoderOptions, CODEC_TYPE_AAC, CODEC_TYPE_NULL}, errors::Error as SymErr, formats::FormatOptions, io::MediaSourceStream, meta::MetadataOptions, probe::Hint,
};

pub const SR: usize = 48_000;
const ENV_RATE: usize = 100;

/// Feed every stereo sample pair at 48 kHz to `sink(index, left, right)`. Returning false stops early.
/// Ok(false) means the file has no sound.
fn decode(path: &str, cancel: &Cancel, sink: &mut dyn FnMut(usize, f32, f32) -> bool) -> Res<bool> {
    if ffmpeg::available() {
        match decode_ffmpeg(path, cancel, sink) {
            Ok(v) => return Ok(v),
            Err(e) if cancel.hit() => return Err(e),
            Err(_) => {}
        }
    }
    decode_native(path, cancel, sink)
}

fn decode_ffmpeg(path: &str, cancel: &Cancel, sink: &mut dyn FnMut(usize, f32, f32) -> bool) -> Res<bool> {
    let ch = ffmpeg::channels(path);
    if ch == 0 { return Ok(false); }
    // one-channel recordings are copied to both sides here: FFmpeg would also make them quieter
    let (out_ch, bytes) = if ch == 1 { ("1", 4) } else { ("2", 8) };
    let mut child = ffmpeg::command("ffmpeg")
        .args(["-nostdin", "-v", "error", "-i", path, "-map", "0:a:0?", "-vn", "-ac", out_ch, "-ar", "48000", "-af", "aresample=async=1:first_pts=0", "-f", "f32le", "pipe:1"])
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
    let mut out = child.stdout.take().ok_or("no output")?;
    let (mut buf, mut have, mut n) = (vec![0u8; 1 << 16], 0usize, 0usize);
    loop {
        if cancel.hit() { let _ = child.kill(); let _ = child.wait(); return Err("cancelled".into()); }
        let k = out.read(&mut buf[have..]).map_err(|e| e.to_string())?;
        if k == 0 { break; }
        have += k;
        let whole = have / bytes * bytes;
        for c in buf[..whole].chunks_exact(bytes) {
            let l = f32::from_le_bytes([c[0], c[1], c[2], c[3]]);
            let r = if bytes == 8 { f32::from_le_bytes([c[4], c[5], c[6], c[7]]) } else { l };
            if !sink(n, l, r) { let _ = child.kill(); let _ = child.wait(); return Ok(true); }
            n += 1;
        }
        buf.copy_within(whole..have, 0);
        have -= whole;
    }
    let st = child.wait().map_err(|e| e.to_string())?;
    if n == 0 && !st.success() { return Err("FFmpeg could not read the sound".into()); }
    Ok(n > 0)
}

/// Built-in decoder for when FFmpeg isn't installed: AAC, MP3, FLAC, Vorbis, ALAC and WAV in the usual containers.
fn decode_native(path: &str, cancel: &Cancel, sink: &mut dyn FnMut(usize, f32, f32) -> bool) -> Res<bool> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut hint = Hint::new();
    if let Some(x) = Path::new(path).extension().and_then(|x| x.to_str()) { hint.with_extension(x); }
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut fmt = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions { enable_gapless: true, ..Default::default() }, &MetadataOptions::default())
        .map_err(|e| e.to_string())?.format;
    let Some(track) = fmt.tracks().iter().find(|t| t.codec_params.codec != CODEC_TYPE_NULL && t.codec_params.sample_rate.is_some()) else { return Err("No sound that the built-in decoder understands".into()) };
    let (id, params) = (track.id, track.codec_params.clone());
    let mut dec = symphonia::default::get_codecs().make(&params, &DecoderOptions::default()).map_err(|e| e.to_string())?;
    // AAC encoders add a short run-in that players skip
    let mut skip = if params.codec == CODEC_TYPE_AAC && params.delay.unwrap_or(0) == 0 { 1024 } else { 0 };
    let (mut n, mut pos, mut prev, mut sb, mut spec_rate) = (0usize, 0f64, (0f32, 0f32), None::<SampleBuffer<f32>>, 0u32);
    loop {
        if cancel.hit() { return Err("cancelled".into()); }
        let packet = match fmt.next_packet() { Ok(p) => p, Err(SymErr::IoError(_)) | Err(SymErr::ResetRequired) => break, Err(e) => return Err(e.to_string()) };
        if packet.track_id() != id { continue; }
        let a = match dec.decode(&packet) { Ok(a) => a, Err(SymErr::DecodeError(_)) => continue, Err(SymErr::IoError(_)) => break, Err(e) => return Err(e.to_string()) };
        let spec = *a.spec();
        if sb.is_none() || spec_rate != spec.rate || sb.as_ref().is_some_and(|s| s.capacity() < a.capacity() * spec.channels.count()) { sb = Some(SampleBuffer::new(a.capacity() as u64, spec)); spec_rate = spec.rate; }
        let s = sb.as_mut().unwrap();
        s.copy_interleaved_ref(a);
        let ch = spec.channels.count().max(1);
        let step = spec.rate as f64 / SR as f64;
        for f in s.samples().chunks_exact(ch) {
            if skip > 0 { skip -= 1; continue; }
            let cur = (f[0], f[if ch > 1 { 1 } else { 0 }]);
            // linear resampling to 48 kHz: `pos` counts down to the next output sample
            while pos < 1.0 {
                let t = pos as f32;
                if !sink(n, prev.0 + (cur.0 - prev.0) * t, prev.1 + (cur.1 - prev.1) * t) { return Ok(true); }
                n += 1;
                pos += step;
            }
            pos -= 1.0;
            prev = cur;
        }
    }
    Ok(n > 0)
}

/// Loudness over time, 100 values a second. Returns (rms, peak, seconds), or None when the file is silent or has no sound track.
pub fn envelope(path: &str, cancel: &Cancel) -> Res<Option<(Vec<f32>, Vec<f32>, f64)>> {
    let hop = SR / ENV_RATE;
    let (mut rms, mut peak, mut sum, mut top, mut k, mut n) = (vec![], vec![], 0f32, 0f32, 0usize, 0usize);
    let any = decode(path, cancel, &mut |_, l, r| {
        sum += (l * l + r * r) * 0.5;
        top = top.max(l.abs()).max(r.abs());
        k += 1;
        n += 1;
        if k == hop { rms.push((sum / hop as f32).sqrt()); peak.push(top); sum = 0.0; top = 0.0; k = 0; }
        true
    })?;
    Ok(any.then(|| (rms, peak, n as f64 / SR as f64)))
}
pub fn write_envelope(env: &(Vec<f32>, Vec<f32>, f64), out: &str) -> Res<()> {
    let mut w = BufWriter::new(File::create(out).map_err(|e| e.to_string())?);
    for v in env.0.iter().chain(env.1.iter()) { w.write_all(&v.to_le_bytes()).map_err(|e| e.to_string())?; }
    w.flush().map_err(|e| e.to_string())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Part { pub path: String, pub start: f64, pub len: f64, /** position in the file at evenly spaced moments of the clip */ pub map: Vec<f64>, pub keep_pitch: bool, pub gain: Vec<f32> }
#[derive(serde::Deserialize)]
pub struct Music { pub path: String, pub gain: Vec<f32> }
#[derive(serde::Deserialize)]
pub struct Mix { pub duration: f64, pub parts: Vec<Part>, pub music: Option<Music>, pub out: String }

fn at<T: Copy + Into<f64>>(a: &[T], u: f64) -> f64 {
    if a.is_empty() { return 0.0; }
    let p = u.clamp(0.0, 1.0) * (a.len() - 1) as f64;
    let i = p as usize;
    if i + 1 >= a.len() { return a[a.len() - 1].into(); }
    let (x, y): (f64, f64) = (a[i].into(), a[i + 1].into());
    x + (y - x) * (p - i as f64)
}

struct Clip { from: usize, l: Vec<f32>, r: Vec<f32> }
impl Clip {
    fn get(&self, i: i64) -> Option<(f32, f32)> { let k = i - self.from as i64; if k < 0 { None } else { Some((*self.l.get(k as usize)?, self.r[k as usize])) } }
    fn mono(&self, i: i64) -> f32 { let k = i - self.from as i64; if k < 0 { 0.0 } else { self.l.get(k as usize).copied().unwrap_or(0.0) } }
}

/// Render one clip's sound. Constant speed is copied straight across; otherwise overlap-add keeps the voice natural.
fn place(c: &Clip, p: &Part) -> (Vec<f32>, Vec<f32>) {
    let n = (p.len * SR as f64).ceil() as usize;
    let (mut ol, mut or) = (vec![0f32; n], vec![0f32; n]);
    let map = |t: f64| at(&p.map, t / p.len) * SR as f64;
    let steady = (0..=4).all(|i| { let t = p.len * i as f64 / 4.0; ((map(t) - map(0.0)) / SR as f64 - t).abs() < 0.002 });
    if steady || !p.keep_pitch {
        for i in 0..n {
            let q = if steady { map(0.0) + i as f64 } else { map(i as f64 / SR as f64) };
            let (a, f) = (q.floor(), (q - q.floor()) as f32);
            if let (Some(x), Some(y)) = (c.get(a as i64), c.get(a as i64 + 1)) { ol[i] = x.0 + (y.0 - x.0) * f; or[i] = x.1 + (y.1 - x.1) * f; }
        }
        return (ol, or);
    }
    let frame = ((SR as f64 * 0.046) as usize) & !1;
    let (hop, seek) = (frame / 2, (SR as f64 * 0.012) as i64);
    let win: Vec<f32> = (0..frame).map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / frame as f32).cos()).collect();
    let (mut prev, mut o) = (None::<i64>, 0usize);
    while o < n {
        let mut s = map((o as f64 / SR as f64).min(p.len)).round() as i64;
        if let Some(pv) = prev {
            let want = pv + hop as i64;
            let (mut best, mut bp) = (f32::NEG_INFINITY, s);
            let mut d = -seek;
            while d <= seek {
                let q = s + d;
                if q >= 0 {
                    let (mut dot, mut en) = (0f32, 1e-9f32);
                    let mut k = 0;
                    while k < hop as i64 { let b = c.mono(q + k); dot += c.mono(want + k) * b; en += b * b; k += 6; }
                    let score = dot / en.sqrt();
                    if score > best { best = score; bp = q; }
                }
                d += 4;
            }
            s = bp;
        }
        for k in 0..frame {
            if o + k >= n { break; }
            if let Some(v) = c.get(s + k as i64) { let g = if o == 0 && k < hop { 1.0 } else { win[k] }; ol[o + k] += v.0 * g; or[o + k] += v.1 * g; }
        }
        prev = Some(s);
        o += hop;
    }
    (ol, or)
}

/// Mix the whole video's sound to a raw file (left channel, then right, 32-bit floats). Ok(false) when nothing has sound.
pub fn mix(m: &Mix, cancel: &Cancel, progress: &Progress) -> Res<bool> {
    let n = (m.duration * SR as f64).ceil() as usize;
    let mut by: BTreeMap<&str, Vec<&Part>> = BTreeMap::new();
    for p in &m.parts { by.entry(&p.path).or_default().push(p); }
    let total = by.len() + 1;
    let (bus, any, done) = (Mutex::new((vec![0f32; n], vec![0f32; n])), Mutex::new(false), Mutex::new(0usize));
    by.par_iter().try_for_each(|(path, parts)| -> Res<()> {
        // only the stretch of the file that the clips use is kept
        let lo = parts.iter().flat_map(|p| p.map.iter()).fold(f64::MAX, |a, &b| a.min(b)).max(0.0);
        let hi = parts.iter().flat_map(|p| p.map.iter()).fold(0.0, |a: f64, &b| a.max(b));
        let (from, to) = (((lo - 0.1).max(0.0) * SR as f64) as usize, ((hi + 0.2) * SR as f64) as usize);
        let mut c = Clip { from, l: vec![], r: vec![] };
        let has = decode(path, cancel, &mut |i, l, r| { if i >= from { c.l.push(l); c.r.push(r); } i < to })?;
        if has && !c.l.is_empty() {
            parts.par_iter().for_each(|p| {
                let (l, r) = place(&c, p);
                let (o, len) = ((p.start * SR as f64).round() as i64, l.len());
                let mut b = bus.lock().unwrap();
                for i in 0..len {
                    let k = o + i as i64;
                    if k < 0 || k as usize >= n { continue; }
                    let g = at(&p.gain, i as f64 / len as f64) as f32 * (i as f32 / 96.0).min((len - i) as f32 / 96.0).min(1.0);
                    b.0[k as usize] += l[i] * g;
                    b.1[k as usize] += r[i] * g;
                }
            });
            *any.lock().unwrap() = true;
        }
        let mut d = done.lock().unwrap();
        *d += 1;
        progress(*d as f64 / total as f64);
        Ok(())
    })?;
    let (mut l, mut r) = bus.into_inner().unwrap();
    let mut any = any.into_inner().unwrap();
    if let Some(mu) = &m.music {
        let mut c = (vec![], vec![]);
        if decode(&mu.path, cancel, &mut |i, a, b| { c.0.push(a); c.1.push(b); i + 1 < n })? && !c.0.is_empty() {
            any = true;
            let len = c.0.len();
            for i in 0..n { let g = at(&mu.gain, i as f64 / n as f64) as f32; l[i] += c.0[i % len] * g; r[i] += c.1[i % len] * g; }
        }
    }
    if !any { return Ok(false); }
    let soft = |v: f32| if v.abs() > 0.9 { v.signum() * (0.9 + 0.1 * ((v.abs() - 0.9) * 10.0).tanh()) } else { v };
    let mut w = BufWriter::new(File::create(&m.out).map_err(|e| e.to_string())?);
    for v in l.iter().chain(r.iter()) { w.write_all(&soft(*v).to_le_bytes()).map_err(|e| e.to_string())?; }
    w.flush().map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sine(secs: f64, hz: f64) -> Clip { let v: Vec<f32> = (0..(secs * SR as f64) as usize).map(|i| (std::f64::consts::TAU * hz * i as f64 / SR as f64).sin() as f32 * 0.5).collect(); Clip { from: 0, l: v.clone(), r: v } }
    fn part(len: f64, end: f64, keep: bool) -> Part { Part { path: String::new(), start: 0.0, len, map: vec![0.0, end], keep_pitch: keep, gain: vec![1.0] } }
    fn pitch(v: &[f32]) -> f64 { let m = &v[SR / 2..SR * 3 / 2]; m.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count() as f64 }
    #[test] fn same_speed_is_an_exact_copy() { let c = sine(3.0, 220.0); let (l, _) = place(&c, &part(2.0, 2.0, true)); assert!((0..SR).all(|i| (l[i] - c.l[i]).abs() < 1e-4)); }
    #[test] fn double_speed_keeps_the_pitch() { let (l, _) = place(&sine(4.5, 220.0), &part(2.0, 4.0, true)); assert!((pitch(&l) - 220.0).abs() < 6.0, "{}", pitch(&l)); }
    #[test] fn tape_mode_raises_the_pitch() { let (l, _) = place(&sine(4.5, 220.0), &part(2.0, 4.0, false)); assert!((pitch(&l) - 440.0).abs() < 4.0); }
    #[test] fn curves_interpolate() { assert_eq!(at(&[0.0f32, 1.0], 0.25), 0.25); assert_eq!(at(&[3.0f32], 0.9), 3.0); }
}
