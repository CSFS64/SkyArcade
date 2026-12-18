"""Stage only changed official browser assets in a new, content-pinned release directory."""
import argparse
import hashlib
import json
import re
import shutil
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
p = argparse.ArgumentParser(description=__doc__)
p.add_argument("previous_catalog", type=Path, nargs="+")
p.add_argument("--pack", type=Path, required=True, help="Current SkyArcade.pak from build-browser-pack.py")
p.add_argument("--output", type=Path, default=root / "client-delta")
args = p.parse_args()

def catalog(path):
    text = path.read_text(encoding="utf8").strip()
    if not text.startswith("self.SKY_PACK=") or not text.endswith(";"):
        raise ValueError(f"Not a SkyArcade catalog: {path}")
    item = json.loads(text[len("self.SKY_PACK="):-1])
    if not isinstance(item, dict) or not re.fullmatch(r"[0-9a-f]{16}", item["version"]):
        raise ValueError(f"Invalid catalog: {path}")
    return item

target = catalog(root / "public/preload/catalog.js")
previous = [catalog(path) for path in args.previous_catalog]
if not any(old["version"] != target["version"] for old in previous):
    print("Asset version unchanged; no delta needed.")
    raise SystemExit(0)
if args.pack.stat().st_size != target["size"]:
    raise ValueError("Current pack does not match the catalog size")
previous_rows = [{row[0]: row[4] for row in old["files"]} for old in previous]
output = args.output.resolve()
output.mkdir(parents=True, exist_ok=True)
destination = output / target["version"]
if destination.exists():
    raise ValueError(f"{destination} already exists; prepare a new release directory")
temp = Path(tempfile.mkdtemp(prefix=".delta-", dir=output))
written = {}
try:
    with args.pack.open("rb") as source:
        for path, start, length, _, digest in target["files"]:
            if not re.fullmatch(r"[0-9a-f]{64}", digest) or start < 0 or length <= 0 or start + length > target["size"]:
                raise ValueError(f"Invalid catalog entry: {path}")
            if all(old.get(path) == digest for old in previous_rows) or digest in written:
                continue
            source.seek(start)
            checksum = hashlib.sha256()
            remaining = length
            with (temp / digest).open("xb") as chunk:
                while remaining:
                    data = source.read(min(remaining, 1024 * 1024))
                    if not data:
                        raise ValueError(f"Missing bytes for {path}")
                    checksum.update(data)
                    chunk.write(data)
                    remaining -= len(data)
            if checksum.hexdigest() != digest:
                raise ValueError(f"Pack verification failed: {path}")
            written[digest] = length
    (temp / "manifest.json").write_text(json.dumps({"version": target["version"], "digests": list(written)}), encoding="utf8")
    temp.rename(destination)
    print(f"{target['version']}: {len(written)} changed content objects, {sum(written.values())} bytes")
finally:
    if temp.exists():
        shutil.rmtree(temp)
