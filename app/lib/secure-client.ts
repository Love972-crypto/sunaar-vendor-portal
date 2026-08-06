export const PHONE_SOURCE = "SUNAAR_PHONE_MANUAL";
export const PORTAL_VERSION = "1.0.0";

const IDENTITY_DB = "sunaar-phone-secure";
const IDENTITY_STORE = "device-identity";
const IDENTITY_KEY = "primary";
const SESSION_KEY = "sunaar.phone.session.v1";
const SEQUENCE_KEY = "sunaar.phone.sequence.v1";
const REPORTS_KEY = "sunaar.phone.reports.v1";

export type Vendor = {
  id: string;
  code: string;
  name: string;
  mobileMasked?: string;
};

export type Session = {
  token: string;
  vendor: Vendor;
  expiresAt: string | null;
  pairedAt: string;
  expired?: boolean;
};

export type ReportStatus = "PENDING_SYNC" | "REPORTED" | "DUPLICATE" | "CONFLICT" | "REJECTED";

export type PhoneReport = {
  eventId: string;
  vendorId: string;
  vendorCode: string;
  orderId: string;
  symbol: string;
  quantity: string;
  price: string;
  total: number;
  capturedAt: string;
  sequence: number;
  status: ReportStatus;
  detail?: string;
  envelope: Record<string, unknown>;
  signature: string;
};

type DeviceIdentity = {
  deviceId: string;
  publicKeyJwk: JsonWebKey;
  privateKey: CryptoKey;
  createdAt: string;
};

type CollectorResult = {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
};

function browserStorageAvailable() {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

function readJson<T>(key: string, fallback: T): T {
  if (!browserStorageAvailable()) return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  if (browserStorageAvailable()) localStorage.setItem(key, JSON.stringify(value));
}

function stripControlCharacters(value: unknown) {
  return Array.from(String(value ?? ""))
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code > 31 && code !== 127;
    })
    .join("");
}

export function normalizeOrderId(value: string) {
  return String(value ?? "")
    .split("")
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code > 31 && code !== 127;
    })
    .join("")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase()
    .slice(0, 100);
}

export function safeText(value: unknown, max = 100) {
  return stripControlCharacters(value)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function bytesToBase64Url(bytes: ArrayBuffer) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Base64Url(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToBase64Url(digest);
}

function openIdentityDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDENTITY_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IDENTITY_STORE)) {
        request.result.createObjectStore(IDENTITY_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Secure device storage is unavailable."));
  });
}

async function readIdentity(): Promise<DeviceIdentity | null> {
  const db = await openIdentityDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDENTITY_STORE, "readonly");
    const request = tx.objectStore(IDENTITY_STORE).get(IDENTITY_KEY);
    request.onsuccess = () => resolve((request.result as DeviceIdentity | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Secure device storage is unavailable."));
    tx.oncomplete = () => db.close();
  });
}

async function writeIdentity(identity: DeviceIdentity) {
  const db = await openIdentityDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDENTITY_STORE, "readwrite");
    tx.objectStore(IDENTITY_STORE).put(identity, IDENTITY_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error ?? new Error("Secure device storage is unavailable."));
  });
}

async function createIdentity(): Promise<DeviceIdentity> {
  const generated = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const privateJwk = await crypto.subtle.exportKey("jwk", generated.privateKey);
  const publicKeyJwk = await crypto.subtle.exportKey("jwk", generated.publicKey);
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const deviceId = `dev_${(await sha256Base64Url(canonicalJson(publicKeyJwk))).slice(0, 24)}`;
  const identity = { deviceId, publicKeyJwk, privateKey, createdAt: new Date().toISOString() };
  await writeIdentity(identity);
  return identity;
}

export async function getDeviceIdentity() {
  return (await readIdentity()) ?? createIdentity();
}

async function signEnvelope(envelope: Record<string, unknown>) {
  const identity = await getDeviceIdentity();
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    identity.privateKey,
    new TextEncoder().encode(canonicalJson(envelope)),
  );
  return bytesToBase64Url(signature);
}

async function postJson(path: string, body: unknown, token = ""): Promise<CollectorResult> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      credentials: "same-origin",
      cache: "no-store",
    });
    const text = await response.text();
    let data: Record<string, unknown> = {};
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      data = { message: text.slice(0, 240) };
    }
    return { ok: response.ok, status: response.status, data };
  } finally {
    window.clearTimeout(timeout);
  }
}

