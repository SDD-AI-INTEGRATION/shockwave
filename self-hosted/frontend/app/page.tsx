"use client";
import { canEdit } from "./pmo/client";
import { useEffect, useState, type FormEvent } from "react";
import { ProjectWorkspace, type ProjectSort } from "./pmo/project-workspace";
import { Dialog } from "./pmo/ui";
import { PmoSuite, PortfolioTools, pmoPages } from "./pmo/suite";
import { LessonsPage } from "./pmo/lessons";
import { AuditPage } from "./pmo/audit";
import { AccountSettings, useAppearance } from "./pmo/account-settings";
import { api, type Project, type User } from "./pmo/client";
import { AdminPanel, ProjectManagement, PasswordPanel } from "./pmo/management";
import { ActionItemsPage, ApprovalsPage } from "./pmo/governance";
import { PortfolioHealthPage, WarningsPanel, WorkloadPage } from "./pmo/insights";
import { AssistantPage, KnowledgePage, NotificationBell } from "./pmo/assistant-page";
import { loginWithPasskey, passkeySupported, PasskeySettings } from "./pmo/auth-methods";
import { mayUse, type Menu as MenuKey } from "../../backend/src/menu-access";
import {
  Activity,
  Archive,
  BookOpen,
  Bot,
  Gauge,
  GitPullRequestArrow,
  ListChecks,
  Stamp,
  UsersRound,
  Wallet,
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  CalendarRange,
  ChartGantt,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Eye,
  EyeOff,
  FileChartColumn,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  ListTree,
  LogOut,
  Menu,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Presentation,
  ScanText,
  Search,
  Settings2,
  ShieldCheck,
  TrendingUp,
  TriangleAlert,
  UserCheck,
  UserCog,
  Sparkles,
  X,
  type LucideIcon,
} from "lucide-react";

type ActivityEvent = {
  id: string;
  action: string;
  created_at: string;
  name: string;
};
const statuses: Record<Project["status"], string> = {
  planning: "Perencanaan",
  active: "Berjalan",
  at_risk: "Perlu perhatian",
  completed: "Selesai",
};
const activityLabels: Record<string, string> = {
  "auth.login": "Masuk ke workspace",
  "project.created": "Membuat proyek baru",
  "project.progress_updated": "Memperbarui progres proyek",
  "project.metadata_updated": "Memperbarui pilar dan pendapatan proyek",
  "module.operations.saved": "Memperbarui WBS, jadwal, dan laporan",
  "module.risks.saved": "Memperbarui register risiko",
  "module.assignments.saved": "Menyimpan surat penunjukan PM",
  "module.mom.saved": "Menyimpan notulen rapat",
  "meeting.created": "Membuat rapat korporat",
  "meeting.updated": "Memperbarui informasi rapat",
  "meeting.reviewed": "Mereview proyek dalam rapat",
  "meeting.finalized": "Memfinalisasi rapat",
  "meeting.deleted": "Menghapus draf rapat",
  "approval.approved": "Menyetujui permintaan",
  "approval.rejected": "Menolak permintaan",
  "approval.cancelled": "Membatalkan permintaan persetujuan",
  "approval.requested.baseline": "Mengajukan persetujuan baseline",
  "approval.requested.weekly_report": "Mengajukan persetujuan laporan mingguan",
  "approval.requested.document": "Mengajukan persetujuan dokumen",
  "approval.requested.change_request": "Mengajukan change request",
  "approval.requested.closure": "Mengajukan penutupan proyek",
  "change_request.created": "Membuat change request",
  "change_request.applied": "Menerapkan change request",
  "action_item.created": "Membuat tindak lanjut",
  "action_item.done": "Menyelesaikan tindak lanjut",
  "action_item.in_progress": "Memperbarui tindak lanjut",
  "billing.created": "Menambah termin penagihan",
  "billing.updated": "Memperbarui termin/invoice/pembayaran",
  "project.contract_updated": "Memperbarui kontrak proyek",
  "document.applied_to_finance": "Menerapkan dokumen ke keuangan proyek",
  "closure.saved": "Memperbarui checklist penutupan",
  "project.closed": "Menutup proyek",
  "assistant.asked": "Bertanya ke Asisten PMO",
};
const projectPageSize = 25;
const projectCompare = new Intl.Collator("id-ID", { numeric: true, sensitivity: "base" });

