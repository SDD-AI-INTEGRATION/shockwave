"""Check the updater tar on stdin against restored PostgreSQL storage metadata."""
import hashlib
import json
from pathlib import PurePosixPath
import sys
import tarfile

with open(sys.argv[1], encoding="utf-8") as metadata:
    expected = json.load(metadata)
seen = set()
with tarfile.open(fileobj=sys.stdin.buffer, mode="r|*") as archive:
    for item in archive:
        path = PurePosixPath(item.name)
        if item.isdir():
            continue
        key=str(path)
        valid_path=(len(path.parts)==1 or len(path.parts)==2 and path.parts[0]=="quarantine")
        if not item.isfile() or not valid_path or key in seen:
            raise SystemExit("Unexpected archive member")
        stream = archive.extractfile(item)
        if stream is None:
            raise SystemExit("Archive member cannot be read")
        with stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if expected.get(key) != digest:
            raise SystemExit("Object checksum mismatch or orphan object")
        seen.add(key)
if seen != set(expected):
    raise SystemExit("Database references a missing object")
print(f"Verified {len(seen)} document checksums")
