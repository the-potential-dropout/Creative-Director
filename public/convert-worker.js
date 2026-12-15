// Runs the optional converter add-on (FFmpeg compiled to WebAssembly, downloaded only when someone agrees to it).
// The input file is read in pieces from disk, so large files don't have to fit in memory.
self.onmessage = async (e) => {
  const { core, wasm, file, args, out } = e.data;
  try {
    importScripts(core);
    const ff = await self.createFFmpegCore({ mainScriptUrlOrBlob: `${core}#${btoa(JSON.stringify({ wasmURL: wasm, workerURL: '' }))}` });
    const log = [];
    ff.setLogger(({ message }) => { log.push(message); if (log.length > 30) log.shift(); });
    ff.setProgress(({ progress }) => self.postMessage({ progress }));
    ff.FS.mkdir('/in');
    const ext = (/\.\w+$/.exec(file.name) || ['.bin'])[0].toLowerCase(), name = 'input' + ext;
    ff.FS.mount(ff.FS.filesystems.WORKERFS, { blobs: [{ name, data: file }] }, '/in');
    ff.setTimeout(-1); ff.exec('-nostdin', '-i', '/in/' + name, ...args, out);
    const code = ff.ret; ff.reset();
    if (code) throw new Error(log.filter((l) => /error|invalid|could not|unknown/i.test(l)).pop() || 'The file is damaged or in a format FFmpeg can\'t read.');
    const data = ff.FS.readFile(out); self.postMessage({ done: data }, [data.buffer]);
  } catch (err) { self.postMessage({ error: String((err && err.message) || err) }); }
};
