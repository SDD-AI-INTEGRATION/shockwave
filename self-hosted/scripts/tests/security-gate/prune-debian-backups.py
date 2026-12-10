"""List old updater backups. Delete only with --apply; always keep the newest."""
import argparse
import datetime as dt
import re
import os
import shutil
from pathlib import Path

args = argparse.ArgumentParser()
args.add_argument("--root", type=Path, required=True)
args.add_argument("--days", type=int, default=90)
args.add_argument("--apply", action="store_true")
opt = args.parse_args()
if os.environ.get("CI") != "true" or opt.root != Path(os.environ.get("BACKUP_ROOT", "/nonexistent")):
    args.error("CI fixture root required")
if opt.days < 1:
    args.error("--days must be positive")
backups = sorted(p for p in opt.root.iterdir() if not p.is_symlink() and p.is_dir()
                 and re.fullmatch(r"\d{8}T\d{6}Z-[a-f0-9]{12}\.[a-zA-Z0-9]+", p.name)
                 and all((p / name).is_file() for name in
                         ("database.dump.gpg", "documents.tar.gpg", "SHA256SUMS")))
cutoff = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=opt.days)
for path in backups[:-1]:
    stamp = dt.datetime.strptime(path.name[:16], "%Y%m%dT%H%M%SZ").replace(tzinfo=dt.timezone.utc)
    if stamp < cutoff:
        print("DELETE" if opt.apply else "DRY-RUN", path)
        if opt.apply:
            shutil.rmtree(path)
