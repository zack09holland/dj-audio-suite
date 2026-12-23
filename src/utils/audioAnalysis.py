import json
import os
import threading
import unicodedata
import warnings
from pathlib import Path

from src.utils.windows_to_wsl_path import wsl_to_windows_path

import numpy as np

AUDIO_EXTENSIONS = {".m4a", ".mp3", ".flac", ".wav", ".aiff", ".aif", ".ogg"}

# Krumhansl-Kessler key profiles
_MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
_MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])

_NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

# Camelot wheel number for each chromatic pitch class index (0=C, 1=C#, ...)
_CAMELOT_MAJOR = {0: 8, 1: 3, 2: 10, 3: 5, 4: 12, 5: 7, 6: 2, 7: 9, 8: 4, 9: 11, 10: 6, 11: 1}
_CAMELOT_MINOR = {0: 5, 1: 12, 2: 7, 3: 2, 4: 9, 5: 4, 6: 11, 7: 6, 8: 1, 9: 8, 10: 3, 11: 10}


# --------------------------------- Camelot helpers ---------------------------------

def key_to_camelot(key_idx: int, mode: str) -> str:
    if mode == "major":
        return f"{_CAMELOT_MAJOR[key_idx]}B"
    return f"{_CAMELOT_MINOR[key_idx]}A"


def compatible_camelot_keys(camelot: str) -> list[str]:
    """
    Return the four compatible Camelot positions:
    - Same key
    - Relative major/minor (same number, other letter)
    - One step clockwise (+1)
    - One step counter-clockwise (-1)
    """
    num = int(camelot[:-1])
    letter = camelot[-1]
    other = "B" if letter == "A" else "A"
    prev_num = 12 if num == 1 else num - 1
    next_num = 1 if num == 12 else num + 1
    return [camelot, f"{num}{other}", f"{prev_num}{letter}", f"{next_num}{letter}"]


def camelot_relationship(source: str, target: str) -> str:
    """Human-readable label describing how target relates to source on the Camelot wheel."""
    if target == source:
        return "Same"
    s_num = int(source[:-1])
    t_num = int(target[:-1])
    if s_num == t_num:
        return "Relative"
    diff = (t_num - s_num) % 12
    return "+1" if diff == 1 else "-1"


# --------------------------------- Audio analysis ---------------------------------

def _analyze_file_impl(file_path: str) -> dict | None:
    """Internal implementation — called from analyze_file with a timeout guard."""
    try:
        import librosa

        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)   # PySoundFile fallback to audioread
            warnings.simplefilter("ignore", FutureWarning) # audioread deprecation in librosa
            y, sr = librosa.load(file_path, mono=True, duration=90)

        # BPM
        tempo, _ = librosa.beat.beat_track(y=y, sr=sr)
        bpm = float(np.atleast_1d(tempo)[0])

        # Key detection via chromagram + Krumhansl-Kessler correlation
        chroma = librosa.feature.chroma_cqt(y=y, sr=sr)
        chroma_mean = chroma.mean(axis=1)

        best_corr = -np.inf
        best_key_idx = 0
        best_mode = "major"

        for i in range(12):
            major_corr = np.corrcoef(np.roll(_MAJOR_PROFILE, i), chroma_mean)[0, 1]
            minor_corr = np.corrcoef(np.roll(_MINOR_PROFILE, i), chroma_mean)[0, 1]
            if major_corr > best_corr:
                best_corr = major_corr
                best_key_idx = i
                best_mode = "major"
            if minor_corr > best_corr:
                best_corr = minor_corr
                best_key_idx = i
                best_mode = "minor"

        camelot = key_to_camelot(best_key_idx, best_mode)
        key_name = f"{_NOTE_NAMES[best_key_idx]} {best_mode}"

        # Additional audio features for content-based recommendation
        rms = librosa.feature.rms(y=y)
        energy = float(np.mean(rms))

        centroid = librosa.feature.spectral_centroid(y=y, sr=sr)
        spectral_centroid = float(np.mean(centroid)) / (sr / 2)

        rolloff = librosa.feature.spectral_rolloff(y=y, sr=sr, roll_percent=0.85)
        spectral_rolloff = float(np.mean(rolloff)) / (sr / 2)

        zcr = librosa.feature.zero_crossing_rate(y)
        zero_crossing_rate = float(np.mean(zcr))

        onset_env = librosa.onset.onset_strength(y=y, sr=sr)
        danceability = float(np.mean(onset_env))

        stem = unicodedata.normalize("NFKC", Path(file_path).stem)
        if " - " in stem:
            artist, title = stem.split(" - ", 1)
        else:
            artist, title = "", stem

        return {
            "file": unicodedata.normalize("NFKC", wsl_to_windows_path(file_path)),
            "artist": artist.strip(),
            "title": title.strip(),
            "bpm": round(bpm, 1),
            "key": key_name,
            "camelot": camelot,
            "energy": round(energy, 5),
            "spectral_centroid": round(spectral_centroid, 5),
            "spectral_rolloff": round(spectral_rolloff, 5),
            "zero_crossing_rate": round(zero_crossing_rate, 5),
            "danceability": round(danceability, 3),
        }
    except Exception:
        return None


