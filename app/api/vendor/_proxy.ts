const COLLECTOR_ORIGIN = "https://lovepreet11912259.app.n8n.cloud";
const AUTH_WINDOW_MS = 15 * 60_000;
const AUTH_LIMIT = 12;

type AttemptWindow = { startedAt: number; count: number };
const authAttempts = new Map<string, AttemptWindow>();

function response(data: Record<string, unknown>, status: number) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function clientKey(request: Request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function authAllowed(request: Request) {
  const key = clientKey(request);
  const now = Date.now();
  const current = authAttempts.get(key);
  if (!current || now - current.startedAt >= AUTH_WINDOW_MS) {
    authAttempts.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= AUTH_LIMIT) return false;
  current.count += 1;
  return true;
}

export async function proxyCollector(request: Request, kind: "auth" | "report") {
  if (!sameOrigin(request)) return response({ message: "Request origin is not allowed.", code: "ORIGIN_REJECTED" }, 403);
  if (kind === "auth" && !authAllowed(request)) {
    return response({ message: "Bahut zyada sign-in attempts. 15 minute baad try karein.", code: "RATE_LIMITED" }, 429);
  }

  const raw = await request.text();
  const maxBytes = kind === "auth" ? 12_000 : 20_000;
  if (!raw || new TextEncoder().encode(raw).byteLength > maxBytes) {
    return response({ message: "Request size invalid hai.", code: "PAYLOAD_INVALID" }, 413);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return response({ message: "Request format invalid hai.", code: "PAYLOAD_INVALID" }, 400);
  }

  const authorization = request.headers.get("authorization") ?? "";
  if (kind === "report" && !/^Bearer\s+[A-Za-z0-9_-]{32,256}$/i.test(authorization)) {
    return response({ message: "Secure device session required hai.", code: "TOKEN_REQUIRED" }, 401);
  }

  const endpoint = kind === "auth" ? "/webhook/sunaar-bullion-auth" : "/webhook/sunaar-bullion-events";
  try {
    const upstream = await fetch(`${COLLECTOR_ORIGIN}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(kind === "report" ? { Authorization: authorization } : {}),
        "X-Sunaar-Client": "phone-portal/1.0",
      },
      body: JSON.stringify(payload),
      redirect: "error",
    });
    const text = await upstream.text();
    let data: Record<string, unknown> = {};
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      data = { message: "Collector ka response samajh nahi aaya.", code: "UPSTREAM_RESPONSE_INVALID" };
    }
    return response(data, upstream.status);
  } catch {
    return response({ message: "Collector se connection nahi hua. Report phone par pending rahegi.", code: "UPSTREAM_UNAVAILABLE" }, 503);
  }
}
