#!/usr/bin/env python3
"""Trascrizione locale con faster-whisper.

Scrive tre file e non modifica mai l'audio di partenza:
  <base>.srt          una riga per frase
  <base>.parole.srt   una parola per riga
  <base>.parole.json  [{"start", "end", "word", "prob"}]
"""
import argparse
import json
import pathlib
import sys


def timestamp(seconds):
    ms = max(0, int(round(seconds * 1000)))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def to_srt(cues):
    blocks = []
    for i, (start, end, text) in enumerate(cues, 1):
        blocks.append(f"{i}\n{timestamp(start)} --> {timestamp(end)}\n{text.strip()}\n")
    return "\n".join(blocks)


def main(argv=None):
    p = argparse.ArgumentParser(description="Trascrizione locale con faster-whisper")
    p.add_argument("media", help="file audio o video (non viene modificato)")
    p.add_argument("--model", default="large-v3")
    p.add_argument("--lang", default="it", help="codice lingua, oppure 'auto'")
    p.add_argument("--prompt", default=None, help="nomi e parole particolari da scrivere giusti")
    p.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    p.add_argument("--vad", action="store_true", help="salta i silenzi (sconsigliato sulla musica)")
    p.add_argument("--incerte", type=float, default=0.5, help="soglia di probabilità da ricontrollare")
    p.add_argument("--out", default=None, help="nome base dei file in uscita")
    a = p.parse_args(argv)

    media = pathlib.Path(a.media)
    if not media.is_file():
        sys.exit(f"File non trovato: {media}")
    base = pathlib.Path(a.out) if a.out else media.with_suffix("")

    from faster_whisper import WhisperModel

    def run(device):
        model = WhisperModel(a.model, device=device, compute_type="int8" if device == "cpu" else "default")
        segments, info = model.transcribe(
            str(media),
            language=None if a.lang == "auto" else a.lang,
            initial_prompt=a.prompt,
            word_timestamps=True,
            vad_filter=a.vad,
            beam_size=5,
            condition_on_previous_text=False,  # evita i giri ripetuti sui ritornelli
        )
        lines, words = [], []
        for seg in segments:  # la trascrizione vera avviene qui: gli errori della GPU arrivano anche ora
            lines.append((seg.start, seg.end, seg.text))
            for w in seg.words or []:
                words.append({"start": round(w.start, 3), "end": round(w.end, 3),
                              "word": w.word.strip(), "prob": round(w.probability, 3)})
        return lines, words, info

    device = a.device
    if device == "auto":
        try:
            import ctranslate2
            if ctranslate2.get_cuda_device_count() == 0:
                device = "cpu"  # nessuna GPU NVIDIA: CPU con int8, più leggero
        except Exception:
            pass

    try:
        lines, words, info = run(device)
    except (RuntimeError, OSError, ValueError) as err:
        if a.device != "auto" or device == "cpu":
            raise
        # tipico su Windows con scheda NVIDIA ma senza le librerie CUDA 12 / cuDNN 9
        print(f"GPU non utilizzabile ({err}). Riprovo sulla CPU, più lento.", file=sys.stderr)
        lines, words, info = run("cpu")

    pathlib.Path(f"{base}.srt").write_text(to_srt(lines), encoding="utf-8")
    pathlib.Path(f"{base}.parole.srt").write_text(
        to_srt([(w["start"], w["end"], w["word"]) for w in words]), encoding="utf-8")
    pathlib.Path(f"{base}.parole.json").write_text(
        json.dumps(words, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"Lingua: {info.language} ({info.language_probability:.2f}) · frasi: {len(lines)} · parole: {len(words)}")
    print(f"Scritti: {base}.srt, {base}.parole.srt, {base}.parole.json")
    dubbi = [w for w in words if w["prob"] < a.incerte]
    if dubbi:
        print(f"Parole da ricontrollare (probabilità < {a.incerte}):")
        for w in dubbi:
            print(f"  {timestamp(w['start'])}  {w['word']}  ({w['prob']})")


if __name__ == "__main__":
    main()
