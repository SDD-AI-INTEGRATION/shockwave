#!/usr/bin/env bash
# CI only: exercise the Debian updater's GPG backup format using synthetic data.
set -Eeuo pipefail
umask 077
[[ "${CI:-}" == true && "${COMPOSE_PROJECT_NAME:-}" == sw-capacity ]] || {
  echo "Refusing non-CI or non-capacity deployment" >&2; exit 1;
}
cd "$(dirname "$0")/../../.."
source_stack=(docker compose -p sw-capacity -f self-hosted/compose.production.yaml)
scratch=$(mktemp -d)
restore_project="shockwave-restore-$(openssl rand -hex 6)"
export RESTORE_PASSWORD="$(openssl rand -hex 24)"
restore_stack=(docker compose -p "$restore_project" -f self-hosted/deploy/compose.restore.yaml)
cleanup() {
  local status=$?
  trap - EXIT
  "${restore_stack[@]}" down --volumes >/dev/null || status=1
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT
started=$(date +%s)
openssl rand -hex 32 > "$scratch/passphrase"
encrypt() {
  gpg --batch --no-tty --pinentry-mode loopback --passphrase-file "$scratch/passphrase" \
    --cipher-algo AES256 --symmetric --output "$scratch/$1"
}
decrypt() {
  gpg --batch --no-tty --pinentry-mode loopback --passphrase-file "$scratch/passphrase" --decrypt "$scratch/$1"
}
# Match the format and commands used by the Debian production updater.
"${source_stack[@]}" exec -T database pg_dump -U shockwave -d shockwave -Fc --no-owner --no-acl | encrypt database.dump.gpg
"${source_stack[@]}" exec -T backend tar -C /app/storage/documents -cf - . | encrypt documents.tar.gpg
(cd "$scratch" && sha256sum database.dump.gpg documents.tar.gpg > SHA256SUMS && sha256sum -c SHA256SUMS)
# A modified archive must fail the same checksum check before any restore.
cp "$scratch/database.dump.gpg" "$scratch/corrupted.gpg"
printf 'tamper' >> "$scratch/corrupted.gpg"
if [[ "$(sha256sum "$scratch/corrupted.gpg" | cut -d' ' -f1)" == "$(sha256sum "$scratch/database.dump.gpg" | cut -d' ' -f1)" ]]; then
  echo "Corruption not detected" >&2; exit 1
fi
backup_seconds=$(( $(date +%s) - started ))
started=$(date +%s)
"${restore_stack[@]}" up -d --wait --wait-timeout 180
decrypt database.dump.gpg | "${restore_stack[@]}" exec -T database pg_restore -U shockwave -d shockwave --no-owner --no-acl --exit-on-error
decrypt documents.tar.gpg | "${restore_stack[@]}" exec -T files tar -C /app/storage/documents -xf -
# Compare deterministic hashes of restored business rows, not just counts.
for table in users projects documents corporate_targets portfolio_snapshots portfolio_snapshot_rows workspace_documents workspace_document_revisions; do
  sql="COPY (SELECT to_jsonb(t)::text FROM public.$table t ORDER BY to_jsonb(t)::text COLLATE \"C\") TO STDOUT"
  before=$("${source_stack[@]}" exec -T database psql -X -q -v ON_ERROR_STOP=1 -U shockwave -d shockwave -c "$sql" | sha256sum | cut -d' ' -f1)
  after=$("${restore_stack[@]}" exec -T database psql -X -q -v ON_ERROR_STOP=1 -U shockwave -d shockwave -c "$sql" | sha256sum | cut -d' ' -f1)
  [[ "$before" == "$after" ]] || { echo "Restored table differs: $table" >&2; exit 1; }
  echo "Restored rows match: $table"
done
# Require nonempty fixtures and validate each stored binary against its DB checksum.
"${restore_stack[@]}" exec -T files node --input-type=module -e '
import pg from "pg";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
const db=new pg.Pool({connectionString:process.env.DATABASE_URL});
try {
  const {rows:[counts]}=await db.query("SELECT (SELECT count(*)::int FROM projects) projects,(SELECT count(*)::int FROM workspace_documents WHERE kind=$$bast$$) bast,(SELECT count(*)::int FROM workspace_document_revisions WHERE kind=$$bast$$) revisions");
  if(counts.projects<1||counts.bast<1||counts.revisions<1)throw Error("Missing persisted synthetic fixtures");
  const {rows}=await db.query("SELECT storage_key,checksum FROM documents");
  if(!rows.length)throw Error("Missing OCR fixtures");
  for(const doc of rows){
    if(!/^[a-f0-9-]{36}\.(pdf|png|jpg)$/.test(doc.storage_key))throw Error("Invalid storage key");
    if(createHash("sha256").update(await readFile("/app/storage/documents/"+doc.storage_key)).digest("hex")!==doc.checksum)throw Error("Restored binary checksum differs");
  }
  console.log(JSON.stringify({...counts,files_verified:rows.length}));
}finally{await db.end();}
'
restore_seconds=$(( $(date +%s) - started ))
printf 'GPG backup/restore passed: backup=%ss restore=%ss\n' "$backup_seconds" "$restore_seconds"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf '### Debian GPG restore drill\n- Backup: %ss\n- Restore: %ss\n- Business rows and binary checksums matched\n' "$backup_seconds" "$restore_seconds" >> "$GITHUB_STEP_SUMMARY"
fi
