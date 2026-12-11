"""Controlla gli zip di skill prima di caricarli su claude.ai.

Uso: python3 controlla_zip.py <zip> [<zip> ...]
Regole (dagli errori veri di claude.ai, 2026-12-10): un solo SKILL.md, al massimo 200 voci,
una sola cartella in cima con lo stesso nome della skill, name [a-z0-9-] <= 64 senza
"claude"/"anthropic", description 1-1024 caratteri, nessuno zip dentro lo zip, nomi non ASCII salvati come UTF-8.
"""
import os
import re
import sys
import zipfile


def frontmatter(text):
    m = re.match(r"---\r?\n(.*?)\r?\n---", text, re.S)
    if not m:
        return {}
    out, key = {}, None
    for line in m.group(1).splitlines():
        kv = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if kv:
            key, val = kv.group(1), kv.group(2).strip()
            out[key] = "" if val in (">", "|", ">-", "|-") else val.strip("\"'")
        elif key and line.startswith((" ", "\t")):
            out[key] = (out[key] + " " + line.strip()).strip()
    return out


def check(path):
    z = zipfile.ZipFile(path)
    entries = z.infolist()
    files = [i for i in entries if not i.is_dir()]
    problems = []
    skills = [i.filename for i in files if os.path.basename(i.filename) == "SKILL.md"]
    if len(skills) != 1:
        problems.append(f"{len(skills)} SKILL.md")
    if len(entries) > 200:
        problems.append(f"{len(entries)} voci (max 200)")
    tops = {i.filename.split("/")[0] for i in entries}
    if len(tops) != 1:
        problems.append(f"{len(tops)} cartelle in cima")
    nested = [i.filename for i in files if i.filename.lower().endswith((".zip", ".skill"))]
    if nested:
        problems.append(f"{len(nested)} zip dentro lo zip (non ammessi)")
    badenc = [i.filename for i in entries if not i.filename.isascii() and not i.flag_bits & 0x800]
    if badenc:
        problems.append(f"{len(badenc)} nomi non UTF-8 (rifai lo zip con Python zipfile)")
    fm = frontmatter(z.read(skills[0]).decode("utf-8")) if len(skills) == 1 else {}
    name, desc = fm.get("name", ""), fm.get("description", "")
    if not re.fullmatch(r"[a-z0-9-]{1,64}", name) or "claude" in name or "anthropic" in name:
        problems.append(f"name non valido: {name!r}")
    if len(tops) == 1 and name and tops != {name}:
        problems.append(f"cartella {tops.pop()!r} diversa da name {name!r}")
    if not 0 < len(desc) <= 1024:
        problems.append(f"description di {len(desc)} caratteri")
    if "<" in desc or ">" in desc:
        problems.append("description con < o >")
    status = "OK " if not problems else "BAD"
    print(f"{status} {os.path.basename(path):28} voci={len(entries)} name={name} desc={len(desc)} "
          f"{os.path.getsize(path) // 1024}KB {'; '.join(problems)}")
    return not problems


if __name__ == "__main__":
    results = [check(p) for p in sys.argv[1:]]
    sys.exit(0 if results and all(results) else 1)
