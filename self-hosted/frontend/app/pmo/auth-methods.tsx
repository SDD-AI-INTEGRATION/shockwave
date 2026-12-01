"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "./client";
import { Dialog, Field } from "./ui";

export const passkeySupported = () =>
  typeof window !== "undefined" && window.isSecureContext && !!window.PublicKeyCredential;

export async function loginWithPasskey() {
  const { startAuthentication } = await import("@simplewebauthn/browser");
  const optionsJSON = await api("/auth/passkeys/login/options", { method: "POST" });
  const response = await startAuthentication({ optionsJSON });
  return api("/auth/passkeys/login/verify", { method: "POST", body: JSON.stringify(response) });
}

type Key = { id: string; label: string; created_at: string };
export function PasskeySettings() {
  const [keys, setKeys] = useState<Key[]>([]);
  const [available, setAvailable] = useState(false);
  const [action, setAction] = useState<"add" | Key | null>(null);
  const [password, setPassword] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    const [methods, data] = await Promise.all([api("/auth/methods"), api("/auth/passkeys")]);
    setAvailable(methods.passkey && passkeySupported());
    setKeys(data.keys);
  }
  useEffect(() => { load().catch((failure) => setError(failure.message)); }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!action || busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "add") {
        const { startRegistration } = await import("@simplewebauthn/browser");
        const optionsJSON = await api("/auth/passkeys/register/options", {
          method: "POST", body: JSON.stringify({ password, label }),
        });
        const response = await startRegistration({ optionsJSON });
        await api("/auth/passkeys/register/verify", { method: "POST", body: JSON.stringify(response) });
      } else {
        await api(`/auth/passkeys/${encodeURIComponent(action.id)}`, { method: "DELETE", body: JSON.stringify({ password }) });
      }
      setAction(null);
      await load();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setPassword("");
      setBusy(false);
    }
  }
  function edit(next: "add" | Key) {
    setError("");
    setLabel("");
    setPassword("");
    setAction(next);
  }
  return (
    <section className="panel pmo-section">
      <div className="pmo-toolbar">
        <h2>Passkey</h2>
        <button className="primary" disabled={!available || keys.length >= 10} onClick={() => edit("add")}>Tambah passkey</button>
      </div>
      <p className="pmo-hint">Masuk dengan sidik jari, Face ID, PIN, atau kunci keamanan.</p>
      {!available && <p className="pmo-hint">Pendaftaran membutuhkan browser WebAuthn dan alamat HTTPS aplikasi.</p>}
      {!keys.length && <p>Belum ada passkey.</p>}
      {keys.map((key) => <div className="pmo-toolbar" key={key.id}>
        <strong>{key.label}</strong><span>{new Date(key.created_at).toLocaleDateString("id-ID")}</span>
        <button className="secondary" onClick={() => edit(key)}>Hapus {key.label}</button>
      </div>)}
      {!action && error && <p role="alert" className="error">{error}</p>}
      {action && <Dialog title={action === "add" ? "Daftarkan passkey" : "Hapus passkey"}
        onClose={() => { if (!busy) { setAction(null); setPassword(""); } }}>
        <form onSubmit={submit}>
          {action === "add" && <Field label="Nama perangkat" value={label} onChange={setLabel} maxLength={80} required />}
          <Field label="Konfirmasi password" type="password" value={password} onChange={setPassword} maxLength={128} required />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? "Memverifikasi…" : action === "add" ? "Daftar" : "Hapus passkey"}</button>
        </form>
      </Dialog>}
    </section>
  );
}
