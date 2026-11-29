"""Effetti da DJ sull'audio stereo (2, campioni)."""
import numpy as np
from pedalboard import (Compressor, Delay, Distortion, Gain, HighpassFilter, Limiter, LowpassFilter,
                        LowShelfFilter, Pedalboard, Reverb, time_stretch)

from .percorsi import SR


def stereo(x: np.ndarray) -> np.ndarray:
    return np.vstack([x, x]).astype(np.float32) if x.ndim == 1 else x.astype(np.float32)


def adatta(x: np.ndarray, n: int) -> np.ndarray:
    """Taglia o allunga con silenzio fino a n campioni."""
    x = stereo(x)
    if x.shape[1] >= n:
        return x[:, :n]
    return np.pad(x, ((0, 0), (0, n - x.shape[1])))


def metti(dest: np.ndarray, x: np.ndarray, pos: int, vol: float = 1.0) -> None:
    """Somma x dentro dest a partire da pos (campioni), senza uscire dai bordi."""
    x = stereo(x)
    if pos < 0:
        x, pos = x[:, -pos:], 0
    n = min(x.shape[1], dest.shape[1] - pos)
    if n > 0:
        dest[:, pos:pos + n] += vol * x[:, :n]


def stira(x: np.ndarray, velocita: float, semitoni: float = 0.0, voce: bool = False) -> np.ndarray:
    """Cambia velocità senza cambiare tono (e/o cambia tono senza cambiare velocità).
    Per la voce: transitori morbidi e formanti preservate (niente effetto "cartone animato")."""
    if abs(velocita - 1) < 1e-3 and abs(semitoni) < 1e-3:
        return stereo(x)
    return stereo(time_stretch(stereo(x), SR, stretch_factor=velocita, pitch_shift_in_semitones=semitoni,
                               high_quality=True, transient_mode="smooth" if voce else "crisp",
                               use_long_fft_window=voce, preserve_formants=True))


def velocita_nastro(x: np.ndarray, fattore: float) -> np.ndarray:
    """Velocità come un giradischi: più veloce = più acuto (sped up), più lento = più grave (slowed)."""
    import librosa
    return stereo(librosa.resample(stereo(x), orig_sr=SR * fattore, target_sr=SR))


def catena(x: np.ndarray, *effetti) -> np.ndarray:
    return stereo(Pedalboard(list(effetti))(stereo(x), SR))


def riverbero(x: np.ndarray, quantita=0.3, stanza=0.7) -> np.ndarray:
    return catena(x, Reverb(room_size=stanza, wet_level=quantita, dry_level=1 - quantita * 0.5, width=1.0))


def bassi(x: np.ndarray, db=6.0, freq=90.0) -> np.ndarray:
    return catena(x, LowShelfFilter(cutoff_frequency_hz=freq, gain_db=db))


def sporco(x: np.ndarray, quanto=8.0) -> np.ndarray:
    return catena(x, Distortion(drive_db=quanto), Gain(-quanto / 2))


