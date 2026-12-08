#!/usr/bin/env python3
"""Gera a trilha da abertura (5 s) sincronizada com a animação e mixa com a locução.
Uso: python3 make-intro-audio.py voz.wav saida.wav"""
import sys, wave, numpy as np

SR = 44100
DUR = 5.0
N = int(SR * DUR)
t = np.arange(N) / SR
rng = np.random.default_rng(7)

def env(start, attack, decay, length=None):
    e = np.zeros(N)
    i0 = int(start * SR)
    n = int((length or (attack + decay * 6)) * SR)
    tt = np.arange(min(n, N - i0)) / SR
    a = np.clip(tt / max(attack, 1e-4), 0, 1)
    d = np.exp(-np.maximum(tt - attack, 0) / decay)
    e[i0:i0 + len(tt)] = a * d
    return e

def lowpass(x, cutoff):
    # filtro de 1 polo variável (cutoff pode ser array)
    y = np.zeros_like(x); acc = 0.0
    c = np.broadcast_to(cutoff, x.shape)
    alpha = 1 - np.exp(-2 * np.pi * c / SR)
    for i in range(len(x)):
        acc += alpha[i] * (x[i] - acc); y[i] = acc
    return y

def note(f):  # frequência a partir de nota MIDI
    return 440.0 * 2 ** ((f - 69) / 12)

L = np.zeros(N); R = np.zeros(N)
def add(sig, pan=0.0, g=1.0):
    global L, R
    L += sig * g * np.sqrt((1 - pan) / 2); R += sig * g * np.sqrt((1 + pan) / 2)

# 1) "Whoosh" de entrada (ruído com filtro subindo) até o logo aparecer
noise = rng.standard_normal(N)
sweep = np.interp(t, [0, 0.45, 0.8], [300, 6000, 800])
w = lowpass(noise, sweep) * np.interp(t, [0, 0.35, 0.55, 0.9], [0, 0.5, 0.25, 0])
add(w, -0.3, 0.6); add(np.roll(w, 400), 0.3, 0.6)

# 2) Impacto grave quando o logo "estoura" (0.15 s)
f_kick = 38 + 110 * np.exp(-np.maximum(t - 0.15, 0) / 0.05)
ph = 2 * np.pi * np.cumsum(f_kick) / SR
add(np.sin(ph) * env(0.15, 0.004, 0.35), 0, 0.9)
add(lowpass(rng.standard_normal(N), 2500) * env(0.15, 0.002, 0.06), 0, 0.5)

# 3) Pad (acorde brilhante, Mi maior com 9ª) crescendo — cama da locução
pad = np.zeros(N)
for m in [52, 59, 64, 66, 68, 71]:
    for det in (-0.12, 0.12):
        f = note(m + det)
        pad += np.sign(np.sin(2 * np.pi * f * t)) * 0.3 + np.sin(2 * np.pi * f * t)
pad = lowpass(pad, np.interp(t, [0, 1.5, 3.5, 5], [400, 1800, 2600, 900]))
pad *= np.interp(t, [0, 0.3, 1.5, 4.3, 5.0], [0, 0.05, 0.11, 0.11, 0])
add(pad, -0.2, 0.55); add(np.roll(pad, 300), 0.2, 0.55)

# 4) Sub-baixo pulsando (Mi) a partir do selo TV
bass = np.sin(2 * np.pi * note(40) * t) * np.interp(t, [0, 1.9, 2.1, 4.4, 5], [0, 0, 0.35, 0.3, 0])
add(bass, 0, 0.6)

# 5) Notas "pluck" sincronizadas com cada letra sendo desenhada (0.45 + i*0.2)
arp = [64, 68, 71, 76, 75, 80]
for i, m in enumerate(arp):
    st = 0.45 + i * 0.2
    f = note(m)
    e = env(st, 0.004, 0.18)
    s = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)) * e
    add(s, -0.5 + i * 0.2, 0.22)

# 6) Pop do selo TV (2.0 s) e brilho (2.75 s)
f_pop = 300 + 900 * np.exp(-np.maximum(t - 2.0, 0) / 0.03)
add(np.sin(2 * np.pi * np.cumsum(f_pop) / SR) * env(2.0, 0.002, 0.07), 0.2, 0.35)
shimmer = np.zeros(N)
for k, m in enumerate([88, 92, 95, 100]):
    shimmer += np.sin(2 * np.pi * note(m) * t) * env(2.75 + k * 0.07, 0.01, 0.35)
add(shimmer, 0.4, 0.12); add(np.roll(shimmer, 900), -0.4, 0.12)

# 7) Acorde final + "zoom" (3.95 s) com cauda até o fim
fin = np.zeros(N)
for m in [52, 64, 68, 71, 76]:
    fin += np.sin(2 * np.pi * note(m) * t) + 0.2 * np.sin(4 * np.pi * note(m) * t)
fin *= env(3.95, 0.02, 0.6) * 0.12
add(fin, 0, 1.0)
rev = lowpass(rng.standard_normal(N), np.interp(t, [3.7, 4.0, 5], [800, 5000, 1500])) * np.interp(t, [0, 3.7, 3.98, 4.6, 5], [0, 0, 0.18, 0.05, 0])
add(rev, -0.3, 0.5); add(np.roll(rev, 500), 0.3, 0.5)

music = np.stack([L, R], 1)

# Locução: entra em 1.05 s, mono -> estéreo, reamostrada para 44.1 kHz
with wave.open(sys.argv[1]) as wf:
    vsr = wf.getframerate(); ch = wf.getnchannels()
    v = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(float) / 32768
    if ch > 1: v = v.reshape(-1, ch).mean(1)
v = np.interp(np.arange(0, len(v) / vsr, 1 / SR), np.arange(len(v)) / vsr, v)
voice = np.zeros(N); v0 = int(1.05 * SR)
voice[v0:v0 + len(v)] = v[:N - v0]

# "Ducking": música abaixa enquanto a voz fala
lvl = np.sqrt(lowpass(voice ** 2, 6))
duck = 1 - 0.55 * np.clip(lvl / (lvl.max() + 1e-9) * 3, 0, 1)
music *= duck[:, None]
music /= np.abs(music).max() + 1e-9
mix = music * 0.42 + np.stack([voice, voice], 1) / (np.abs(voice).max() + 1e-9) * 0.85
mix *= np.interp(t, [0, 0.01, 4.85, 5.0], [0, 1, 1, 0])[:, None]
mix = np.tanh(mix * 1.1) / np.tanh(1.1) * 0.95
with wave.open(sys.argv[2], 'w') as out:
    out.setnchannels(2); out.setsampwidth(2); out.setframerate(SR)
    out.writeframes((mix * 32767).astype(np.int16).tobytes())
print('ok', sys.argv[2])
