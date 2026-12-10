"""Count rows emitted by pg_restore COPY and compare to the restored database."""
import json
import re
import sys

with open(sys.argv[1], encoding="utf-8") as metadata:
    actual = json.load(metadata)
expected = {}
table = None
for line in sys.stdin.buffer:
    if table is not None:
        if line.rstrip(b"\r\n") == b"\\.":
            table = None
        else:
            expected[table] += 1
    elif match := re.match(rb"^COPY public[.]([a-z_][a-z0-9_]*) [(]", line):
        table = match[1].decode()
        expected[table] = 0
if not {"users", "projects", "documents"} <= expected.keys() or expected != actual:
    raise SystemExit("Table counts differ from the dump or required tables are missing")
print(f"Verified row counts for {len(actual)} tables")