def filtro_sweep(x: np.ndarray, da: float, a: float, passa_basso=True, blocchi=48) -> np.ndarray:
    """Filtro che si apre (o si chiude) lungo tutto il pezzo x."""
    x = stereo(x)
    out = np.zeros_like(x)
    n = max(1, x.shape[1] // blocchi)
    for i in range(blocchi):
        f = da * (a / da) ** (i / max(blocchi - 1, 1))
        seg = x[:, i * n:(i + 1) * n if i < blocchi - 1 else None]
        filt = LowpassFilter(cutoff_frequency_hz=f) if passa_basso else HighpassFilter(cutoff_frequency_hz=f)
        out[:, i * n:i * n + seg.shape[1]] = Pedalboard([filt])(seg, SR, reset=False)
    return out


def eco_finale(x: np.ndarray, battito_s: float) -> np.ndarray:
    """Eco a tempo che sfuma (echo out)."""
    coda = np.zeros((2, int(battito_s * 8 * SR)), dtype=np.float32)
    y = np.concatenate([stereo(x), coda], axis=1)
    return catena(y, Delay(delay_seconds=battito_s * 0.75, feedback=0.55, mix=0.5), HighpassFilter(250))


def stop_nastro(x: np.ndarray) -> np.ndarray:
    """Effetto "stop del giradischi": rallenta fino a fermarsi."""
    x = stereo(x)
    n = x.shape[1]
    pos = np.cumsum(np.linspace(1, 0.02, n))
    pos = pos[pos < n - 1]
    i = pos.astype(int)
    fr = pos - i
    out = x[:, i] * (1 - fr) + x[:, i + 1] * fr
    return adatta(out * np.linspace(1, 0.3, out.shape[1]), n)


def stutter(x: np.ndarray, pezzo_s: float, volte: int) -> np.ndarray:
    """Ripete l'inizio di x tante volte (stutter / roll)."""
    x = stereo(x)
    n = int(pezzo_s * SR)
    p = x[:, :n] * np.r_[np.ones(n - 64), np.linspace(1, 0, 64)][None, :] if n > 64 else x[:, :n]
    return np.concatenate([p] * volte, axis=1)


def dissolvi(x: np.ndarray, in_s=0.0, out_s=0.0) -> np.ndarray:
    x = stereo(x).copy()
    a, z = int(in_s * SR), int(out_s * SR)
    if a:
        x[:, :a] *= np.linspace(0, 1, a)
    if z:
        x[:, -z:] *= np.linspace(1, 0, z)
    return x


def limitatore(x: np.ndarray, tetto: float = 0.79, anticipo_ms: float = 5.0, rilascio_ms: float = 60.0) -> np.ndarray:
    """Limitatore "da studio": guarda avanti di qualche millisecondo e abbassa il volume in modo morbido
    prima dei picchi, invece di deformare l'onda (niente distorsione né click)."""
    from scipy.ndimage import maximum_filter1d, minimum_filter1d, uniform_filter1d
    x = stereo(x)
    w = max(3, int(anticipo_ms / 1000 * SR))
    picchi = maximum_filter1d(np.abs(x).max(axis=0), size=2 * w + 1)
    g = np.minimum(1.0, tetto / np.maximum(picchi, 1e-9))
    g = minimum_filter1d(g, size=int(rilascio_ms / 1000 * SR))   # il volume risale piano
    g = uniform_filter1d(g, size=2 * w + 1)                       # e scende senza scatti
    y = x * g[None, :]
    return np.clip(y, -tetto, tetto).astype(np.float32)


def finalizza(x: np.ndarray, rms_db=-14.0) -> np.ndarray:
    """Volume finale: compressione leggera, volume medio fisso e limitatore (niente distorsione)."""
    x = catena(x, Compressor(threshold_db=-16, ratio=2.0, attack_ms=10, release_ms=150))
    rms = np.sqrt(np.mean(x ** 2)) + 1e-9
    x = x * (10 ** (rms_db / 20) / rms)
    return limitatore(x)


def de_esser(x: np.ndarray, soglia: float = 0.35, lo: float = 5000, hi: float = 10000) -> np.ndarray:
    """Abbassa le "s" e le "z" troppo forti (sibilanti), solo quando escono troppo."""
    from scipy.ndimage import uniform_filter1d
    from scipy.signal import butter, sosfiltfilt
    x = stereo(x)
    sos = butter(4, [lo, hi], "bandpass", fs=SR, output="sos")
    banda = sosfiltfilt(sos, x, axis=1)
    w = int(0.01 * SR)
    env_b = uniform_filter1d(np.abs(banda).mean(axis=0), w) + 1e-9
    env_t = uniform_filter1d(np.abs(x).mean(axis=0), w) + 1e-9
    g = np.clip(soglia * env_t / env_b, 0.25, 1.0)
    return (x - banda * (1 - g)[None, :]).astype(np.float32)


def pulisci_voce(v: np.ndarray, riverbero_q: float = 0.08) -> np.ndarray:
    """Catena per la voce separata: via i rimbombi sotto 80 Hz, sibilanti, compressione morbida,
    un filo di calore e di riverbero per "incollarla" alla base."""
    v = catena(v, HighpassFilter(80))
    v = de_esser(v)
    v = catena(v, Compressor(threshold_db=-22, ratio=3.0, attack_ms=6, release_ms=90),
               LowShelfFilter(cutoff_frequency_hz=250, gain_db=1.5))
    from pedalboard import HighShelfFilter
    v = catena(v, HighShelfFilter(cutoff_frequency_hz=9000, gain_db=-2.0))
    if riverbero_q:
        v = catena(v, Reverb(room_size=0.35, damping=0.6, wet_level=riverbero_q, dry_level=1.0, width=0.8))
    return v


def eq_come(x: np.ndarray, riferimento: np.ndarray, quanto: float = 0.7, max_db: float = 6.0) -> np.ndarray:
    """Equalizza x perché abbia lo stesso "colore" (bassi/medi/acuti) del riferimento, in modo dolce."""
    from scipy.signal import firwin2, fftconvolve, welch
    f, px = welch(stereo(x).mean(axis=0), SR, nperseg=8192)
    _, pr = welch(stereo(riferimento).mean(axis=0), SR, nperseg=8192)
    diff = 10 * np.log10((pr + 1e-12) / (px + 1e-12))
    diff -= np.median(diff[(f > 300) & (f < 3000)])         # non cambia il volume generale
    # media su terzi d'ottava per non seguire i dettagli
    liscio = np.array([diff[(f >= fc / 1.12) & (f <= fc * 1.12)].mean() if np.any((f >= fc / 1.12) & (f <= fc * 1.12)) else 0
                       for fc in f])
    liscio = np.clip(liscio * quanto, -max_db, max_db)
    liscio[f < 30] = 0
    guad = 10 ** (liscio / 20)
    frq = np.r_[f / (SR / 2)]
    frq[-1] = 1.0
    h = firwin2(2049, frq, guad)
    y = np.vstack([fftconvolve(c, h, mode="same") for c in stereo(x)])
    return y.astype(np.float32)


# ---------------------------------------------------------------- effetti in più per lo Studio
def avvio_nastro(x: np.ndarray) -> np.ndarray:
    """Il contrario dello stop: il giradischi parte da fermo e prende velocità."""
    x = stereo(x)
    n = x.shape[1]
    vel = np.linspace(0.05, 1.0, n) ** 1.5
    pos = np.cumsum(vel)
    pos = pos * (n - 2) / pos[-1] if pos[-1] > 0 else pos
    i = np.clip(pos.astype(int), 0, n - 2)
    fr = pos - i
    return (x[:, i] * (1 - fr) + x[:, i + 1] * fr).astype(np.float32)


def gate(x: np.ndarray, passo_s: float, quanto: float = 0.5) -> np.ndarray:
    """Volume a scatti a tempo (trance gate): acceso/spento ogni "passo"."""
    x = stereo(x)
    n = x.shape[1]
    t = np.arange(n) / SR
    onda = ((t / passo_s) % 1.0) < 0.5
    morbido = np.convolve(onda.astype(np.float32), np.ones(64) / 64, mode="same")
    g = 1 - quanto * (1 - morbido)
    return (x * g[None, :]).astype(np.float32)


def pompa(x: np.ndarray, battito_s: float, quanto: float = 0.5) -> np.ndarray:
    """Effetto "sidechain": il volume si abbassa su ogni battito e risale (pompa)."""
    x = stereo(x)
    t = (np.arange(x.shape[1]) / SR) % battito_s
    g = 1 - (0.3 + 0.6 * quanto) * np.exp(-t / (0.08 + 0.1 * quanto))
    return (x * g[None, :]).astype(np.float32)


def panning(x: np.ndarray, valore: float) -> np.ndarray:
    """-1 = tutto a sinistra, 0 = al centro, 1 = tutto a destra."""
    x = stereo(x)
    a = (np.clip(valore, -1, 1) + 1) * np.pi / 4
    m = x.mean(axis=0)
    return np.vstack([m * np.cos(a) * 1.414, m * np.sin(a) * 1.414]).astype(np.float32) * 0.5 + x * 0.5 * (1 - abs(valore))


def autopan(x: np.ndarray, periodo_s: float, quanto: float = 0.6) -> np.ndarray:
    x = stereo(x)
    t = np.arange(x.shape[1]) / SR
    p = np.sin(2 * np.pi * t / periodo_s) * quanto
    a = (p + 1) * np.pi / 4
    m = x.mean(axis=0)
    return np.vstack([m * np.cos(a), m * np.sin(a)]).astype(np.float32) * 1.414
