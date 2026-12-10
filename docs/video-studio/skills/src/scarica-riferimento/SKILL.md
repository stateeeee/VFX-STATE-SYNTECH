---
name: scarica-riferimento
description: Scarica con yt-dlp un video di riferimento da un link (YouTube, Instagram, TikTok, Vimeo e altri) per studiarlo - video intero, solo un pezzo, o solo l'audio per il beat - con l'avviso sui Termini del sito e senza mai metterlo nella consegna. Usala quando l'utente incolla un link e dice "scaricalo", "prendi questo riferimento", "voglio rifare questo video", "analizza questo reel". Download a reference video from a link.
---

# Scaricare un riferimento (yt-dlp)

**yt-dlp** (Unlicense) scarica video da centinaia di siti. Qui serve solo a **studiare** un
riferimento: analisi dei tagli, reverse engineering (§6 di `CLAUDE-VIDEO-STUDIO.md`), BPM.

## Regole

1. **Prima di scaricare, avvisa una volta:** i Termini di YouTube (e di altri siti) vietano il
   download salvo dove il sito lo permette. Va bene per materiale dell'utente, del cliente, o come
   riferimento privato da studiare. Poi procedi se l'utente conferma.
2. **Mai nella consegna.** Il file scaricato va in `riferimenti/` e non finisce mai in un montaggio,
   in un render o in un pacchetto per il cliente. Scrivi il link di origine accanto al file.
3. **Niente cookie del browser** (`--cookies-from-browser`) a meno che l'utente lo chieda per un
   contenuto suo dietro login: darebbero a yt-dlp l'accesso al suo account.
4. **Un video alla volta** (`--no-playlist`), salvo richiesta.
5. Se `CLAUDE-VIDEO-STUDIO.md` è nella chat, valgono anche le sue regole e il registro del gusto.

## Installazione (una volta, sul PC)

```bash
python -m pip install -U yt-dlp
```

Python 3.11 o più. Se il comando `yt-dlp` non viene trovato (succede su Windows), usa `python -m yt_dlp`
al suo posto. FFmpeg deve esserci per unire video e audio. Se un sito smette di funzionare,
la prima cosa da fare è aggiornare con lo stesso comando. Da un server cloud molti siti bloccano
i download: se questo ambiente non ci riesce, dillo e proponi il PC con Claude Code.

## Comandi

Video intero, migliore qualità, in MP4:
```bash
yt-dlp --no-playlist -f "bv*+ba/b" --merge-output-format mp4 --write-info-json -o "riferimenti/%(title).80s [%(id)s].%(ext)s" "<link>"
```

Per montarlo in Premiere / After Effects (H.264 + AAC, si importa senza problemi):
```bash
yt-dlp --no-playlist -S "vcodec:h264,res,acodec:m4a" --merge-output-format mp4 -o "riferimenti/%(title).80s [%(id)s].%(ext)s" "<link>"
```

Solo un pezzo (dal secondo 30 al minuto 1):
```bash
yt-dlp --no-playlist --download-sections "*00:30-01:00" -f "bv*+ba/b" --merge-output-format mp4 -o "riferimenti/%(title).80s [%(id)s] 30-60.%(ext)s" "<link>"
```

Solo l'audio, per il beat e il BPM:
```bash
yt-dlp --no-playlist -x --audio-format wav -o "riferimenti/%(title).80s [%(id)s].%(ext)s" "<link>"
```

Vedere i formati disponibili senza scaricare: `yt-dlp -F "<link>"`.

## Dopo il download

Controlla il file con `ffprobe` (durata, fps, risoluzione) e passa al reverse engineering
(§6 del manuale, skill `reanimate`), oppure all'analisi del beat.
