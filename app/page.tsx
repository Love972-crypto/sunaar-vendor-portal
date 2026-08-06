"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  getReports,
  getSession,
  loginVendor,
  normalizeOrderId,
  PhoneReport,
  ReportInput,
  Session,
  signOut,
  submitReport,
  syncPending,
  validateReport,
} from "./lib/secure-client";

const ARIHANT_URL = "https://www.arihantspot.in/LiveRates.html";

type View = "home" | "report" | "review" | "result" | "orders";
type FormErrors = Partial<Record<keyof ReportInput, string>>;

const emptyForm: ReportInput = { orderId: "", symbol: "", quantity: "", price: "" };

function money(value: number | string) {
  const number = Number(value || 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(number) ? number : 0);
}

function compactDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function Icon({ name, size = 22 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    shield: <><path d="M12 3 4.8 6v5.4c0 4.2 2.8 7.8 7.2 9.6 4.4-1.8 7.2-5.4 7.2-9.6V6L12 3Z"/><path d="m8.8 12 2.1 2.1 4.5-4.6"/></>,
    bag: <><path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/></>,
    home: <><path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10M9 20v-6h6v6"/></>,
    list: <><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    external: <><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6H5V6h6"/></>,
    sync: <><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 8A7 7 0 0 1 18.5 6L20 8M4 16l1.5 2A7 7 0 0 0 18 16"/></>,
    lock: <><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v2"/></>,
    cloud: <path d="M7 18h11a4 4 0 0 0 .4-8 6 6 0 0 0-11.6-1A4.5 4.5 0 0 0 7 18Z"/>,
    alert: <><path d="M10.3 4.4 2.8 18a2 2 0 0 0 1.8 3h14.8a2 2 0 0 0 1.8-3L13.7 4.4a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3"/><path d="M15 4h5v16h-5"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Brand() {
  return (
    <div className="brand-lockup" aria-label="Sunaar Bullion">
      <span className="brand-mark" aria-hidden="true">S</span>
      <span className="brand-words"><strong>Sunaar</strong><small>BULLION</small></span>
    </div>
  );
}

function SecurityNote() {
  return (
    <div className="security-note">
      <Icon name="shield" size={20} />
      <span>Sunaar aapse Arihant password, OTP ya payment details kabhi nahi maangta.</span>
    </div>
  );
}

function Login({ expired, onSuccess }: { expired: boolean; onSuccess: (session: Session) => void }) {
  const [vendorCode, setVendorCode] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      onSuccess(await loginVendor(vendorCode, pin));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Vendor ID ya PIN verify nahi hua.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-top"><Brand /><span className="secure-pill"><Icon name="lock" size={15} /> Secure phone</span></div>
      <section className="login-card">
        <div className="gold-seal" aria-hidden="true"><strong>Au</strong><small>24K</small></div>
        <p className="eyebrow">GOLDYBIKE VENDOR NETWORK</p>
        <h1>Phone se BUY report karein</h1>
        <p className="lead">Arihant par BUY confirm hone ke baad details yahan bharein. Report secure Google Sheet me save hogi.</p>
        {expired && <div className="notice error" role="alert"><Icon name="alert" size={19} /><span>Session expire ho gaya. Usi Vendor ID se dobara sign in karein.</span></div>}
        <form onSubmit={handleSubmit} noValidate>
          <label htmlFor="vendor-id">Vendor ID</label>
          <input id="vendor-id" value={vendorCode} onChange={(event) => setVendorCode(event.target.value)} placeholder="e.g. SB-024" autoComplete="username" maxLength={60} />
          <label htmlFor="vendor-pin">Sunaar PIN</label>
          <div className="pin-field">
            <input id="vendor-pin" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="4–8 digit PIN" type={showPin ? "text" : "password"} inputMode="numeric" autoComplete="current-password" maxLength={8} />
            <button type="button" onClick={() => setShowPin((value) => !value)} aria-label={showPin ? "Hide PIN" : "Show PIN"}>{showPin ? "Hide" : "Show"}</button>
          </div>
          {error && <div className="field-error" role="alert"><Icon name="alert" size={17} />{error}</div>}
          <button className="primary-button" type="submit" disabled={busy || !vendorCode.trim() || pin.length < 4}>
            <Icon name={busy ? "sync" : "shield"} size={20} />{busy ? "Secure sign in…" : "Sign in securely"}
          </button>
        </form>
        <p className="admin-help">Access nahi hai? Company admin se Vendor ID aur PIN lein.</p>
        <SecurityNote />
      </section>
    </main>
  );
}

function Header({ online, onLogout }: { online: boolean; onLogout: () => void }) {
  return (
    <header className="app-header">
      <Brand />
      <div className="header-actions">
        <span className={`connection-pill ${online ? "online" : "offline"}`}><i />{online ? "Connected" : "Offline"}</span>
        <button className="icon-button" onClick={onLogout} aria-label="Sign out"><Icon name="logout" size={19} /></button>
      </div>
    </header>
  );
}

function StatusBadge({ status }: { status: PhoneReport["status"] }) {
  const label: Record<PhoneReport["status"], string> = {
    REPORTED: "Sheet me saved",
    DUPLICATE: "Already saved",
    PENDING_SYNC: "Sync pending",
    CONFLICT: "Details mismatch",
    REJECTED: "Help needed",
  };
  return <span className={`status-badge ${status.toLowerCase()}`}>{status === "PENDING_SYNC" ? <Icon name="cloud" size={14} /> : status === "REPORTED" || status === "DUPLICATE" ? <Icon name="check" size={14} /> : <Icon name="alert" size={14} />}{label[status]}</span>;
}

function ReportCard({ report }: { report: PhoneReport }) {
  return (
    <article className="report-card">
      <div className="report-icon"><Icon name="bag" size={21} /></div>
      <div className="report-copy">
        <div className="report-title"><strong>{report.symbol}</strong><StatusBadge status={report.status} /></div>
        <div className="report-meta"><span>{report.quantity} × {money(report.price)}</span><time>{compactDate(report.capturedAt)}</time></div>
        <strong className="report-total">{money(report.total)}</strong>
        <small>Order ID · {report.orderId}</small>
      </div>
    </article>
  );
}

function HomeView({ session, reports, onReport, onOrders, onSync, syncing }: { session: Session; reports: PhoneReport[]; onReport: () => void; onOrders: () => void; onSync: () => void; syncing: boolean }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const todayReports = reports.filter((report) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(report.capturedAt)) === today && ["REPORTED", "DUPLICATE"].includes(report.status));
  const totalQuantity = todayReports.reduce((sum, report) => sum + Number(report.quantity || 0), 0);
  const pending = reports.filter((report) => report.status === "PENDING_SYNC").length;
  const firstName = session.vendor.name?.split(" ")[0] || "Vendor";

  return (
    <main className="screen home-view">
      <div className="welcome"><div><span>Namaste,</span><h1>{firstName}</h1></div><span className="vendor-chip">{session.vendor.code}</span></div>
      <section className="hero-card">
        <div className="hero-icon"><Icon name="shield" size={25} /></div>
        <div><p className="eyebrow light">PHONE REPORTING ACTIVE</p><h2>Har confirmed BUY ka record rakhein</h2><p>Arihant order ID ke saath save hoga, taaki PC aur phone se duplicate row na bane.</p></div>
      </section>
      {pending > 0 && <div className="notice warning" role="status"><Icon name="cloud" size={20} /><span><strong>{pending} report phone par pending hai.</strong> Google Sheet me abhi save nahi hua.</span><button onClick={onSync} disabled={syncing}>{syncing ? "Syncing…" : "Retry"}</button></div>}
      <button className="primary-button report-cta" onClick={onReport}><Icon name="plus" size={21} />Nayi BUY report karein</button>
      <a className="secondary-button" href={ARIHANT_URL} target="_blank" rel="noreferrer"><Icon name="bag" size={20} />Open Arihant<Icon name="external" size={18} /></a>
      <section className="metrics">
        <div><span>Saved today</span><strong>{todayReports.length}</strong><small>Phone reports</small></div>
        <div><span>Total quantity</span><strong>{totalQuantity}</strong><small>Arihant units</small></div>
      </section>
      <div className="section-heading"><div><span>Latest activity</span><small>{reports[0] ? "Is phone se submitted" : "Pehli BUY report ka wait hai"}</small></div>{reports.length > 0 && <button onClick={onOrders}>View all</button>}</div>
      {reports[0] ? <ReportCard report={reports[0]} /> : <div className="empty-state"><Icon name="bag" size={27} /><strong>Abhi koi phone report nahi</strong><span>Arihant par BUY confirm karke “Nayi BUY report” dabayein.</span></div>}
      <section className="how-card"><p className="eyebrow">3 SIMPLE STEPS</p><ol><li><span>1</span>Arihant par BUY confirm karein</li><li><span>2</span>Order ID aur details yahan bharein</li><li><span>3</span>Check karke Google Sheet me save karein</li></ol></section>
    </main>
  );
}

