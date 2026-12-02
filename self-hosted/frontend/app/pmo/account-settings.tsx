"use client";
import { useEffect, useState } from "react";
import { accents, defaultAppearance, themes, type Appearance } from "../../../backend/src/appearance";
import { BrandingPanel } from "./document-branding";
import { api, type User } from "./client";

export function useAppearance(userId: string | undefined) {
  const [appearance, setAppearance] = useState<Appearance>(defaultAppearance);
  useEffect(() => {
    let active = true;
    if (userId) api("/auth/preferences").then((value) => { if (active) setAppearance(value); }).catch(() => {});
    else setAppearance(defaultAppearance);
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    document.documentElement.dataset.theme = appearance.theme;
    document.documentElement.dataset.accent = appearance.accent;
    return () => {
      delete document.documentElement.dataset.theme;
      delete document.documentElement.dataset.accent;
    };
  }, [appearance]);
  return [appearance, setAppearance] as const;
}

type Session = { id: string; current: boolean; created_at: string; expires_at: string };
const format = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

export function AccountSettings({ user, appearance, onAppearance }: {
  user: User; appearance: Appearance; onAppearance: (value: Appearance) => void;
}) {
  const [sessions, setSessions] = useState<Session[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api("/auth/sessions").then((value) => { if (active) setSessions(value.sessions); })
      .catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, []);
  async function update(value: Appearance) {
    setBusy(true); setError("");
    try {
      onAppearance(await api("/auth/preferences", { method: "PATCH", body: JSON.stringify(value) }));
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  async function revoke(id: string) {
    if (!confirm("Cabut sesi ini? Perangkat tersebut harus masuk kembali.")) return;
    setBusy(true); setError("");
    try {
      await api(`/auth/sessions/${id}`, { method: "DELETE" });
      setSessions((current) => current?.filter((session) => session.id !== id));
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="account-settings">
    <div className="page-heading"><div><h1>Pengaturan akun</h1><p>Kelola tampilan, keamanan, dan perangkat yang masuk.</p></div></div>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="panel pmo-section">
      <h2>Profil</h2>
      <dl className="detail-grid"><div><dt>Nama</dt><dd>{user.name}</dd></div>
        <div><dt>Email</dt><dd>{user.email}</dd></div>
        <div><dt>Hak akses</dt><dd>{user.access_group?.name ?? { admin: "Admin", pm: "Project Manager", viewer: "Lihat saja" }[user.role]}</dd></div>
      </dl>
    </section>
    <section className="panel pmo-section">
      <h2>Tampilan</h2>
      <div className="settings-options" role="group" aria-label="Tema">
        {themes.map(([id, label]) => <button key={id} className="secondary" disabled={busy} aria-pressed={appearance.theme === id}
          onClick={() => update({ ...appearance, theme: id })}>{label}</button>)}
      </div>
      <div className="settings-options" role="group" aria-label="Warna aksen">
        {accents.map(([id, label, color]) => <button key={id} className="secondary" disabled={busy} aria-pressed={appearance.accent === id}
          onClick={() => update({ ...appearance, accent: id })}><span className="accent-swatch" style={{ background: color }} aria-hidden="true" />{label}</button>)}
      </div>
    </section>
    {user.role === "admin" && <BrandingPanel scope="global" editable />}
    <section className="panel pmo-section">
      <h2>Sesi masuk</h2>
      {sessions ? <ul className="account-sessions">{sessions.map((session) => <li key={session.id}>
        <span>Masuk {format.format(new Date(session.created_at))} WIB</span>
        {session.current ? <span className="pmo-chip">Sesi ini</span> :
          <button className="secondary" disabled={busy} onClick={() => revoke(session.id)}>Cabut sesi</button>}
      </li>)}</ul> : <p role="status">{error ? "Sesi tidak dapat dimuat." : "Memuat sesi…"}</p>}
    </section>
  </div>;
}
