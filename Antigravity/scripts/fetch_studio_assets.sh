#!/usr/bin/env bash
# Reproducible offline Studio asset fetcher & dictionary compiler for Civilight 0.8.1+ (Antigravity).
# Run from the civilight-android repo root:
#   bash Antigravity/scripts/fetch_studio_assets.sh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LIBS_DIR="$ROOT_DIR/app/libs"
ASSETS_DIR="$ROOT_DIR/app/src/main/assets"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/civilight_studio_assets.XXXXXX")"
trap 'rm -rf "$TMP_DIR"' EXIT

mkdir -p "$LIBS_DIR" "$ASSETS_DIR"

echo "==> [1/4] Downloading Sherpa-ONNX v2.0.3 Android AAR (~50 MB)..."
curl -fL "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.3/sherpa-onnx-2.0.3.aar" \
  -o "$LIBS_DIR/sherpa-onnx-2.0.3.aar"

echo "==> [2/4] Downloading Korean VITS Neural TTS model (vits-mimic3-ko_KO-kss_low, ~63 MB)..."
curl -fL "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-mimic3-ko_KO-kss_low.tar.bz2" \
  -o "$TMP_DIR/ko-tts.tar.bz2"
rm -rf "$ASSETS_DIR/sherpa-tts" && mkdir -p "$ASSETS_DIR/sherpa-tts"
tar -xjf "$TMP_DIR/ko-tts.tar.bz2" -C "$ASSETS_DIR/sherpa-tts" --strip-components=1
rm -f "$ASSETS_DIR/sherpa-tts/README.md" "$ASSETS_DIR/sherpa-tts"/*.py "$ASSETS_DIR/sherpa-tts"/*.sh

echo "==> [3/4] Downloading Korean Zipformer ASR model (sherpa-onnx-zipformer-korean-2024-06-24, Full FP32 ~277 MB)..."
curl -fL "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-zipformer-korean-2024-06-24.tar.bz2" \
  -o "$TMP_DIR/ko-asr.tar.bz2"
rm -rf "$ASSETS_DIR/sherpa-asr" && mkdir -p "$ASSETS_DIR/sherpa-asr"
tar -xjf "$TMP_DIR/ko-asr.tar.bz2" -C "$ASSETS_DIR/sherpa-asr" --strip-components=1
# Remove duplicate int8 weights and test wavs; keep full-precision fp32 weights for maximum Korean accuracy.
rm -rf "$ASSETS_DIR/sherpa-asr"/*.int8.onnx "$ASSETS_DIR/sherpa-asr/test_wavs"

echo "==> [4/4] Building 365k-entry offline Korean dictionary & synonym SQLite DB (korean_dict.db, ~83 MB)..."
curl -fL "https://raw.githubusercontent.com/acidsound/korean_wordlist/master/korean_dictionary1.json" \
  -o "$TMP_DIR/korean_dictionary1.json"
curl -fL "https://raw.githubusercontent.com/acidsound/korean_wordlist/master/korean_dictionary2.json" \
  -o "$TMP_DIR/korean_dictionary2.json"
curl -fL "https://raw.githubusercontent.com/garfieldnate/kengdic/master/kengdic.tsv" \
  -o "$TMP_DIR/kengdic.tsv"

python3 - "$TMP_DIR" "$ASSETS_DIR/korean_dict.db" <<'PY'
import ast, html, os, re, sqlite3, sys
from collections import defaultdict

TMP, OUT = sys.argv[1], sys.argv[2]
if os.path.exists(OUT):
    os.remove(OUT)

keng = {}
gloss_to_words = defaultdict(list)
HANGUL_PURE = re.compile(r"^[가-힣]{2,10}$")

with open(f"{TMP}/kengdic.tsv", "r", encoding="utf-8", errors="ignore") as f:
    f.readline()
    for line in f:
        parts = line.rstrip("\n").split("\t")
        if len(parts) < 4:
            continue
        surf, hanja, gloss = parts[1].strip(), parts[2].strip(), parts[3].strip()
        if not surf or len(surf) > 24:
            continue
        if surf not in keng:
            keng[surf] = (hanja, gloss)
        else:
            eh, eg = keng[surf]
            if not eh and hanja:
                eh = hanja
            if gloss and gloss not in eg and len(eg) < 80:
                eg = f"{eg}; {gloss}" if eg else gloss
            keng[surf] = (eh, eg)
        if HANGUL_PURE.match(surf) and gloss:
            pg = gloss.split(";")[0].split(",")[0].strip().lower()
            if 3 <= len(pg) <= 28 and len(gloss_to_words[pg]) < 12 and surf not in gloss_to_words[pg]:
                gloss_to_words[pg].append(surf)

TAG_RE = re.compile(r"<[^>]+>")
POS_RE = re.compile(r"［([^］]{1,12})］")
WS_RE = re.compile(r"\s+")
HANGUL_RE = re.compile(r"^[가-힣][가-힣\s\-·^0-9]*$")
XREF_RE = re.compile(r"[=≒⇒→]\s*([가-힣]{2,10})")

conn = sqlite3.connect(OUT)
cur = conn.cursor()
cur.execute("PRAGMA journal_mode = OFF;")
cur.execute("PRAGMA synchronous = OFF;")
cur.execute("PRAGMA temp_store = MEMORY;")
cur.execute("""
CREATE TABLE entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word TEXT NOT NULL,
    pos TEXT NOT NULL,
    hanja TEXT NOT NULL,
    definition TEXT NOT NULL,
    gloss TEXT NOT NULL,
    synonyms TEXT NOT NULL
);
""")

seen, batch, total = set(), [], 0
for fname in ("korean_dictionary1.json", "korean_dictionary2.json"):
    with open(f"{TMP}/{fname}", "r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                obj = ast.literal_eval(line)
            except Exception:
                continue
            word = str(obj.get("word", "")).strip()
            raw = str(obj.get("raw", ""))
            if not word or not HANGUL_RE.match(word) or len(word) > 24:
                continue
            text = html.unescape(raw).replace("<BR>", "\n").replace("<br>", "\n")
            pos_matches = POS_RE.findall(text)
            pos = next((pm for pm in pos_matches if pm in ("명사", "동사", "형용사", "부사", "관형사", "감탄사", "대명사", "수사", "조사", "의존 명사", "보조 동사", "보조 형용사", "접사", "어미", "옛말")), pos_matches[0] if pos_matches else "")
            clean = WS_RE.sub(" ", TAG_RE.sub(" ", text)).strip()
            if not clean:
                continue
            if len(clean) > 360:
                clean = clean[:357].rstrip() + "…"
            key = (word, pos, clean[:40])
            if key in seen:
                continue
            seen.add(key)
            hanja, gloss = keng.get(word, ("", ""))
            syns = []
            for m in XREF_RE.findall(clean):
                if m != word and m not in syns:
                    syns.append(m)
            if gloss:
                pg = gloss.split(";")[0].split(",")[0].strip().lower()
                for cand in gloss_to_words.get(pg, ()):
                    if cand != word and cand not in syns:
                        syns.append(cand)
                        if len(syns) >= 8:
                            break
            batch.append((word, pos, hanja, clean, gloss, ", ".join(syns[:8])))
            if len(batch) >= 10000:
                cur.executemany("INSERT INTO entries(word, pos, hanja, definition, gloss, synonyms) VALUES (?, ?, ?, ?, ?, ?)", batch)
                total += len(batch)
                batch.clear()

if batch:
    cur.executemany("INSERT INTO entries(word, pos, hanja, definition, gloss, synonyms) VALUES (?, ?, ?, ?, ?, ?)", batch)
    total += len(batch)

cur.execute("CREATE INDEX idx_entries_word ON entries(word);")
conn.commit()
cur.execute("VACUUM;")
conn.close()
print(f"Compiled {OUT}: {total:,} entries ({os.path.getsize(OUT) / (1024*1024):.1f} MB)")
PY

echo "==> Done! Studio assets are ready:"
du -sh "$LIBS_DIR" "$ASSETS_DIR/sherpa-tts" "$ASSETS_DIR/sherpa-asr" "$ASSETS_DIR/korean_dict.db"
