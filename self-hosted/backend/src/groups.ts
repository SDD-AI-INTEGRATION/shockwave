import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, Post, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import {BadRequestException} from '@nestjs/common';
import type { Pool } from "pg";
import { z } from "zod";
import { checkOrigin, currentUser, validId } from "./access.js";
import { audit, parse, transaction } from "./db.js";
import { menuOptions, pmoAdministratorGroupId } from "./menu-access.js";

const groupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  menus: z.array(z.enum(menuOptions.map(([id]) => id))).max(menuOptions.length)
    .refine((menus) => new Set(menus).size === menus.length),
  edit: z.boolean(),
  approve: z.boolean().default(false),
});
const version = z.number().int().positive();

@Controller("api/admin")
export class GroupsController {
  constructor(@Inject("DB") private readonly db: Pool) {}

  private async admin(req: Request, changes = false) {
    if (changes) checkOrigin(req);
    const user = await currentUser(this.db, req);
    if (user.role !== "admin") throw new ForbiddenException("Khusus administrator.");
    return user;
  }

  @Get("groups") async list(@Req() req: Request) {
    await this.admin(req);
    return { groups: (await this.db.query(
      "SELECT id,name,menus,can_edit AS edit,can_approve AS approve,version,permissions,data_scope,pmo_authority,master_unit_id FROM access_groups ORDER BY name",
    )).rows };
  }

  @Post("groups") async create(@Req() req: Request, @Body() body: unknown) {
    const user = await this.admin(req, true);
    const group = parse(groupSchema.extend({master_unit_id:z.uuid()}), body);
    return transaction(this.db, async (client) => {
      if(!(await client.query('SELECT 1 FROM master_units WHERE id=$1 AND active',[group.master_unit_id])).rowCount)throw new BadRequestException('Department aktif diperlukan.');
      const { rows: [row] } = await client.query<{ id: string }>(
        "INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id",
        [group.name, group.menus, group.edit, group.edit && group.approve,group.master_unit_id],
      );
      if (!row) throw new ConflictException("Nama grup sudah dipakai.");
      await audit(client, user, "group.created", row.id);
      return row;
    });
  }

  @Put("groups/:id") async update(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    const user = await this.admin(req, true);
    const group = parse(groupSchema.extend({ version }), body);
    validId(id);
    if(id===pmoAdministratorGroupId)throw new ForbiddenException('Grup bawaan tidak dapat diubah.');
    try {
      return await transaction(this.db, async (client) => {
        const result = await client.query(
          "UPDATE access_groups SET name=$1,menus=$2,can_edit=$3,can_approve=$4,permissions=rbac_reconcile_permissions(permissions,menus,$2,$3),version=version+1 WHERE id=$5 AND version=$6",
          [group.name, group.menus, group.edit, group.edit && group.approve, id, group.version],
        );
        if (!result.rowCount) throw new ConflictException("Grup berubah. Muat ulang sebelum menyimpan.");
        await audit(client, user, "group.updated", id);
        return { success: true };
      });
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new ConflictException("Nama grup sudah dipakai.");
      throw error;
    }
  }

  @Delete("groups/:id") async remove(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    const user = await this.admin(req, true);
    const before = parse(z.object({ version }), body);
    validId(id);
    if(id===pmoAdministratorGroupId)throw new ForbiddenException('Grup bawaan tidak dapat diubah.');
    try {
      return await transaction(this.db, async (client) => {
        const result = await client.query("DELETE FROM access_groups WHERE id=$1 AND version=$2", [id, before.version]);
        if (!result.rowCount) throw new ConflictException("Grup berubah. Muat ulang sebelum menghapus.");
        await audit(client, user, "group.deleted", id);
        return { success: true };
      });
    } catch (error) {
      if ((error as { code?: string }).code === "23503")
        throw new ConflictException("Pindahkan anggota grup sebelum menghapusnya.");
      throw error;
    }
  }

  @Put("users/:id/group") async assign(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    const actor = await this.admin(req, true);
    const { group_id } = parse(z.object({ group_id: z.uuid().nullable() }), body);
    try {
      return await transaction(this.db, async (client) => {
        const result = await client.query(
          "UPDATE users SET access_group_id=$1 WHERE id=$2 AND role<>'admin' RETURNING id", [group_id, validId(id)],
        );
        if (!result.rowCount) throw new NotFoundException("Pengguna non-admin tidak ditemukan.");
        await audit(client, actor, "group.assigned", id);
        return { success: true };
      });
    } catch (error) {
      if ((error as { code?: string }).code === "23503") throw new NotFoundException("Grup tidak ditemukan.");
      throw error;
    }
  }
}
