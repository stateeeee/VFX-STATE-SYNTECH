"""Read-only check of the homepage PNGs. Pass the scratch directory printed by cattura.cjs."""
import argparse
from itertools import combinations
import json
import math
from pathlib import Path
import sys

import numpy as np
from PIL import Image


HERE = Path(__file__).resolve().parent
PREVIEWS = HERE.parent / "anteprime"
SIZE = (2048, 1190)
VARIANTS = {
    "cornice": ("argento", "ambra", "petrolio"),
    "grafo": ("pianeti", "sfera", "orbite"),
    "titolo": ("lacca", "resina", "cromo"),
}


def read_png(path, channel=None):
    with Image.open(path) as img:
        if img.format != "PNG" or img.size != SIZE:
            raise ValueError(f"{path.name}: atteso PNG {SIZE}, trovato {img.format} {img.size}")
        if channel:
            return np.asarray(img.getchannel(channel))
        if "A" in img.getbands() and img.getchannel("A").getextrema() != (255, 255):
            raise ValueError(f"{path.name}: schermata con pixel trasparenti")
        return np.asarray(img.convert("RGB"))


def box_mask(box, dpr):
    x, y, width, height = box
    left, top = math.floor(x * dpr), math.floor(y * dpr)
    right, bottom = math.ceil((x + width) * dpr), math.ceil((y + height) * dpr)
    if not (0 <= left < right <= SIZE[0] and 0 <= top < bottom <= SIZE[1]):
        raise ValueError(f"Rettangolo fuori viewport: {box}")
    mask = np.zeros(SIZE[::-1], dtype=bool)
    mask[top:bottom, left:right] = True
    return mask


def verify(scratch):
    boxes = json.loads((scratch / "regioni.json").read_text())
    base = read_png(HERE / "base-notte.png")
    day = read_png(PREVIEWS / "00-giorno.png")
    regions = {
        "cornice": read_png(scratch / "frame.png", "A") > 0,
        "grafo": box_mask(boxes["grafo"], boxes["dpr"]),
        "titolo": box_mask(boxes["titolo"], boxes["dpr"]),
    }
    if not 0 < regions["cornice"].sum() < regions["cornice"].size:
        raise ValueError("Maschera cornice vuota o estesa a tutta la pagina")

    # Transparent gaps between glyphs may legitimately expose a different graph.
    glyph_file = scratch / "glifi.png"
    if glyph_file.is_file():
        glyphs = read_png(glyph_file, "A") == 255
        if np.any(glyphs & ~regions["titolo"]):
            raise ValueError("Maschera dei glifi fuori dal titolo")
        protected = "glifi opachi"
    else:
        # Older captures carry boxes only. The graph is almost black at the title.
        # This checks the visible ink in the reference, including its bright edges.
        glyphs = regions["titolo"] & (base.max(axis=2) > 16)
        protected = "pixel visibili della base nel titolo"
    if np.count_nonzero(glyphs) < 500:
        raise ValueError("Area protetta del titolo troppo piccola per il confronto")

    issues = []
    day_changes = np.count_nonzero(np.any(day != base, axis=2) & ~regions["cornice"])
    if day_changes < 100_000:
        issues.append("Tema giorno: aperture quasi identiche alla base notte")

    print(f"PNG {SIZE[0]} × {SIZE[1]}. Titolo protetto: {glyphs.sum()} {protected}.")
    print("| Variante | Pixel diversi nella zona | Fuori zona | Glifi alterati nel grafo |")
    print("|---|---:|---:|---:|")
    for family, values in VARIANTS.items():
        mask = regions[family]
        # A visible variation must affect more than rounding noise or one stray pixel.
        min_visible = max(32, int(mask.sum() * .001))
        inside_variants = {}
        for index, name in enumerate(values, 1):
            filename = f"{family}-{index}-{name}.png"
            image = read_png(PREVIEWS / filename)
            delta = np.abs(image.astype(np.int16) - base).max(axis=2)
            changed = delta > 0
            outside = changed & ~mask
            count = np.count_nonzero(outside)
            glyph_changes = np.count_nonzero(changed & glyphs) if family == "grafo" else 0
            print(f"| {filename} | {np.count_nonzero(changed & mask)} | {count} | "
                  f"{glyph_changes if family == 'grafo' else '—'} |")
            if count:
                yy, xx = np.where(outside)
                issues.append(f"{filename}: {count} pixel esterni, intervallo "
                              f"x {xx.min()}–{xx.max()}, y {yy.min()}–{yy.max()}, "
                              f"scarto massimo per canale {delta[outside].max()}/255")
            if glyph_changes:
                issues.append(f"{filename}: {glyph_changes} pixel protetti del titolo alterati")
            if np.count_nonzero((delta >= 4) & mask) < min_visible:
                issues.append(f"{filename}: variazione interna troppo piccola")
            inside_variants[name] = image[mask]
        for (a, first), (b, second) in combinations(inside_variants.items(), 2):
            distinct = np.any(np.abs(first.astype(np.int16) - second) >= 4, axis=1)
            if np.count_nonzero(distinct) < min_visible:
                issues.append(f"{family} {a}/{b}: proposte indistinguibili nella zona richiesta")

    for issue in issues:
        print(issue, file=sys.stderr)
    return not issues


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scratch", type=Path, help="cartella con frame.png e regioni.json")
    try:
        sys.exit(0 if verify(parser.parse_args().scratch) else 1)
    except (OSError, KeyError, ValueError) as error:
        sys.exit(str(error))
