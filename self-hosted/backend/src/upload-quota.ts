import {QuotaExceeded} from './quota-response.js';
import type {PoolClient} from 'pg';
import {positiveSetting} from './limits.js';

// Caller holds the transaction through object creation or workspace document update.
export async function checkUploadQuota(c:PoolClient,user:string,project:string|null,files:number,bytes:number,ocr:boolean,projectBytes=bytes) {
  await c.query('SELECT pg_advisory_xact_lock(736492019)');
  const {rows:[usage]} = await c.query(`SELECT
    count(*) FILTER (WHERE uploaded_by=$1 AND created_at>now()-interval '1 hour') +
      (SELECT coalesce(sum(resource_id::int),0) FROM audit_logs WHERE action='logbook.files.uploaded' AND user_id=$1 AND created_at>now()-interval '1 hour') +
      (SELECT coalesce(sum(resource_id::int),0) FROM audit_logs WHERE action='workspace.images.uploaded' AND user_id=$1 AND created_at>now()-interval '1 hour') +
      (SELECT count(*) FROM portfolio_snapshot_files f JOIN portfolio_snapshots s ON s.id=f.snapshot_id WHERE s.created_by=$1 AND s.created_at>now()-interval '1 hour') AS hourly,
    CASE WHEN $2::uuid IS NULL THEN (SELECT coalesce(sum(size_bytes),0) FROM portfolio_snapshot_files)
      ELSE coalesce(sum(size_bytes) FILTER (WHERE project_id=$2),0) +
      (SELECT coalesce(sum(attachment_bytes),0) FROM workspace_documents WHERE project_id=$2) END AS project_bytes,
    coalesce(sum(size_bytes),0) +
      (SELECT coalesce(sum(attachment_bytes),0) FROM workspace_documents) +
      (SELECT coalesce(sum(size_bytes),0) FROM portfolio_snapshot_files) AS total_bytes,
    count(*) FILTER (WHERE status IN ('queued','processing') AND deleted_at IS NULL) AS queue FROM documents`,[user,project]);
  if ((files>0 && Number(usage.hourly)+files>positiveSetting('UPLOAD_FILES_PER_HOUR',120)) ||
      (ocr && Number(usage.queue)>=positiveSetting('OCR_QUEUE_LIMIT',1000)) ||
      (bytes>0 && Number(usage.total_bytes)+bytes>positiveSetting('UPLOAD_GLOBAL_BYTES',107374182400)) ||
      (projectBytes>0 && project!==null&&Number(usage.project_bytes)+projectBytes>positiveSetting('UPLOAD_PROJECT_BYTES',10737418240)))
    throw new QuotaExceeded('Kuota unggahan atau antrean OCR penuh.',60);
}