export function getSession(): Session | null {
  const session = readJson<Session | null>(SESSION_KEY, null);
  if (!session?.token || !session.vendor?.id) return null;
  const expires = Date.parse(session.expiresAt ?? "");
  if (session.expired || (Number.isFinite(expires) && expires <= Date.now())) {
    return { ...session, expired: true };
  }
  return session;
}

export function saveSession(session: Session) {
  writeJson(SESSION_KEY, session);
}

export function getReports() {
  return readJson<PhoneReport[]>(REPORTS_KEY, []).slice(0, 100);
}

function saveReports(reports: PhoneReport[]) {
  writeJson(REPORTS_KEY, reports.slice(0, 100));
}

function updateReport(eventId: string, patch: Partial<PhoneReport>) {
  const reports = getReports().map((report) => (report.eventId === eventId ? { ...report, ...patch } : report));
  saveReports(reports);
  return reports.find((report) => report.eventId === eventId) ?? null;
}

export async function loginVendor(vendorCodeInput: string, pinInput: string) {
  const vendorCode = safeText(vendorCodeInput, 60);
  const pin = String(pinInput ?? "").trim().slice(0, 20);
  if (!vendorCode || !/^\d{4,8}$/.test(pin)) throw new Error("Vendor ID ya PIN verify nahi hua.");

  const pending = getReports().some((report) => report.status === "PENDING_SYNC");
  const current = getSession();
  if (pending && current?.vendor?.code && current.vendor.code.toLowerCase() !== vendorCode.toLowerCase()) {
    throw new Error("Pehle is vendor ke pending reports sync karein; phir Vendor ID badlein.");
  }

  const identity = await getDeviceIdentity();
  const result = await postJson("/api/vendor/auth", {
    kind: "PAIR_DEVICE",
    vendorCode,
    pin,
    deviceId: identity.deviceId,
    publicKeyJwk: identity.publicKeyJwk,
    extensionVersion: `PHONE-${PORTAL_VERSION}`,
  });
  if (!result.ok || typeof result.data.token !== "string" || !result.data.vendor) {
    throw new Error(typeof result.data.message === "string" ? result.data.message : "Vendor ID ya PIN verify nahi hua.");
  }

  const rawVendor = result.data.vendor as Record<string, unknown>;
  const session: Session = {
    token: String(result.data.token),
    vendor: {
      id: safeText(rawVendor.id, 80),
      code: safeText(rawVendor.code || vendorCode, 60),
      name: safeText(rawVendor.name, 100),
      mobileMasked: safeText(rawVendor.mobileMasked, 30),
    },
    expiresAt: typeof result.data.expiresAt === "string" ? result.data.expiresAt : null,
    pairedAt: new Date().toISOString(),
    expired: false,
  };
  const localSequence = Number(readJson(SEQUENCE_KEY, 0));
  const remoteSequence = Number(result.data.lastSequence ?? 0);
  writeJson(SEQUENCE_KEY, Math.max(Number.isSafeInteger(localSequence) ? localSequence : 0, Number.isSafeInteger(remoteSequence) ? remoteSequence : 0));
  saveSession(session);
  return session;
}

export function signOut() {
  const pending = getReports().some((report) => report.status === "PENDING_SYNC");
  if (pending) throw new Error("Pending report pehle sync karein; phir sign out karein.");
  localStorage.removeItem(SESSION_KEY);
}

export type ReportInput = {
  orderId: string;
  symbol: string;
  quantity: string;
  price: string;
};

