import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, memberForSession } from "../../../lib/backend";

export const dynamic = "force-dynamic";

// Server-side bridge to the Hash marketplace (Medusa) backend that powers partners.hashforgamers.com.
// The internal key never reaches the browser.
const SETUP = "Setup needed: set MEDUSA_BACKEND_URL (the marketplace backend HTTPS origin) and MEDUSA_INTERNAL_API_KEY (same value as HASH_INTERNAL_API_KEY on the backend) in this deployment, then redeploy.";

function upstream() {
  const base = (process.env.MEDUSA_BACKEND_URL || "").replace(/\/$/, "");
  const key = process.env.MEDUSA_INTERNAL_API_KEY || "";
  return base && key ? { url: `${base}/hash-internal/partners`, key } : null;
}

// Same roles that may change cafes and partner products through /api/backend.
const PARTNER_WRITERS = ["owner", "admin", "operations"];

async function forward(request: NextRequest, method: "GET" | "POST") {
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  if (!session) return NextResponse.json({ code: "signed_out", error: "Sign in to the Hash console to continue." }, { status: 401 });
  const member = await memberForSession(session);
  if (!member) return NextResponse.json({ code: "session_expired", error: "Your session has ended. Sign in again." }, { status: 401 });
  if (method === "POST") {
    if (!PARTNER_WRITERS.includes(member.role)) return NextResponse.json({ code: "forbidden", error: `Your role (${member.role_label}) can't change partners. Ask an owner or admin.` }, { status: 403 });
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: "Cross-origin admin mutation denied" }, { status: 403 });
  }
  const target = upstream();
  if (!target) return NextResponse.json({ error: SETUP, setup_required: true }, { status: 503 });
  const headers = new Headers({ accept: "application/json", "x-hash-internal-key": target.key, "x-hash-admin-actor": member.email || member.name || "" });
  let body: string | undefined;
  if (method === "POST") { body = await request.text(); headers.set("content-type", "application/json"); }
  try {
    const res = await fetch(target.url, { method, headers, body, cache: "no-store", signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    if (res.status === 401) return NextResponse.json({ error: "The marketplace backend rejected the internal key. Make MEDUSA_INTERNAL_API_KEY here match HASH_INTERNAL_API_KEY on the backend.", setup_required: true }, { status: 503 });
    return new NextResponse(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json", "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: `Marketplace backend unreachable: ${e instanceof Error ? e.message : "unknown error"}` }, { status: 502 });
  }
}

export async function GET(request: NextRequest) { return forward(request, "GET"); }
export async function POST(request: NextRequest) { return forward(request, "POST"); }
