// Offline dictation's worker (electron/parakeet.ts starts it with utilityProcess.fork). A process of its own, so
// the model's memory goes back when it is stopped and a fault in the native runtime cannot take the app with it.
// It reads sound it is handed and answers with text. It opens no network connection and writes no file.
//
// The runtime is sherpa-onnx-node, called as its own example does (nodejs-addon-examples/
// test_asr_non_streaming_nemo_parakeet_tdt_v2.js, read 2026-12-19): an OfflineRecognizer with a transducer model
// of type nemo_transducer, one stream per recording, acceptWaveform({ sampleRate, samples }), decode.
'use strict';
const fs = require('node:fs');

const port = process.parentPort;
let sherpa = null;
let recognizer = null;
let loadedKey = '';

const brief = (e) => String((e && e.message) || e).split('\n')[0].slice(0, 300);

async function load(files, threads) {
  const key = JSON.stringify([files, threads]);
  if (recognizer && key === loadedKey) return;
  if (!sherpa) sherpa = require('sherpa-onnx-node');
  recognizer = null;
  recognizer = await sherpa.OfflineRecognizer.createAsync({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: files.encoder, decoder: files.decoder, joiner: files.joiner },
      tokens: files.tokens,
      numThreads: threads,
      provider: 'cpu',
      debug: 0,
      modelType: 'nemo_transducer',
    },
  });
  loadedKey = key;
}

/** 16-bit little-endian samples as the floats the runtime takes. */
function floats(bytes) {
  const n = bytes.byteLength >> 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}

/** A plain 16-bit PCM .wav file: its first channel and its sample rate. */
function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw new Error('not a .wav file');
  let at = 12;
  let rate = 0;
  let channels = 1;
  let bits = 16;
  while (at + 8 <= b.length) {
    const id = b.toString('latin1', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === 'fmt ') {
      if (b.readUInt16LE(body) !== 1) throw new Error('only plain PCM .wav files are read');
      channels = b.readUInt16LE(body + 2);
      rate = b.readUInt32LE(body + 4);
      bits = b.readUInt16LE(body + 14);
    } else if (id === 'data') {
      if (bits !== 16 || !rate || !channels) throw new Error('only 16-bit .wav files are read');
      const end = Math.min(b.length, body + size);
      const frames = Math.floor((end - body) / (2 * channels));
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) out[i] = b.readInt16LE(body + i * 2 * channels) / 32768;
      return { samples: out, sampleRate: rate };
    }
    at = body + size + (size % 2);
  }
  throw new Error('the .wav file has no sound in it');
}

/**
 * A long recording goes through in pieces of about thirty seconds, each cut at the quietest tenth of a second in its
 * last five, so a word is rarely split and the work stays in step with the length.
 */
function pieces(samples, rate) {
  const max = 30 * rate;
  if (samples.length <= 40 * rate) return [samples];
  const out = [];
  const win = Math.floor(rate / 10);
  let from = 0;
  while (samples.length - from > 40 * rate) {
    const lo = from + max - 5 * rate;
    let best = from + max;
    let least = Infinity;
    for (let s = lo; s + win <= from + max; s += win) {
      let e = 0;
      for (let i = s; i < s + win; i++) e += samples[i] * samples[i];
      if (e < least) {
        least = e;
        best = s + (win >> 1);
      }
    }
    out.push(samples.subarray(from, best));
    from = best;
  }
  out.push(samples.subarray(from));
  return out;
}

async function transcribe(samples, sampleRate) {
  const texts = [];
  for (const part of pieces(samples, sampleRate)) {
    const stream = recognizer.createStream();
    // A copy of its own: the runtime must not be handed a view into a larger buffer.
    stream.acceptWaveform({ sampleRate, samples: new Float32Array(part) });
    const r = await recognizer.decodeAsync(stream);
    const t = String((r && r.text) || '').trim();
    if (t) texts.push(t);
  }
  return texts.join(' ');
}

// One request at a time, in the order they came.
let chain = Promise.resolve();
port.on('message', (e) => {
  const m = e.data || {};
  chain = chain.then(async () => {
    const t0 = Date.now();
    try {
      try {
        await load(m.files, m.threads);
      } catch (err) {
        // The runtime's own message is a dump of its settings: say what to do instead.
        process.stderr.write(`load: ${brief(err)}\n`);
        port.postMessage({ id: m.id, ok: false, message: 'The speech model would not load. Remove it under Plugins, Offline dictation, and download it again.' });
        return;
      }
      const loadMs = Date.now() - t0;
      const sound = m.op === 'wav' ? readWav(m.file) : { samples: floats(m.pcm), sampleRate: 16000 };
      const t1 = Date.now();
      const text = await transcribe(sound.samples, sound.sampleRate);
      port.postMessage({ id: m.id, ok: true, text, ms: Date.now() - t1, loadMs, seconds: sound.samples.length / sound.sampleRate });
    } catch (err) {
      port.postMessage({ id: m.id, ok: false, message: brief(err) });
    }
  });
});