def analyze_file(file_path: str, timeout: int = 120) -> dict | None:
    """
    Analyze an audio file and extract BPM, key, Camelot, and audio features.
    Runs with a timeout guard so a hung file (corrupt audio / stuck ffmpeg)
    is skipped after `timeout` seconds rather than blocking the entire run.
    Returns None if the file cannot be read or times out.
    """
    result: list = [None]

    def _worker():
        result[0] = _analyze_file_impl(file_path)

    t = threading.Thread(target=_worker, daemon=True)
    t.start()
    t.join(timeout=timeout)
    # If the thread is still alive the file hung — return None and continue.
    # The daemon thread will be reaped when the process exits.
    return result[0]


# --------------------------------- Cache I/O ---------------------------------

def load_cache(cache_path: str) -> dict:
    if os.path.exists(cache_path):
        with open(cache_path, encoding="utf-8") as f:
            try:
                return json.load(f)
            except json.JSONDecodeError:
                return {}
    return {}


def save_cache(cache: dict, cache_path: str):
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(cache, f, indent=2)


# --------------------------------- Feature vectors + cosine similarity ---------------------------------

_FEATURE_WEIGHTS = np.array([
    2.0,   # bpm_norm          — tempo critical for DJs
    1.5,   # camelot_num       — key position on wheel
    0.5,   # camelot_mode      — major vs minor
    1.0,   # energy_norm       — loudness / intensity
    0.8,   # spectral_centroid — timbral brightness
    0.6,   # spectral_rolloff  — high-frequency content
    0.4,   # zcr_norm          — noisiness / transients
    1.2,   # danceability_norm — beat strength / groove
])


def build_feature_vector(entry: dict) -> np.ndarray:
    """Build a normalized, weighted feature vector for cosine similarity."""
    bpm = float(entry.get("bpm") or 120)
    camelot = entry.get("camelot") or "8B"

    bpm_norm = float(np.clip((bpm - 60) / 140, 0, 1))

    try:
        camelot_num = int(camelot[:-1]) / 12
    except (ValueError, IndexError):
        camelot_num = 0.5
    camelot_mode = 0.0 if camelot.endswith("A") else 1.0

    energy = float(entry.get("energy") or 0.1)
    energy_norm = float(np.clip(energy / 0.3, 0, 1))

    centroid = float(entry.get("spectral_centroid") or 0.3)
    rolloff = float(entry.get("spectral_rolloff") or 0.4)

    zcr = float(entry.get("zero_crossing_rate") or 0.05)
    zcr_norm = float(np.clip(zcr / 0.15, 0, 1))

    dance = float(entry.get("danceability") or 1.5)
    dance_norm = float(np.clip(dance / 5.0, 0, 1))

    vec = np.array([
        bpm_norm, camelot_num, camelot_mode,
        energy_norm, centroid, rolloff, zcr_norm, dance_norm,
    ])
    return vec * _FEATURE_WEIGHTS


def cosine_similarity(v1: np.ndarray, v2: np.ndarray) -> float:
    n1, n2 = np.linalg.norm(v1), np.linalg.norm(v2)
    if n1 == 0 or n2 == 0:
        return 0.0
    return float(np.dot(v1, v2) / (n1 * n2))


# --------------------------------- Similarity search ---------------------------------

def find_similar(target: dict, cache: dict, limit: int = 25) -> list[dict]:
    """
    Return tracks most similar to target using cosine similarity on audio feature vectors.
    Results include a 'similarity' score (0-1) and are sorted descending.
    """
    target_vec = build_feature_vector(target)
    results = []
    for stem, entry in cache.items():
        if entry.get("file") == target.get("file"):
            continue
        entry_vec = build_feature_vector(entry)
        sim = cosine_similarity(target_vec, entry_vec)
        results.append({**entry, "stem": stem, "similarity": round(sim, 4)})
    results.sort(key=lambda e: e["similarity"], reverse=True)
    return results[:limit]