export function validateReport(input: ReportInput) {
  const orderId = normalizeOrderId(input.orderId);
  const symbol = safeText(input.symbol, 100);
  const quantity = Number(input.quantity);
  const price = Number(input.price);
  if (!/^[A-Z0-9][A-Z0-9 /._#-]{2,99}$/.test(orderId)) throw new Error("Arihant Order ID sahi bharein.");
  if (symbol.length < 2) throw new Error("Product ka naam Arihant jaisa bharein.");
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) throw new Error("Quantity sahi bharein.");
  if (!Number.isFinite(price) || price <= 0 || price > 1_000_000_000_000) throw new Error("Rate/price sahi bharein.");
  return { orderId, symbol, quantity: String(quantity), price: String(price), total: quantity * price };
}

function nextSequence() {
  const current = Number(readJson(SEQUENCE_KEY, 0));
  const sequence = (Number.isSafeInteger(current) && current >= 0 ? current : 0) + 1;
  writeJson(SEQUENCE_KEY, sequence);
  return sequence;
}

async function createReport(input: ReportInput, session: Session): Promise<PhoneReport> {
  const clean = validateReport(input);
  const identity = await getDeviceIdentity();
  const capturedAt = new Date().toISOString();
  const sequence = nextSequence();
  const digest = await sha256Base64Url(`${session.vendor.id}|${clean.orderId}|${capturedAt}|${crypto.randomUUID()}`);
  const eventId = `evt_phone_${digest.slice(0, 36)}`;
  const envelope: Record<string, unknown> = {
    schemaVersion: 1,
    eventId,
    deviceId: identity.deviceId,
    vendorId: session.vendor.id,
    vendorCode: session.vendor.code,
    sequence,
    source: PHONE_SOURCE,
    capturedAt,
    attemptedAt: capturedAt,
    parserVersion: "PHONE_MANUAL",
    extensionVersion: `PHONE-${PORTAL_VERSION}`,
    pagePath: "/mobile/order-entry",
    trade: {
      orderId: clean.orderId,
      symbol: clean.symbol,
      side: "BUY",
      quantity: clean.quantity,
      price: clean.price,
      status: "VENDOR_REPORTED",
      confidence: "SELF_REPORTED",
      mode: "MANUAL",
    },
  };
  const signature = await signEnvelope(envelope);
  return {
    eventId,
    vendorId: session.vendor.id,
    vendorCode: session.vendor.code,
    orderId: clean.orderId,
    symbol: clean.symbol,
    quantity: clean.quantity,
    price: clean.price,
    total: clean.total,
    capturedAt,
    sequence,
    status: "PENDING_SYNC",
    detail: "Google Sheet sync pending.",
    envelope,
    signature,
  };
}

function matchingEvent(data: Record<string, unknown>, eventId: string) {
  return !data.eventId || String(data.eventId) === eventId;
}

async function deliverReport(report: PhoneReport, session: Session) {
  const result = await postJson(
    "/api/vendor/report",
    { ...report.envelope, signature: report.signature },
    session.token,
  );
  const code = String(result.data.code ?? "");
  const status = String(result.data.status ?? "");

  if ((result.ok && code === "REPORTED" && status === "REPORTED" && matchingEvent(result.data, report.eventId))) {
    return updateReport(report.eventId, { status: "REPORTED", detail: "Google Sheet me save ho gaya." });
  }
  if (
    matchingEvent(result.data, report.eventId) &&
    ((result.status === 409 && code === "EVENT_DUPLICATE") || (result.ok && code === "ORDER_DUPLICATE"))
  ) {
    return updateReport(report.eventId, { status: "DUPLICATE", detail: "Ye order pehle se saved hai. Naya row nahi bana." });
  }
  if (["ORDER_ID_CONFLICT", "ORDER_CONFLICT", "ORDER_DETAILS_CONFLICT"].includes(code)) {
    return updateReport(report.eventId, { status: "CONFLICT", detail: "Order ID pehle se hai, lekin details alag hain. Admin se contact karein." });
  }
  if ([401, 403].includes(result.status)) {
    saveSession({ ...session, expired: true });
    return updateReport(report.eventId, { status: "PENDING_SYNC", detail: "Session expired. Dobara sign in karke retry karein." });
  }
  if ([400, 404, 413, 422].includes(result.status)) {
    const detail = typeof result.data.message === "string" ? result.data.message : "Report accept nahi hua. Admin se contact karein.";
    return updateReport(report.eventId, { status: "REJECTED", detail });
  }
  return null;
}

export async function submitReport(input: ReportInput, session: Session) {
  const report = await createReport(input, session);
  saveReports([report, ...getReports()]);
  try {
    return (await deliverReport(report, session)) ?? report;
  } catch {
    return report;
  }
}

export async function syncPending(session: Session) {
  const pending = getReports()
    .filter((report) => report.status === "PENDING_SYNC")
    .sort((left, right) => left.sequence - right.sequence);
  for (const report of pending) {
    try {
      const delivered = await deliverReport(report, session);
      if (!delivered || delivered.status === "PENDING_SYNC") break;
    } catch {
      break;
    }
  }
  return getReports();
}
