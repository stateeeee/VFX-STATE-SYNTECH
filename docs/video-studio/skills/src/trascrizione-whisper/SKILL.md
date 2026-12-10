---
name: trascrizione-whisper
description: Trascrizione locale con faster-whisper (o whisperX) di voce, rap e parlato, con i tempi parola per parola - produce SRT per frase, SRT parola per parola e JSON delle parole, e segnala le parole incerte. Usala per lyric video, sottotitoli, testi a tempo sul beat, karaoke, tagli sul parlato, o quando serve sapere cosa si dice e quando in un video o in un brano. Local speech-to-text with word timestamps, lyrics, subtitles, SRT.
---

# Trascrizione con Whisper (in locale)

Trascrive un audio o un video sul computer dell'utente con **faster-whisper** (MIT). L'audio
non esce dal computer. Lo script è `scripts/trascrivi.py`.

## Regole

1. **Mai toccare l'audio master dell'artista.** Lo script lo legge e basta. Se serve estrarre
   o pulire la voce, si lavora su una copia.
2. **In locale.** Non mandare l'audio a servizi ospitati (OpenAI, Groq, invideo, ElevenLabs Scribe...)
   senza un OK esplicito dell'utente dopo avergli mostrato il costo.
3. **Rap sul beat pieno:** l'errore sale. Se c'è lo stem della voce (a cappella), usa quello.
   Altrimenti avvisa che alcune parole andranno corrette a mano.
4. **Slang, nomi, ad-lib:** chiedi all'utente il nome dell'artista e le parole particolari
   (o il testo, se ce l'ha) e passali in `--prompt`: Whisper li scrive giusti molto più spesso.
5. **Rileggi con l'utente le parole incerte** che lo script elenca prima di usarle in un lyric video.
6. Se `CLAUDE-VIDEO-STUDIO.md` è nella chat, valgono anche le sue regole e il registro del gusto.

## Installazione (una volta, sul PC)

```bash
python -m pip install -U faster-whisper
```

Python 3.9 o più. Il primo avvio scarica il modello da Hugging Face (large-v3 è circa 3 GB).
Su una GPU NVIDIA è molto più veloce (servono le librerie CUDA 12 e cuDNN 9 di NVIDIA; se mancano,
lo script se ne accorge e riprova da solo sulla CPU; se invece il programma si chiude di colpo senza
messaggio, rilancialo con `--device cpu`). Senza GPU usa `--model small` o `medium` con
`--device cpu`. FFmpeg non serve: faster-whisper legge da solo
anche i video. Se questo ambiente non può installare il pacchetto o scaricare il modello, dillo
e proponi di farlo sul PC con Claude Code.

## Uso

```bash
python scripts/trascrivi.py brano.wav --lang it --prompt "Nome artista, parola1, parola2"
python scripts/trascrivi.py video.mp4 --model small --device cpu
```

Opzioni: `--model` (default `large-v3`), `--lang` (`it`, `en`... oppure `auto`), `--prompt`,
`--device` (`auto`, `cuda`, `cpu`), `--vad` (salta i silenzi: utile sul parlato, sconsigliato
sulla musica perché può saltare strofe), `--incerte 0.5` (soglia delle parole da ricontrollare),
`--out` (nome base dei file in uscita).

Escono, accanto al file o in `--out`:
- `<nome>.srt`: una riga per frase (sottotitoli normali).
- `<nome>.parole.srt`: una parola per riga (karaoke, testo che appare a tempo).
- `<nome>.parole.json`: `[{"start", "end", "word", "prob"}]` per Remotion, HyperFrames o After Effects.

## Allineamento più preciso

Per i tempi parola per parola più precisi c'è **whisperX** (BSD-2, Python 3.10–3.13):
`python -m pip install whisperx`, poi `whisperx brano.wav --language it --output_format srt`
(sulla CPU aggiungi `--compute_type int8`, altrimenti si rifiuta di partire).
È più pesante: usalo solo quando il lyric video deve essere al fotogramma.
