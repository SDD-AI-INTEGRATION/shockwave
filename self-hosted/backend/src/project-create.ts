import type { PoolClient } from "pg";
import type { z } from "zod";
import { audit } from "./db.js";
import type { importedProjectSchema, projectSchema, User } from "./security.js";

type ProjectInput = z.output<typeof projectSchema> & Partial<z.output<typeof importedProjectSchema>>;

export async function insertProject(client: PoolClient, user: User, project: ProjectInput) {
  const { rows: [row] } = await client.query(
    `INSERT INTO projects(code,name,customer,description,status,start_date,end_date,progress,manager_id,pillar,sub_pillar,revenue_forecast)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [project.code, project.name, project.customer, project.description, project.status,
      project.start_date, project.end_date, project.progress, user.id,
      project.pillar ?? "", project.sub_pillar ?? "", project.revenue_forecast ?? 0],
  );
  await client.query("INSERT INTO progress_updates(project_id,progress,user_id) VALUES($1,$2,$3)", [row.id, project.progress, user.id]);
  await audit(client, user, "project.created", row.id);
  return row;
}