function ReportForm({ form, setForm, onReview, errors }: { form: ReportInput; setForm: (value: ReportInput) => void; onReview: (event: FormEvent) => void; errors: FormErrors }) {
  const total = Number(form.quantity || 0) * Number(form.price || 0);
  function field<K extends keyof ReportInput>(key: K, value: ReportInput[K]) { setForm({ ...form, [key]: value }); }
  return (
    <main className="screen form-view">
      <div className="page-title"><p className="eyebrow">STEP 1 OF 2</p><h1>BUY details bharein</h1><p>Jo details Arihant confirmation me dikh rahi hain, wahi yahan likhein.</p></div>
      <form onSubmit={onReview} noValidate>
        <div className="form-field">
          <label htmlFor="order-id">Arihant Order ID <span>Required</span></label>
          <input id="order-id" value={form.orderId} onChange={(event) => field("orderId", event.target.value.toUpperCase())} placeholder="e.g. ARH-482910" autoCapitalize="characters" aria-invalid={Boolean(errors.orderId)} aria-describedby={errors.orderId ? "order-id-error" : undefined} />
          <small>Arihant order/pending/trades page se copy karein.</small>
          {errors.orderId && <em id="order-id-error" className="input-error">{errors.orderId}</em>}
        </div>
        <div className="form-field">
          <label htmlFor="product">Product</label>
          <input id="product" value={form.symbol} onChange={(event) => field("symbol", event.target.value)} placeholder="e.g. GOLD 995" aria-invalid={Boolean(errors.symbol)} aria-describedby={errors.symbol ? "product-error" : undefined} />
          <small>Arihant me jaisa product naam hai.</small>
          {errors.symbol && <em id="product-error" className="input-error">{errors.symbol}</em>}
        </div>
        <div className="two-columns">
          <div className="form-field"><label htmlFor="quantity">Quantity</label><input id="quantity" value={form.quantity} onChange={(event) => field("quantity", event.target.value.replace(/[^0-9.]/g, ""))} placeholder="50" inputMode="decimal" aria-invalid={Boolean(errors.quantity)} aria-describedby={errors.quantity ? "quantity-error" : undefined} />{errors.quantity && <em id="quantity-error" className="input-error">{errors.quantity}</em>}</div>
          <div className="form-field"><label htmlFor="price">Rate / price ₹</label><input id="price" value={form.price} onChange={(event) => field("price", event.target.value.replace(/[^0-9.]/g, ""))} placeholder="7145" inputMode="decimal" aria-invalid={Boolean(errors.price)} aria-describedby={errors.price ? "price-error" : undefined} />{errors.price && <em id="price-error" className="input-error">{errors.price}</em>}</div>
        </div>
        <div className="total-bar"><span>Calculated total</span><strong>{money(Number.isFinite(total) ? total : 0)}</strong></div>
        <button className="primary-button" type="submit">Details check karein <span aria-hidden="true">→</span></button>
      </form>
      <SecurityNote />
    </main>
  );
}