type NavItem = { name: string; icon: LucideIcon; siteIcon?: string; adminOnly?: boolean };
const navGroups: { label: string; items: NavItem[] }[] = [
  { label: "Korporat", items: [
    { name: "Proyek", icon: FolderKanban, siteIcon: "projects" }, { name: "Corporate Meeting", icon: Presentation, siteIcon: "meetings" },
  ] },
  { label: "PMO", items: [
    { name: "PM Assignment", icon: UserCheck, siteIcon: "assignment" }, { name: "Risk Register", icon: TriangleAlert, siteIcon: "risk" },
    { name: "Laporan", icon: FileChartColumn, siteIcon: "operations" }, { name: "MOM", icon: NotebookPen, siteIcon: "mom" },
    { name: "BAST", siteIcon: "bast", icon: FileChartColumn }, { name: "Lesson Learned", icon: BookOpen, siteIcon: "lesson-learned" },
  ] },
  { label: "Operasional", items: [
    { name: "WBS", icon: ListTree }, { name: "Timeline WBS", icon: ChartGantt },
    { name: "Keuangan & Termin", icon: Wallet }, { name: "Dokumen & OCR", icon: ScanText },
    { name: "Penutupan Proyek", icon: Archive }, { name: "Change Request", icon: GitPullRequestArrow },
  ] },
  { label: "Ringkasan dan insight", items: [
    { name: "Dashboard", icon: LayoutDashboard }, { name: "Timeline", icon: CalendarRange },
    { name: "Portfolio Health", icon: Gauge }, { name: "Kapasitas Resource", icon: UsersRound },
    { name: "Asisten PMO", icon: Bot }, { name: "Knowledge Base", icon: BookOpen },
    { name: "Persetujuan", icon: Stamp }, { name: "Action Items", icon: ListChecks },
  ] },
  { label: "Admin", items: [{ name: "Audit", icon: ShieldCheck, adminOnly: true }] },
  { label: "Pengaturan", items: [
    { name: "Pengaturan akun", icon: KeyRound }, { name: "Pengaturan proyek", icon: Settings2 },
    { name: "Administrasi", icon: UserCog, adminOnly: true },
  ] },
];
const displayPage: Record<string, string> = {
  "Corporate Meeting": "Rapat korporat", "PM Assignment": "Penunjukan PM", "Risk Register": "Daftar risiko",
  "MOM": "Notulen (MOM)", "Laporan": "Operasional",
};
const pageMenus: Record<string, MenuKey> = {
  Dashboard: "projects", Proyek: "projects", Timeline: "projects", "Pengaturan proyek": "projects",
  "Portfolio Health": "portfolio", "Kapasitas Resource": "portfolio", "Asisten PMO": "assistant",
  "Knowledge Base": "closure", "Lesson Learned": "closure", Persetujuan: "approvals", "Corporate Meeting": "meetings",
  "Action Items": "actions", "PM Assignment": "assignments", "Risk Register": "risks",
  MOM: "mom", BAST: "bast", "Change Request": "changes",
  WBS: "operations", "Timeline WBS": "operations", Laporan: "operations",
  "Keuangan & Termin": "finance", "Dokumen & OCR": "documents", "Penutupan Proyek": "closure",
};
function mayOpen(user: User, page: string) {
  if ((page === "Audit" || page === "Administrasi") && user.role !== "admin") return false;
  return user.role === "admin" || page === "Pengaturan akun" ||
    page !== "Administrasi" && (!user.access_group || user.access_group.menus.includes(pageMenus[page]));
}
const date = (v: string) =>
  new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(v));
