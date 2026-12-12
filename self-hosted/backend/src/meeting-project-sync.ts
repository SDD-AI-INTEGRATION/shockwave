import { ConflictException } from "@nestjs/common";
import type { PoolClient } from "pg";
import type { AccessibleProject } from "./access.js";
import { trackerStatus } from "./actions.js";
import { audit } from "./db.js";
import { reviewText, type Review } from "./pmo-models.js";
import { lockWorkflowScope, workflowScope } from "./project-workflow.js";
import type { User } from "./security.js";

type MeetingSnapshot = AccessibleProject & { previous_review_health?: Review["health"] };
type MeetingEntry = {
  snapshot: MeetingSnapshot;
  previous_notes: string;
  review: Review;
};

/** One carry-forward implementation for new meetings and newly included UUIDs.
 * Existing draft entries are restored verbatim instead of being initialized again. */
export async function initializeMeetingProject(
  client: PoolClient,
  project: AccessibleProject,
  previousId: string | null,
): Promise<MeetingEntry> {
  const previous = previousId
    ? (await client.query<MeetingEntry>(
      `SELECT mp.review,mp.previous_notes,mp.snapshot FROM corporate_meeting_projects mp
       JOIN corporate_meetings m ON m.id=mp.meeting_id
       WHERE mp.meeting_id=$1 AND mp.project_id=$2 AND NOT mp.inactive AND m.status='final'`,
      [previousId, project.id],
    )).rows[0]
    : undefined;
  const previousReview = previous?.review;
  const previousHealth = previousReview?.review === "unchanged"
    ? previous?.snapshot.previous_review_health ?? previousReview.health
    : previousReview?.health;
  // Closing an action in the tracker remains authoritative for new carry-forward.
  const tracked = await trackerStatus(client, (previousReview?.actions || []).map(action => action.id));
  const review: Review = {
    review: "pending",
    health: previousHealth ?? "unrated",
    summary: "",
    items: [],
    actions: (previousReview?.actions || [])
      .map(action => ({
        ...action,
        carried: true,
        status: (tracked.get(action.id) as typeof action.status) || action.status,
      }))
      .filter(action => action.status !== "done" && (action.status as string) !== "cancelled"),
  };
  return {
    snapshot: { ...project, previous_review_health: previousHealth },
    previous_notes: previousReview
      ? previousReview.review === "unchanged"
        ? previous?.previous_notes || reviewText(previousReview)
        : reviewText(previousReview)
      : "",
    review,
  };
}

export async function syncMeetingProjectQueue(client:PoolClient,meeting:{id:string;previous_id:string|null},ids:string[]) {
  const { rows: projects } = await client.query<AccessibleProject>(
    `SELECT p.*,u.name AS manager_name FROM projects p JOIN users u ON u.id=p.manager_id
     WHERE p.id=ANY($1::uuid[]) AND p.archived_at IS NULL`, [ids],
  );
  const byId = new Map(projects.map(project => [project.id, project]));
  if (byId.size !== ids.length)
    throw new ConflictException("Cakupan proyek berubah. Muat ulang sebelum menyimpan.");
  const { rows: existingRows } = await client.query<{
    project_id: string; snapshot: MeetingSnapshot;
  }>("SELECT project_id,snapshot FROM corporate_meeting_projects WHERE meeting_id=$1", [meeting.id]);
  const existing = new Map(existingRows.map(row => [row.project_id, row]));
  let queueChanged = Boolean((await client.query(
    `UPDATE corporate_meeting_projects SET inactive=true
     WHERE meeting_id=$1 AND NOT inactive AND NOT(project_id=ANY($2::uuid[]))`,
    [meeting.id, ids],
  )).rowCount);
  for (const [index, id] of ids.entries()) {
    const project = byId.get(id)!;
    const prior = existing.get(id);
    if (prior) {
      const snapshot: MeetingSnapshot = { ...project };
      if (Object.hasOwn(prior.snapshot, "previous_review_health"))
        snapshot.previous_review_health = prior.snapshot.previous_review_health;
      const updated = await client.query(
        `UPDATE corporate_meeting_projects SET snapshot=$3,inactive=false,scope_order=$4
         WHERE meeting_id=$1 AND project_id=$2
           AND (inactive OR scope_order<>$4 OR snapshot IS DISTINCT FROM $3::jsonb)`,
        [meeting.id, id, JSON.stringify(snapshot), index + 1],
      );
      queueChanged ||= Boolean(updated.rowCount);
    } else {
      const entry = await initializeMeetingProject(client, project, meeting.previous_id);
      await client.query(
        `INSERT INTO corporate_meeting_projects(meeting_id,project_id,snapshot,previous_notes,review,scope_order)
         VALUES($1,$2,$3,$4,$5,$6)`,
        [meeting.id, id, JSON.stringify(entry.snapshot), entry.previous_notes, JSON.stringify(entry.review), index + 1],
      );
      queueChanged = true;
    }
  }
  return queueChanged;
}

/** Call within the same transaction as the scope/project mutation. Callers take
 * the workflow lock before their project/module locks; reacquiring it is harmless.
 * Inactive rows retain confidential review history and still participate in ACL. */
export async function syncWorkflowMeetings(client: PoolClient, actor: User | null) {
  await lockWorkflowScope(client);
  if (!(await client.query("SELECT 1 FROM project_workflow_scope WHERE singleton")).rowCount) return { changed: 0 };
  await client.query("SELECT pg_advisory_xact_lock(hashtext('corporate-meeting-calendar'))");
  const { rows: meetings } = await client.query<{
    id: string; previous_id: string | null; created_by: string; review_project_ids:string[]|null;
    name: string; email: string; role: User["role"];
  }>(`SELECT m.id,m.previous_id,m.created_by,m.review_project_ids,u.name,u.email,u.role
      FROM corporate_meetings m JOIN users u ON u.id=m.created_by
      WHERE m.status='draft' ORDER BY m.id FOR UPDATE OF m`);
  const scopes = new Map<string, Awaited<ReturnType<typeof workflowScope>>>();
  let changed = 0;
  for (const meeting of meetings) {
    let scope = scopes.get(meeting.created_by);
    if (!scope) {
      scope = await workflowScope(client, {
        id: meeting.created_by, name: meeting.name, email: meeting.email, role: meeting.role,
      });
      scopes.set(meeting.created_by, scope);
    }
    const eligible=new Set(scope.projectIds);
    const ids=meeting.review_project_ids?.filter(id=>eligible.has(id))??scope.projectIds;
    const queueChanged=await syncMeetingProjectQueue(client,meeting,ids);
    if (!queueChanged) continue;
    await client.query("UPDATE corporate_meetings SET version=version+1 WHERE id=$1", [meeting.id]);
    if(actor)await audit(client, actor, "meeting.scope_synced", meeting.id);
    else await client.query("INSERT INTO audit_logs(user_id,action,resource_id) VALUES(NULL,'meeting.scope_synced',$1)",[meeting.id]);
    changed++;
  }
  return { changed };
}
