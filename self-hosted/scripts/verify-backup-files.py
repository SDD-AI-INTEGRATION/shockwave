"""Check the updater tar on stdin against restored PostgreSQL storage metadata."""
import hashlib
import json
from pathlib import PurePosixPath
import sys
import tarfile

expected = json.load(open(sys.argv[1], encoding="utf-8"))
seen = set()
with tarfile.open(fileobj=sys.stdin.buffer, mode="r|*") as archive:
    for item in archive:
        path = PurePosixPath(item.name)
        if item.isdir():
            continue
        if not item.isfile() or len(path.parts) != 1 or path.name in seen:
            raise SystemExit("Unexpected archive member")
        stream = archive.extractfile(item)
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if expected.get(path.name) != digest:
            raise SystemExit("Object checksum mismatch or orphan object")
        seen.add(path.name)
if seen != set(expected):
    raise SystemExit("Database references a missing object")
print(f"Verified {len(seen)} document checksums")