function Brand({ light = false }: { light?: boolean }) {
  return (
    <div className={`brand ${light ? "light" : ""}`}>
      <span className="brand-icon">
        <img src="/brand/shockwave-mark.png" width="36" height="36" alt="" />
      </span>
      <div>
        Shockwave<span>SDD Project Management Office</span>
      </div>
    </div>
  );
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [initialError, setInitialError] = useState("");
  useEffect(() => {
    api("/auth/me")
      .then((v) => setUser(v.user))
      .catch((e) => {
        if (e.status !== 401)
          setInitialError(
            "Backend belum terhubung. Pastikan layanan API dan PostgreSQL berjalan.",
          );
      })
      .finally(() => setLoading(false));
  }, []);
  if (loading)
    return (
      <div className="loading">
        <Brand />
        <span className="spinner" />
        Menyiapkan workspace…
      </div>
    );
  if(user?.must_change_password)return <PasswordPanel required onDone={()=>setUser(null)}/>;
  return user ? (
    <Workspace user={user.access_group?.edit === false ? { ...user, role: "viewer" } : user} onLogout={() => setUser(null)} />
  ) : (
    <Login onLogin={setUser} initialError={initialError} />
  );
}
function Login({
  onLogin,
  initialError,
}: {
  onLogin: (u: User) => void;
  initialError: string;
}) {
  const [show, setShow] = useState(false),
    [error, setError] = useState(initialError),
    [busy, setBusy] = useState(false);
  const [caps, setCaps] = useState(false);
  const [methods, setMethods] = useState({ google: false, passkey: false });
  useEffect(() => {
    api("/auth/methods").then(setMethods).catch(() => {});
    const url = new URL(window.location.href);
    if (url.searchParams.get("auth") === "google_error") {
      setError("Google SSO gagal. Periksa akun perusahaan atau hubungi administrator.");
      url.searchParams.delete("auth");
      window.history.replaceState(window.history.state, "", url);
    }
  }, []);
  async function alternate(method: "google" | "passkey") {
    setBusy(true);
    setError("");
    try {
      if (method === "google") {
        const { url } = await api("/auth/google/start", { method: "POST" });
        window.location.assign(url);
      } else {
        if (!passkeySupported()) throw new Error("Browser ini tidak mendukung passkey pada alamat aplikasi.");
        const { user } = await loginWithPasskey();
        onLogin(user);
      }
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const data = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: f.get("email"),
          password: f.get("password"),
        }),
      });
      onLogin(data.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-screen">
      <section className="login-brand">
        <img src="/brand/shockwave-dark.png" width="360" height="131" alt="Shockwave" />
        <p>Project Management Office</p>
      </section>
      <section className="login-form-pane" aria-label="Autentikasi">
        <form className="login-form" onSubmit={submit}>
          <header><h1>Masuk</h1><p>Gunakan akun Anda untuk melanjutkan.</p></header>
          <label htmlFor="email">Email
            <input id="email" name="email" type="email" placeholder="nama@perusahaan.com"
              autoComplete="username" maxLength={254} required />
          </label>
          <div>
            <label htmlFor="password">Kata sandi</label>
            <div className="password-field">
              <input id="password" name="password" type={show ? "text" : "password"}
                placeholder="Masukkan kata sandi Anda" autoComplete="current-password" maxLength={128} required
                onKeyDown={(event) => setCaps(event.getModifierState("CapsLock"))}
                onKeyUp={(event) => setCaps(event.getModifierState("CapsLock"))} onBlur={() => setCaps(false)} />
              <button type="button" aria-label={show ? "Sembunyikan password" : "Tampilkan password"} onClick={() => setShow(!show)}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          {caps && <small role="status">Caps Lock menyala.</small>}
          <details className="login-recovery"><summary>Lupa kata sandi?</summary>
            <p>Hubungi administrator PMO untuk mereset kata sandi akun Anda.</p>
          </details>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? "Memverifikasi…" : "Masuk"}</button>
          <div className="login-divider" aria-hidden="true">atau</div>
          <button type="button" className="secondary" disabled={busy}
            onClick={() => methods.google ? alternate("google") : setError("Google SSO belum dikonfigurasi. Hubungi administrator PMO.")}>
            <img src="/brand/google-g.png" width="18" height="18" alt="" /> Masuk dengan Google
          </button>
          <button type="button" className="secondary" disabled={busy}
            onClick={() => methods.passkey ? alternate("passkey") : setError("Passkey memerlukan domain HTTPS yang dikonfigurasi.")}>
            <KeyRound size={17} /> Masuk dengan passkey
          </button>
        </form>
      </section>
    </main>
  );
}
function Workspace({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("shockwave.sidebar.collapsed") === "1");
    } catch {}
  }, []);
  function toggleSidebar() {
    setCollapsed((v) => {
      try {
        localStorage.setItem("shockwave.sidebar.collapsed", v ? "0" : "1");
      } catch {}
      return !v;
    });
  }
  const [appearance, setAppearance] = useAppearance(user.id);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setQuickQuery("");
        setQuickOpen(true);
      }
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);
  const [page, setPage] = useState(() => mayOpen(user, "Proyek") ? "Proyek" : navGroups.flatMap((group) => group.items)
    .find((item) => mayOpen(user, item.name))?.name || "Pengaturan akun"),
    [projects, setProjects] = useState<Project[]>([]),
    [activity, setActivity] = useState<ActivityEvent[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [modal, setModal] = useState(false),
    [selected, setSelected] = useState<Project | null>(null),
    [menu, setMenu] = useState(false);
  const [pendingReviews, setPendingReviews] = useState(0);
  useEffect(() => {
    if (!mayOpen(user, "Corporate Meeting")) return;
    let current = true;
    api("/meetings").then(({ meetings }) => {
      const draft = meetings.find((item: { status: string }) => item.status === "draft");
      if (current) setPendingReviews(draft ? Math.max(0, draft.total - draft.reviewed) : 0);
    }).catch(() => { if (current) setPendingReviews(0); });
    return () => { current = false; };
  }, [page, user]);
  async function load() {
    setError("");
    try {
      const [p, a] = await Promise.all([api("/projects"), api("/activity")]);
      setProjects(p.projects);
      setActivity(a.activity);
    } catch (e) {
      if ((e as { status: number }).status === 401) onLogout();
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [moduleDirty, setModuleDirty] = useState(false),
    [pillars, setPillars] = useState<string[]>([]),
    [sort, setSort] = useState<{ key: ProjectSort; descending: boolean }>({ key: "name", descending: false }),
    [projectPage, setProjectPage] = useState(1);
  useEffect(() => {
    if (!moduleDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [moduleDirty]);
  function navigate(name: string) {
    if (!mayOpen(user, name)) return;
    if (
      moduleDirty &&
      !confirm("Tinggalkan perubahan modul yang belum disimpan?")
    )
      return;
    setPage(name);
    setMenu(false);
    setModuleDirty(false);
    return true;
  }
  const active = projects.filter((p) => p.status === "active").length,
    risk = projects.filter((p) => p.status === "at_risk").length,
    done = projects.filter((p) => p.status === "completed").length;
  const average = projects.length
    ? Math.round(projects.reduce((a, p) => a + p.progress, 0) / projects.length)
    : 0;
  const filtered = projects.filter(
    (p) =>
      (filter === "all" || p.status === filter) &&
      (pillars.length === 0 || pillars.includes(p.pillar?.trim() || "")) &&
      `${p.name} ${p.code} ${p.customer} ${p.pillar || ""} ${p.sub_pillar || ""} ${p.manager_name}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (page === "Proyek") filtered.sort((a, b) => {
    const order = sort.key === "revenue_actual"
      ? Number(a.revenue_actual || 0) - Number(b.revenue_actual || 0)
      : projectCompare.compare(String(a[sort.key] || ""), String(b[sort.key] || ""));
    return (sort.descending ? -order : order) || projectCompare.compare(a.code, b.code);
  });
  const lastProjectPage = Math.max(1, Math.ceil(filtered.length / projectPageSize));
  const currentProjectPage = Math.min(projectPage, lastProjectPage);
  const tableProjects = page === "Dashboard" ? filtered.slice(0, 5)
    : filtered.slice((currentProjectPage - 1) * projectPageSize, currentProjectPage * projectPageSize);
  const selectedIndex = filtered.findIndex((project) => project.id === selected?.id);
  const selectSort = (key: ProjectSort) => {
    setSort((value) => ({ key, descending: value.key === key && !value.descending }));
    setProjectPage(1);
  };
  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" });
      onLogout();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className={`app-shell sw-workspace-shell ${collapsed ? "sidebar-collapsed" : ""}`}>
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <div className="sidebar-head">
          <Brand />
          <button
            className="sidebar-close"
            aria-label="Tutup navigasi"
            onClick={() => setMenu(false)}
          >
            <X size={18} />
          </button>
        </div>
        <nav id="primary-navigation" className="sidebar-nav" aria-label="Navigasi utama">
          {navGroups.map((group) => ({ ...group, items: group.items.filter((item) => mayOpen(user, item.name)) }))
            .filter((group) => group.items.length > 0).map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-label">{group.label}</div>
              {group.items.map(({ name, icon: Icon, siteIcon }) => (
                  <button
                    key={name}
                    title={displayPage[name] ?? name}
                    aria-label={displayPage[name] ?? name}
                    aria-current={page === name ? "page" : undefined}
                    className={page === name ? "selected" : ""}
                    onClick={() => navigate(name)}
                  >
                    {siteIcon ? <span aria-hidden="true" className="sw-nav-icon" style={{ maskImage: `url(/icons/nav-${siteIcon}.svg)` }} /> : <Icon size={18} />}
                    <span className="nav-text">{displayPage[name] ?? name}</span>
                    {name === "Corporate Meeting" && pendingReviews > 0 && <span className="nav-count" title={pendingReviews + " proyek belum ditinjau"}>{pendingReviews}</span>}
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sw-settings-row">
            <button className="sidebar-collapse sw-settings" onClick={() => navigate("Pengaturan akun")} title="Pengaturan">
              <span aria-hidden="true" className="sw-nav-icon sw-settings-icon" /><span>Pengaturan</span>
            </button>
            <NotificationBell />
          </div>
          <button
            className="sidebar-collapse"
            title={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            aria-expanded={!collapsed}
            aria-controls="primary-navigation"
            onClick={toggleSidebar}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            <span>{collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}</span>
          </button>
          <div className="account">
            <span className="avatar">
              {user.name.slice(0, 2).toUpperCase()}
            </span>
            <div>
              <strong>{user.name}</strong>
              <span>
                {user.access_group?.name || (user.role === "admin"
                  ? "Administrator"
                  : user.role === "pm"
                    ? "Project Manager"
                    : "Viewer")}
              </span>
            </div>
            <button title="Keluar" aria-label="Keluar" onClick={logout}>
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      {menu && (
        <button
          className="mobile-scrim"
          aria-label="Tutup navigasi"
          onClick={() => setMenu(false)}
        />
      )}
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="mobile-menu"
              aria-label="Buka navigasi"
              onClick={() => setMenu(true)}
            >
              <Menu size={20} />
            </button>
            <strong className="sw-mobile-page">{displayPage[page] ?? page}</strong>
          </div>
          <div className="top-actions">
            <button className="secondary sw-quick-button" aria-label="Cari proyek atau halaman" onClick={() => { setQuickQuery(""); setQuickOpen(true); }}>
              <Search size={17} /><span>Cari proyek atau halaman</span><kbd>Ctrl K</kbd>
            </button>
            {mayOpen(user, "Asisten PMO") && <button className="primary sw-assistant-button" onClick={() => navigate("Asisten PMO")}>
              <Sparkles size={16} /> Tanya asisten
            </button>}
          </div>
        </header>
        <main className="workspace-main">
          {page === "Audit" ? (
            <AuditPage />
          ) : page === "Portfolio Health" ? (
            <PortfolioHealthPage user={user} />
          ) : page === "Kapasitas Resource" ? (
            <WorkloadPage user={user} />
          ) : page === "Asisten PMO" ? (
            <AssistantPage projects={projects} allowFinance={mayUse(user.access_group, "finance")} />
          ) : page === "Knowledge Base" ? (
            <KnowledgePage />
          ) : page === "Lesson Learned" ? (
            <LessonsPage user={user} onDirty={setModuleDirty} />
          ) : page === "Persetujuan" ? (
            <ApprovalsPage user={user} />
          ) : page === "Action Items" ? (
            <ActionItemsPage projects={projects} user={user} />
          ) : page==="Administrasi"&&user.role==="admin"?<AdminPanel/>:page==="Pengaturan akun"?<><AccountSettings user={user} appearance={appearance} onAppearance={setAppearance}/><PasswordPanel onDone={onLogout}/><PasskeySettings/></>:page==="Pengaturan proyek"?<ProjectManagement projects={projects} user={user} onUpdated={load}/>:pmoPages.includes(page) ? (
            <PmoSuite
              page={page}
              projects={projects}
              user={user}
              onUpdated={load}
              onDirty={setModuleDirty}
            />
          ) : page === "Proyek" ? (
            <>
              {error && <div className="error" role="alert">{error}<button onClick={load}>Coba lagi</button></div>}
              <PortfolioTools projects={projects} filtered={filtered} user={user} onUpdated={load} onCreate={() => setModal(true)}>
                <ProjectWorkspace projects={projects} rows={tableProjects} resultCount={filtered.length}
                  page={currentProjectPage} lastPage={lastProjectPage} onPage={setProjectPage}
                  financial={mayUse(user.access_group, "finance")} filter={filter}
                  onFilter={(value) => { setFilter(value); setProjectPage(1); }}
                  pillars={pillars} onPillars={(value) => { setPillars(value); setProjectPage(1); }}
                  query={query} onQuery={(value) => { setQuery(value); setProjectPage(1); }}
                  sort={sort} onSort={selectSort} onOpen={setSelected} loading={busy}
                  onReset={() => { setPillars([]); setQuery(""); setFilter("all"); setProjectPage(1); }} />
              </PortfolioTools>
            </>
          ) : (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow blue">PROJECT MANAGEMENT OFFICE</div>
                  <h1>
                    {page === "Dashboard"
                      ? "Setiap proyek, dalam kendali."
                      : "Timeline proyek"}
                  </h1>
                  <p>
                    {page === "Dashboard"
                      ? `Halo, ${user.name.split(" ")[0]}. Berikut ringkasan perjalanan proyek Anda.`
                      : "Pantau rentang waktu dan jadwal penyelesaian setiap proyek."}
                  </p>
                </div>
                {canEdit(user) && (
                  <button className="primary" onClick={() => setModal(true)}>
                    <Plus size={17} /> Proyek baru
                  </button>
                )}
              </div>
              {error && (
                <div className="error" role="alert">
                  {error}
                  <button onClick={load}>Coba lagi</button>
                </div>
              )}
              {page === "Dashboard" && (
                <>
                  <section className="hero-panel">
                    <div>
                      <div className="eyebrow">
                        <span className="live-dot" /> PORTFOLIO PULSE
                      </div>
                      <h2>
                        Rencana yang jelas.
                        <br />
                        Eksekusi yang terukur.
                      </h2>
                      <p>
                        Pantau progres, temukan prioritas, dan terus bergerak
                        maju.
                      </p>
                      <button onClick={() => setPage("Proyek")}>
                        Jelajahi portofolio <ArrowRight size={16} />
                      </button>
                    </div>
                    <div className="hero-metric">
                      <div
                        className="progress-ring"
                        style={{
                          background: `conic-gradient(#78AAFF ${average * 3.6}deg,rgba(255,255,255,.12) 0)`,
                        }}
                      >
                        <div>
                          <strong>
                            {average}
                            <span>%</span>
                          </strong>
                          <small>Rata-rata progres</small>
                        </div>
                      </div>
                      <span>{projects.length} proyek dalam workspace</span>
                    </div>
                    <span className="hero-orbit orbit-one" />
                    <span className="hero-orbit orbit-two" />
                  </section>
                  <section className="stats-grid">
                    {[
                      {
                        label: "Total proyek",
                        value: projects.length,
                        icon: BriefcaseBusiness,
                        note: "Seluruh portofolio",
                        tone: "blue",
                      },
                      {
                        label: "Sedang berjalan",
                        value: active,
                        icon: Activity,
                        note: "Dalam tahap eksekusi",
                        tone: "green",
                      },
                      {
                        label: "Perlu perhatian",
                        value: risk,
                        icon: TriangleAlert,
                        note: "Prioritaskan tindak lanjut",
                        tone: "amber",
                      },
                      {
                        label: "Proyek selesai",
                        value: done,
                        icon: Check,
                        note: "Pencapaian bersama",
                        tone: "violet",
                      },
                    ].map(({ label, value, icon: Icon, note, tone }) => (
                      <article className="stat" key={label}>
                        <div>
                          <span>{label}</span>
                          <span className={`stat-icon ${tone}`}>
                            <Icon size={18} />
                          </span>
                        </div>
                        <strong>
                          {busy ? "—" : String(value).padStart(2, "0")}
                        </strong>
                        <small>{note}</small>
                      </article>
                    ))}
                  </section>
                  {mayUse(user.access_group, "portfolio") && <WarningsPanel />}
                </>
              )}
              <div className={page === "Dashboard" ? "content-grid" : ""}>
                <section className="panel project-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>
                        {page === "Timeline" ? "Jadwal proyek" : "Proyek Anda"}
                        <span className="count-pill">{projects.length}</span>
                      </h2>
                      <p>
                        {page === "Timeline"
                          ? "Rentang pelaksanaan berdasarkan tanggal rencana."
                          : "Perkembangan terbaru di seluruh portofolio."}
                      </p>
                    </div>
                    {page === "Dashboard" && (
                      <button
                        className="text-button"
                        onClick={() => setPage("Proyek")}
                      >
                        Lihat semua <ArrowUpRight size={15} />
                      </button>
                    )}
                  </div>
                  <div className="table-toolbar">
                    <div className="filter-tabs">
                      {[
                        { value: "all", label: "Semua proyek" },
                        { value: "active", label: "Berjalan" },
                        { value: "at_risk", label: "Perhatian" },
                        { value: "planning", label: "Perencanaan" },
                        { value: "completed", label: "Selesai" },
                      ].map((f) => (
                        <button
                          key={f.value}
                          className={filter === f.value ? "active" : ""}
                          aria-pressed={filter === f.value}
                          onClick={() => { setFilter(f.value); setProjectPage(1); }}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <div className="search">
                      <Search size={16} />
                      <input
                        aria-label="Cari proyek"
                        placeholder="Cari proyek…"
                        value={query}
                        onChange={(e) => { setQuery(e.target.value); setProjectPage(1); }}
                      />
                    </div>
                  </div>
                  {busy ? (
                    <div className="empty">
                      <span className="spinner" />
                      Memuat proyek…
                    </div>
                  ) : filtered.length === 0 ? (
                    <div className="empty">
                      <span className="empty-icon">
                        <FolderKanban size={29} />
                      </span>
                      <h3>
                        {projects.length
                          ? "Tidak ada proyek yang sesuai"
                          : "Proyek besar dimulai dari satu langkah."}
                      </h3>
                      <p>
                        {projects.length
                          ? "Coba kata kunci atau filter lainnya."
                          : "Buat proyek pertama untuk mulai memantau progres tim."}
                      </p>
                      {!projects.length && canEdit(user) && (
                        <button
                          className="primary"
                          onClick={() => setModal(true)}
                        >
                          <Plus size={16} /> Buat proyek pertama
                        </button>
                      )}
                    </div>
                  ) : page === "Timeline" ? (
                    <div className="timeline-list">
                      {filtered.map((p) => (
                        <button key={p.id} onClick={() => setSelected(p)}>
                          <div>
                            <strong>{p.name}</strong>
                            <span className={`status ${p.status}`}>
                              {statuses[p.status]}
                            </span>
                          </div>
                          <p>
                            <CalendarDays size={14} />
                            {date(p.start_date)}
                            <ArrowRight size={14} />
                            {date(p.end_date)}
                          </p>
                          <div className="progress-track">
                            <i style={{ width: `${p.progress}%` }} />
                          </div>
                          <small>{p.progress}% terealisasi</small>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>NAMA PROYEK</th>
                            <th>STATUS</th>
                            <th>PROGRES</th>
                            <th>TARGET SELESAI</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {tableProjects.map((p) => (
                              <tr key={p.id}>
                                <td>
                                  <button
                                    className="project-name"
                                    onClick={() => setSelected(p)}
                                  >
                                    <span className="project-avatar">
                                      {p.name.slice(0, 2).toUpperCase()}
                                    </span>
                                    <span>
                                      <strong>{p.name}</strong>
                                      <small>
                                        {p.code} · {p.customer}
                                      </small>
                                    </span>
                                  </button>
                                </td>
                                <td>
                                  <span className={`status ${p.status}`}>
                                    <i />
                                    {statuses[p.status]}
                                  </span>
                                </td>
                                <td>
                                  <div className="table-progress">
                                    <span>{p.progress}%</span>
                                    <div className="progress-track">
                                      <i style={{ width: `${p.progress}%` }} />
                                    </div>
                                  </div>
                                </td>
                                <td className="date-cell">
                                  {date(p.end_date)}
                                </td>
                                <td>
                                  <button
                                    className="icon-button"
                                    aria-label={`Detail ${p.name}`}
                                    onClick={() => setSelected(p)}
                                  >
                                    <ChevronRight size={17} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="panel-footer">
                    <span>
                      <ShieldCheck size={13} /> Sesuai akses proyek Anda
                    </span>
                    <span>{filtered.length} proyek</span>
                  </div>
                </section>
                {page === "Dashboard" && (
                  <aside className="panel activity-panel">
                    <div className="panel-heading">
                      <div>
                        <h2>Aktivitas terbaru</h2>
                        <p>Langkah kecil, progres nyata.</p>
                      </div>
                      <Clock3 size={18} />
                    </div>
                    <div className="activity-list">
                      {activity.length ? (
                        activity.slice(0, 5).map((a) => (
                          <div className="activity-item" key={a.id}>
                            <span>
                              <Activity size={15} />
                            </span>
                            <div>
                              <strong>{a.name}</strong>
                              <p>
                                {activityLabels[a.action] ||
                                  "Memperbarui workspace"}
                              </p>
                              <small>
                                {new Intl.DateTimeFormat("id-ID", {
                                  day: "numeric",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                }).format(new Date(a.created_at))}
                              </small>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="activity-empty">
                          Aktivitas workspace akan muncul di sini.
                        </p>
                      )}
                    </div>
                    <div className="activity-note">
                      <TrendingUp size={18} />
                      <p>
                        Update progres secara berkala membantu tim mengambil
                        keputusan lebih cepat.
                      </p>
                    </div>
                  </aside>
                )}
              </div>
            </>
          )}
          <footer className="app-footer">
            <span>© {new Date().getFullYear()} PT Swadharma Duta Data</span>
            <span>
              <span className="live-dot" /> Shockwave · PMO
            </span>
          </footer>
        </main>
      </div>
      {quickOpen && <Dialog title="Cari proyek atau halaman" onClose={() => setQuickOpen(false)}>
        <input type="search" aria-label="Cari proyek atau halaman" placeholder="Cari nama proyek atau halaman…"
          value={quickQuery} onChange={(event) => setQuickQuery(event.target.value)} />
        <div className="sw-quick-results">
          {navGroups.flatMap((group) => group.items).filter(({ name }) =>
            mayOpen(user, name) && `${name} ${displayPage[name] ?? ""}`.toLowerCase().includes(quickQuery.trim().toLowerCase()))
            .slice(0, 8).map(({ name }) =>
              <button key={name} onClick={() => { if (navigate(name)) setQuickOpen(false); }}>
                {displayPage[name] ?? name}
              </button>)}
          {mayOpen(user, "Proyek") && quickQuery.trim() && projects.filter((project) =>
            `${project.code} ${project.name}`.toLowerCase().includes(quickQuery.trim().toLowerCase())).slice(0, 8)
            .map((project) => <button key={project.id} onClick={() => {
              if (navigate("Proyek")) { setQuickOpen(false); setSelected(project); }
            }}>{project.name}<small>{project.code}</small></button>)}
        </div>
      </Dialog>}
      {modal && (
        <ProjectModal
          financial={mayUse(user.access_group, "finance")}
          onClose={() => setModal(false)}
          onSave={async () => {
            setModal(false);
            await load();
          }}
        />
      )}
      {selected && (
        <ProjectDetail
          key={selected.id}
          project={selected}
          previous={selectedIndex > 0 ? filtered[selectedIndex - 1] : undefined}
          next={selectedIndex >= 0 ? filtered[selectedIndex + 1] : undefined}
          onBrowse={setSelected}
          user={user}
          onClose={() => setSelected(null)}
          onSave={async () => {
            setSelected(null);
            await load();
          }}
        />
      )}
    </div>
  );
}
function useDialog(onClose: () => void) {
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    dialog?.querySelector<HTMLElement>("input,button")?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "Tab" || !dialog) return;
      const items = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input:not(:disabled),select,textarea",
        ),
      );
      if (e.shiftKey && document.activeElement === items[0]) {
        e.preventDefault();
        items.at(-1)?.focus();
      } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
        e.preventDefault();
        items[0]?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
function ProjectModal({
  financial,
  onClose,
  onSave,
}: {
  financial: boolean;
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  useDialog(onClose);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api("/projects", {
        method: "POST",
        body: JSON.stringify({ ...data, progress: 0, resource_count: data.resource_count ? Number(data.resource_count) : null }),
      });
      await onSave();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <div className="modal-header">
          <div>
            <div className="eyebrow blue">MULAI LANGKAH BARU</div>
            <h2 id="modal-title">Buat proyek</h2>
          </div>
          <button aria-label="Tutup" className="icon-button" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <form onSubmit={submit}>
          <label htmlFor="p-name">Nama proyek</label>
          <input
            autoFocus
            id="p-name"
            name="name"
            required
            minLength={3}
            maxLength={150}
            placeholder="Contoh: Implementasi Core Banking"
          />
          <div className="form-grid">
            <div>
              <label htmlFor="p-code">Kode proyek</label>
              <input
                id="p-code"
                name="code"
                required
                minLength={2}
                maxLength={30}
                pattern="[A-Za-z0-9_-]+"
                placeholder="PRJ-2026-001"
              />
            </div>
            <div>
              <label htmlFor="p-customer">Pelanggan</label>
              <input
                id="p-customer"
                name="customer"
                required
                minLength={2}
                maxLength={150}
                placeholder="Nama pelanggan"
              />
            </div>
          </div>
          <div className="form-grid">
            <div>
              <label htmlFor="p-start">Tanggal mulai</label>
              <input id="p-start" type="date" name="start_date" required />
            </div>
            <div>
              <label htmlFor="p-end">Target selesai</label>
              <input id="p-end" type="date" name="end_date" required />
            </div>
          </div>
          <label htmlFor="p-status">Status proyek</label>
          <select id="p-status" name="status">
            {Object.entries(statuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <label htmlFor="p-desc">
            Deskripsi <small>(opsional)</small>
          </label>
          <textarea
            id="p-desc"
            name="description"
            maxLength={2000}
            rows={3}
            placeholder="Tujuan dan ruang lingkup proyek…"
          />
          <div className="form-grid">
            <label>Pilar<input name="pillar" maxLength={100} list="project-intake-pillars" /></label>
            <datalist id="project-intake-pillars">
              <option value="IT Infrastructure" /><option value="Managed Services" /><option value="Software Development" />
            </datalist>
            <label>Sales<input name="sales_contact" maxLength={150} /></label>
            <label>Jumlah sumber daya<input name="resource_count" type="number" min="0" max="1000000" step="1" /></label>
            {financial && <>
              <label>Ketentuan penagihan<textarea name="billing_terms" maxLength={2000} rows={2} /></label>
              <label>Catatan SPK/PKS<textarea name="contract_notes" maxLength={2000} rows={2} /></label>
            </>}
          </div>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={onClose}>
              Batal
            </button>
            <button className="primary" disabled={busy}>
              {busy ? "Menyimpan…" : "Buat proyek"}
              <ArrowRight size={16} />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
function ProjectDetail({
  project: p,
  user,
  previous,
  next,
  onBrowse,
  onClose,
  onSave,
}: {
  project: Project;
  user: User;
  previous?: Project;
  next?: Project;
  onBrowse: (project: Project) => void;
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  useDialog(onClose);
  const [progress, setProgress] = useState(p.progress),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/projects/${p.id}/progress`, {
        method: "PATCH",
        body: JSON.stringify({ progress }),
      });
      await onSave();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-title"
      >
        <div className="modal-header">
          <div>
            <div className="eyebrow blue">{p.code}</div>
            <h2 id="detail-title">{p.name}</h2>
          </div>
          <button className="icon-button" aria-label="Tutup" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="pmo-toolbar">
          <button className="secondary" disabled={!previous || busy} onClick={() => {
            if (previous && (progress === p.progress || confirm("Tinggalkan perubahan progres?"))) onBrowse(previous);
          }}><ChevronLeft size={16} /> Proyek sebelumnya</button>
          <button className="secondary" disabled={!next || busy} onClick={() => {
            if (next && (progress === p.progress || confirm("Tinggalkan perubahan progres?"))) onBrowse(next);
          }}>Proyek berikutnya <ChevronRight size={16} /></button>
        </div>
        <span className={`status ${p.status}`}>{statuses[p.status]}</span>
        <p className="detail-description">
          {p.description || "Belum ada deskripsi proyek."}
        </p>
        <dl className="detail-grid">
          <div>
            <dt>Pelanggan</dt>
            <dd>{p.customer}</dd>
          </div>
          <div>
            <dt>Project manager</dt>
            <dd>{p.manager_name}</dd>
          </div>
          <div>
            <dt>Tanggal mulai</dt>
            <dd>{date(p.start_date)}</dd>
          </div>
          <div>
            <dt>Target selesai</dt>
            <dd>{date(p.end_date)}</dd>
          </div>
          {p.source && <div><dt>Sumber data</dt><dd>{{ manual: "Manual", excel: "Excel", simpro: "SIMPRO" }[p.source]}</dd></div>}
          {p.sales_contact && <div><dt>Sales</dt><dd>{p.sales_contact}</dd></div>}
          {p.resource_count != null && <div><dt>Jumlah sumber daya</dt><dd>{p.resource_count}</dd></div>}
          {p.billing_terms && <div><dt>Ketentuan penagihan</dt><dd>{p.billing_terms}</dd></div>}
          {p.contract_notes && <div><dt>Catatan SPK/PKS</dt><dd>{p.contract_notes}</dd></div>}
        </dl>
        <form onSubmit={save}>
          <label htmlFor="progress">
            Progres realisasi <strong>{progress}%</strong>
          </label>
          <input
            id="progress"
            type="range"
            min={0}
            max={100}
            value={progress}
            disabled={!canEdit(user)}
            onChange={(e) => setProgress(Number(e.target.value))}
          />
          <p className="field-hint">
            Setiap perubahan disimpan dalam histori progres dan audit.
          </p>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {canEdit(user) && (
            <div className="modal-actions">
              <button
                className="primary"
                disabled={busy || progress === p.progress}
              >
                {busy ? "Menyimpan…" : "Simpan progres"}
                <Check size={16} />
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
