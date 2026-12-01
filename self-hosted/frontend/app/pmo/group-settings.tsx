"use client";
import { useEffect, useState } from "react";
import { menuOptions, type GroupPermissions } from "../../../backend/src/menu-access";
import { api, type User } from "./client";
import { Dialog, Field } from "./ui";

type Group = GroupPermissions & { version: number };
type Person = Pick<User, "id" | "name" | "role"> & { access_group_id?: string | null };
const blank: Group = { id: "", name: "", menus: [], edit: false, approve: false, version: 0 };

export function GroupSettings({ users, onUpdated }: { users: Person[]; onUpdated: () => Promise<void> }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [draft, setDraft] = useState<Group | null>(null);
  const [personId, setPersonId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => setGroups((await api("/admin/groups")).groups);
  useEffect(() => { load().catch((failure) => setError(failure.message)); }, []);
  async function save(run: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await run();
      await Promise.all([load(), onUpdated()]);
      setDraft(null);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel pmo-section">
      <div className="pmo-toolbar"><h2>Grup hak akses</h2>
        <button className="primary" onClick={() => { setError(""); setDraft(blank); }}>Grup baru</button>
      </div>
      {groups.map((group) => <div className="pmo-toolbar" key={group.id}>
        <div><strong>{group.name}</strong><p>{group.edit ? "Baca dan kelola" : "Hanya baca"} · {group.menus.length} menu</p></div>
        <button className="secondary" onClick={() => { setError(""); setDraft(group); }}>Edit {group.name}</button>
        <button className="secondary" disabled={busy} onClick={() => {
          if (confirm(`Hapus grup ${group.name}?`))
            void save(() => api(`/admin/groups/${group.id}`, { method: "DELETE", body: JSON.stringify({ version: group.version }) }));
        }}>Hapus {group.name}</button>
      </div>)}
      <form className="pmo-toolbar" onSubmit={(event) => {
        event.preventDefault();
        if (personId) void save(() => api(`/admin/users/${personId}/group`, {
          method: "PUT", body: JSON.stringify({ group_id: groupId || null }),
        }));
      }}>
        <Field label="Pengguna untuk grup" value={personId} options={[["", "Pilih pengguna"],
          ...users.filter((user) => user.role !== "admin").map((user): [string, string] => [user.id, user.name])]}
          onChange={(id) => { setPersonId(id); setGroupId(users.find((user) => user.id === id)?.access_group_id ?? ""); }} />
        <Field label="Grup pengguna" value={groupId} options={[["", "Akses sesuai role bawaan"],
          ...groups.map((group): [string, string] => [group.id, group.name])]}
          onChange={setGroupId} disabled={!personId} />
        <button className="primary" disabled={!personId || busy}>Simpan grup pengguna</button>
      </form>
      {!draft && error && <p className="error" role="alert">{error}</p>}
      {draft && <Dialog title={draft.id ? "Edit grup" : "Grup baru"} onClose={() => { if (!busy) setDraft(null); }}>
        <form onSubmit={(event) => {
          event.preventDefault();
          void save(() => api(draft.id ? `/admin/groups/${draft.id}` : "/admin/groups", {
            method: draft.id ? "PUT" : "POST", body: JSON.stringify(draft),
          }));
        }}>
          <Field label="Nama grup" value={draft.name} maxLength={80} onChange={(name) => setDraft({ ...draft, name })} required />
          <fieldset className="pmo-checkboxes"><legend>Menu yang boleh dibuka</legend>
            {menuOptions.map(([id, name]) => <label key={id}><input type="checkbox" checked={draft.menus.includes(id)}
              onChange={(event) => setDraft({
                ...draft, menus: event.target.checked ? [...draft.menus, id] : draft.menus.filter((menu) => menu !== id),
              })} /> {name}</label>)}
          </fieldset>
          <label className="pmo-check"><input type="checkbox" checked={draft.edit}
            onChange={(event) => setDraft({ ...draft, edit: event.target.checked, approve: event.target.checked && draft.approve })} /> Izinkan perubahan mengikuti role dan akses proyek</label>
          <label className="pmo-check"><input type="checkbox" checked={draft.approve} disabled={!draft.edit}
            onChange={(event) => setDraft({ ...draft, approve: event.target.checked })} /> Izinkan persetujuan dan finalisasi</label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy || !draft.name.trim()}>Simpan grup</button>
        </form>
      </Dialog>}
    </section>
  );
}