function ReviewView({ session, form, confirmed, setConfirmed, onEdit, onSave, busy }: { session: Session; form: ReportInput; confirmed: boolean; setConfirmed: (value: boolean) => void; onEdit: () => void; onSave: () => void; busy: boolean }) {
  const clean = validateReport(form);
  return (
    <main className="screen review-view">
      <div className="page-title"><p className="eyebrow">STEP 2 OF 2</p><h1>Save karne se pehle check karein</h1><p>Confirm ke baad report Google Sheet ko bheji jayegi.</p></div>
      <section className="review-card">
        <div className="review-product"><span className="report-icon"><Icon name="bag" size={22} /></span><div><small>Product</small><strong>{clean.symbol}</strong></div></div>
        <dl><div><dt>Vendor</dt><dd>{session.vendor.name}<small>{session.vendor.code}</small></dd></div><div><dt>Order ID</dt><dd>{clean.orderId}</dd></div><div><dt>Quantity</dt><dd>{clean.quantity}</dd></div><div><dt>Rate / price</dt><dd>{money(clean.price)}</dd></div><div className="review-total"><dt>Total</dt><dd>{money(clean.total)}</dd></div></dl>
      </section>
      <div className="confirm-box"><input id="confirm-details" type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><label htmlFor="confirm-details">Maine details Arihant se milayi hain.<small>Order ID, product, quantity aur rate sahi hai.</small></label></div>
      <button className="primary-button" onClick={onSave} disabled={!confirmed || busy}><Icon name={busy ? "sync" : "shield"} size={20} />{busy ? "Secure save…" : "Confirm & save"}</button>
      <button className="text-button" onClick={onEdit} disabled={busy}>← Edit details</button>
    </main>
  );
}

