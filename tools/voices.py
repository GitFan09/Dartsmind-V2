"""Erzeugt die Caller-Stimmen (voice/<name>.mp3 + .json): alle Clips hintereinander, die JSON-Datei nennt Start und Länge in Bytes.
Braucht: pip install kokoro-onnx piper-tts soundfile num2words, ffmpeg und die Modelle im Ordner MODELS
(kokoro.onnx, voices.bin, de.onnx, de.onnx.json).   python voices.py george|fenrir|emma|thorsten [MODELS] [REGEX]
Mit REGEX werden nur die passenden Clips neu erzeugt, z. B. 't\\d+|bull'."""
import re, sys, json, subprocess, pathlib, wave, io
import numpy as np
from num2words import num2words

name = sys.argv[1]; models = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else '.'); out = pathlib.Path(__file__).parent.parent / 'voice'
de = name == 'thorsten'
N = lambda n: num2words(n, lang='de' if de else 'en_GB')
T = {}
for n in range(1, 181): T[f'n{n}'] = (N(n).capitalize() + ('!' if n >= 100 else '.'), .8 if n == 180 else .9 if n >= 100 else .95)
for n in range(1, 21):
    T[f'd{n}'] = (('Doppel ' if de else 'Double ') + N(n) + '.', 1); T[f't{n}'] = (('Dreifach ' if de else 'Treble ') + N(n) + '.', 1)
for n in range(2, 171): T[f'r{n}'] = (('Rest ' if de else 'You require ') + N(n) + '.', 1)
T.update({k: (v, 1) for k, v in (dict(n0='Null Punkte.', bull='Volltreffer!', miss='Daneben.', on='Los geht es!', leg='Gewonnen!', match='Spiel und Sieg!', bust='Überworfen.') if de else
    dict(n0='No score.', bull='Bullseye!', miss='Outside.', on='Game on!', leg='Game shot, and the leg!', match='Game shot, and the match!', bust='Bust. No score.')).items()})

if de:
    from piper import PiperVoice, SynthesisConfig
    v = PiperVoice.load(str(models / 'de.onnx'))
    def tts(t, sp):
        a = np.concatenate([c.audio_float_array for c in v.synthesize(t, SynthesisConfig(length_scale=1 / sp, noise_scale=.4))]); return a, v.config.sample_rate
else:
    from kokoro_onnx import Kokoro
    k = Kokoro(str(models / 'kokoro.onnx'), str(models / 'voices.bin')); vid = dict(george='bm_george', fenrir='am_fenrir', emma='bf_emma')[name]
    def tts(t, sp): return k.create(t, voice=vid, speed=sp, lang='en-us' if vid[0] == 'a' else 'en-gb')

def clip(t, sp):
    a, sr = tts(t, sp); a = np.asarray(a, dtype=np.float32); w = sr // 100
    e = np.sqrt(np.convolve(a * a, np.ones(w) / w, 'same')); on = np.flatnonzero(e > e.max() * .02); a = a[max(0, on[0] - w):on[-1] + 5 * w]
    a = a * min(.95 / np.abs(a).max(), .16 / np.sqrt(np.mean(a * a))); f = 3 * w; a[-f:] *= np.linspace(1, 0, f)
    return subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'f32le', '-ar', str(sr), '-ac', '1', '-i', '-', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '48k', '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', '-'], input=a.astype('<f4').tobytes(), capture_output=True, check=True).stdout

buf = b''; idx = {}; only = sys.argv[3] if len(sys.argv) > 3 else None
if only: old = json.loads((out / f'{name}.json').read_text()); raw = (out / f'{name}.mp3').read_bytes()
for key, (t, sp) in T.items():
    b = raw[old[key][0]:sum(old[key])] if only and not re.fullmatch(only, key) else clip(t, sp)
    idx[key] = [len(buf), len(b)]; buf += b
(out / f'{name}.mp3').write_bytes(buf); (out / f'{name}.json').write_text(json.dumps(idx, separators=(',', ':')))
(models / f'{name}.text.json').write_text(json.dumps({k: t for k, (t, _) in T.items()}))
print(name, len(idx), 'Clips', round(len(buf) / 1e6, 1), 'MB')
