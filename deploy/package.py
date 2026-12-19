"""Build a Linux server release from the Windows tree. No credentials, database or service state."""
import argparse
import hashlib
from pathlib import Path
import tarfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("output", type=Path)
parser.add_argument("--full-forest", action="store_true", help="Include the optional full-size pine mesh")
args = parser.parse_args()
archive = args.output.resolve()
if root in archive.parents:
    raise ValueError("Choose an output outside the source tree")
paths = [*root.glob("*.mjs"), *root.glob("*.json"), root / "requirements.txt"]
for folder in ("deploy","flight_models","public","worlds","scripts/wasm"):
    paths.extend((root / folder).rglob("*"))
paths.extend(root / path for path in (
    "scripts/build-browser-pack.py","scripts/build-client.cjs","scripts/build-client-delta.py","scripts/civilian_fdm.py","scripts/check-online.mjs","scripts/check-fdm.mjs","tests/flight-replay.test.mjs"))
with tarfile.open(archive, "x:gz", compresslevel=2) as out:
    for p in sorted(paths):
        rel = p.relative_to(root).as_posix()
        if not p.is_file() or "__pycache__" in p.parts:
            continue
        if p.is_symlink() or p.suffix.lower() in {".key",".pem",".sqlite",".env",".db",".log",".pyc"} or p.name.startswith(".env"):
            raise ValueError(rel)
        if not args.full_forest and rel == "public/assets/models/pine_tree_01/pine_tree_01.bin":
            continue
        out.add(p, arcname=rel, recursive=False)
with archive.open("rb") as f:
    digest = hashlib.file_digest(f, "sha256").hexdigest()
archive.with_suffix(archive.suffix+".sha256").write_text(digest+"  "+archive.name+"\n",encoding="utf8")
print(digest, archive)