function ResultView({ report, onNew, onOrders, onRetry, syncing }: { report: PhoneReport; onNew: () => void; onOrders: () => void; onRetry: () => void; syncing: boolean }) {
  const success = report.status === "REPORTED" || report.status === "DUPLICATE";
  const pending = report.status === "PENDING_SYNC";
  return (
    <main className="screen result-view">
      <div className={`result-mark ${success ? "success" : pending ? "pending" : "error"}`}><Icon name={success ? "check" : pending ? "cloud" : "alert"} size={38} /></div>
      <p className="eyebrow">{success ? "REPORT COMPLETE" : pending ? "SAVED ON THIS PHONE" : "ACTION NEEDED"}</p>
      <h1 tabIndex={-1}>{report.status === "REPORTED" ? "Google Sheet me save ho gaya" : report.status === "DUPLICATE" ? "Order pehle se saved hai" : report.status === "PENDING_SYNC" ? "Sync abhi pending hai" : report.status === "CONFLICT" ? "Details match nahi hui" : "Report accept nahi hua"}</h1>
      <p className="lead">{report.detail}</p>
      <ReportCard report={report} />
      {pending && <button className="primary-button" onClick={onRetry} disabled={syncing}><Icon name="sync" size={20} />{syncing ? "Syncing…" : "Retry now"}</button>}
      <button className={pending ? "secondary-button" : "primary-button"} onClick={onNew}><Icon name="plus" size={20} />Nayi BUY report</button>
      <button className="text-button" onClick={onOrders}>All phone reports dekhein</button>
    </main>
  );
}

function OrdersView({ reports, onSync, syncing }: { reports: PhoneReport[]; onSync: () => void; syncing: boolean }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("ALL");
  const visible = reports.filter((report) => {
    const matchesQuery = `${report.orderId} ${report.symbol}`.toLowerCase().includes(query.toLowerCase());
    const matchesFilter = filter === "ALL" || (filter === "SAVED" && ["REPORTED", "DUPLICATE"].includes(report.status)) || (filter === "PENDING" && report.status === "PENDING_SYNC") || (filter === "HELP" && ["CONFLICT", "REJECTED"].includes(report.status));
    return matchesQuery && matchesFilter;
  });
  const pending = reports.some((report) => report.status === "PENDING_SYNC");
  return (
    <main className="screen orders-view">
      <div className="page-title"><p className="eyebrow">PHONE ORDER LEDGER</p><h1>Your reports</h1><p>Is phone se bheje gaye BUY reports.</p></div>
      {pending && <button className="sync-button" onClick={onSync} disabled={syncing}><Icon name="sync" size={18} />{syncing ? "Syncing…" : "Retry pending reports"}</button>}
      <div className="search-box"><Icon name="search" size={19} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Order ID ya product" aria-label="Search phone reports" /></div>
      <div className="filters" aria-label="Filter reports">{[["ALL", "All"], ["SAVED", "Saved"], ["PENDING", "Pending"], ["HELP", "Help needed"]].map(([value, label]) => <button key={value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>{label}</button>)}</div>
      <div className="report-list">{visible.length ? visible.map((report) => <ReportCard key={report.eventId} report={report} />) : <div className="empty-state"><Icon name="search" size={25} /><strong>Koi matching report nahi</strong><span>Search ya filter badal kar dekhein.</span></div>}</div>
    </main>
  );
}

function BottomNav({ active, onChange }: { active: View; onChange: (view: View) => void }) {
  const current = active === "review" || active === "result" ? "report" : active;
  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      <button className={current === "home" ? "active" : ""} aria-current={current === "home" ? "page" : undefined} onClick={() => onChange("home")}><Icon name="home" size={21} /><span>Home</span></button>
      <button className={current === "report" ? "active report-tab" : "report-tab"} aria-current={current === "report" ? "page" : undefined} onClick={() => onChange("report")}><span className="nav-plus"><Icon name="plus" size={21} /></span><span>Report BUY</span></button>
      <button className={current === "orders" ? "active" : ""} aria-current={current === "orders" ? "page" : undefined} onClick={() => onChange("orders")}><Icon name="list" size={21} /><span>Orders</span></button>
    </nav>
  );
}

export default function Home() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [expired, setExpired] = useState(false);
  const [view, setView] = useState<View>("home");
  const [reports, setReports] = useState<PhoneReport[]>([]);
  const [form, setForm] = useState<ReportInput>(emptyForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<PhoneReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const hydrateTimer = window.setTimeout(() => {
      const storedSession = getSession();
      setReports(getReports());
      setExpired(Boolean(storedSession?.expired));
      setSession(storedSession?.expired ? null : storedSession);
      setOnline(navigator.onLine);
      setReady(true);
    }, 0);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { window.clearTimeout(hydrateTimer); window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, []);

  const vendorReports = useMemo(() => reports.filter((report) => !session || report.vendorId === session.vendor.id), [reports, session]);

  async function handleSync() {
    if (!session) return;
    setSyncing(true);
    try {
      const next = await syncPending(session);
      setReports(next);
      const nextSession = getSession();
      if (nextSession?.expired) { setExpired(true); setSession(null); }
      if (result) setResult(next.find((report) => report.eventId === result.eventId) ?? result);
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    const syncTimer = online && session && reports.some((report) => report.status === "PENDING_SYNC")
      ? window.setTimeout(() => void handleSync(), 0)
      : null;
    return () => { if (syncTimer !== null) window.clearTimeout(syncTimer); };
    // Sync only when connectivity/session meaningfully changes; handleSync is intentionally excluded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, session?.vendor.id]);

  function openReport() {
    setForm(emptyForm);
    setErrors({});
    setConfirmed(false);
    setResult(null);
    setView("report");
  }

  function handleReview(event: FormEvent) {
    event.preventDefault();
    const nextErrors: FormErrors = {};
    const normalizedId = normalizeOrderId(form.orderId);
    if (!/^[A-Z0-9][A-Z0-9 /._#-]{2,99}$/.test(normalizedId)) nextErrors.orderId = "Arihant Order ID sahi bharein.";
    if (form.symbol.trim().length < 2) nextErrors.symbol = "Product ka naam bharein.";
    if (!Number.isFinite(Number(form.quantity)) || Number(form.quantity) <= 0) nextErrors.quantity = "Valid quantity bharein.";
    if (!Number.isFinite(Number(form.price)) || Number(form.price) <= 0) nextErrors.price = "Valid rate bharein.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      window.setTimeout(() => document.querySelector<HTMLInputElement>("[aria-invalid='true']")?.focus(), 0);
      return;
    }
    setForm({ ...form, orderId: normalizedId });
    setView("review");
  }

  async function handleSave() {
    if (!session || !confirmed) return;
    setBusy(true);
    try {
      const saved = await submitReport(form, session);
      if (saved) {
        setResult(saved);
        setReports(getReports());
        setView("result");
      }
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    try {
      signOut();
      setSession(null);
      setExpired(false);
      setView("home");
    } catch (reason) {
      window.alert(reason instanceof Error ? reason.message : "Pending report pehle sync karein.");
    }
  }

  if (!ready) return <main className="loading-page"><Brand /><span className="loading-ring" /><p>Phone ko securely ready kar rahe hain…</p></main>;
  if (!session) return <Login expired={expired} onSuccess={(next) => { setSession(next); setExpired(false); setReports(getReports()); setView("home"); }} />;

  return (
    <div className="app-shell">
      <Header online={online} onLogout={handleLogout} />
      <div className="content-shell">
        {view === "home" && <HomeView session={session} reports={vendorReports} onReport={openReport} onOrders={() => setView("orders")} onSync={handleSync} syncing={syncing} />}
        {view === "report" && <ReportForm form={form} setForm={setForm} onReview={handleReview} errors={errors} />}
        {view === "review" && <ReviewView session={session} form={form} confirmed={confirmed} setConfirmed={setConfirmed} onEdit={() => setView("report")} onSave={handleSave} busy={busy} />}
        {view === "result" && result && <ResultView report={result} onNew={openReport} onOrders={() => setView("orders")} onRetry={handleSync} syncing={syncing} />}
        {view === "orders" && <OrdersView reports={vendorReports} onSync={handleSync} syncing={syncing} />}
      </div>
      <BottomNav active={view} onChange={(next) => next === "report" ? openReport() : setView(next)} />
    </div>
  );
}
