import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, memberForSession } from "../../../lib/backend";
import { covers } from "../../../lib/areas";

export const dynamic = "force-dynamic";

// Server-side bridge to the marketplace (Medusa) backend that powers partners.hashforgamers.com.
// Paths: partners, orders, contracts and agreements (each with <id>/document), partners/<id>/licence (the FSSAI licence PDF), team, products (review queue), reports, shipping-quote (price check), categories, reviews, promotions, shipping. The internal key never reaches the browser.
const SETUP = "Setup needed: set MEDUSA_BACKEND_URL and MEDUSA_INTERNAL_API_KEY in this deployment, then redeploy.";
// The roles that hold cafes.write and money.write in hfg-onboard (services/admin_auth.py).
const WRITERS = ["owner", "admin", "operations"];
const MONEY = ["owner", "admin", "finance"];
const MONEY_ACTIONS = ["record_manual_refund", "review_adjustment", "record_payout", "payout_failed", "set_terms", "view_bank", "verify_bank", "invoice", "wallet_snapshot"];

// Signing binds the company, so agreements outside the marketplace need an owner or admin to sign for Hash.
const SIGNERS = ["owner", "admin"];

function target(path: string[]) {
  const ok = (path.length === 1 && ["partners", "orders", "contracts", "agreements", "team", "products", "reports", "shipping-quote", "categories", "reviews", "promotions", "shipping"].includes(path[0])) || (path.length === 3 && ["contracts", "agreements"].includes(path[0]) && /^hct_[\w-]{10,80}$/.test(path[1]) && path[2] === "document") || (path.length === 3 && path[0] === "partners" && /^[\w-]{1,100}$/.test(path[1]) && path[2] === "licence");
  return ok ? path.join("/") : null;
}

async function forward(request: NextRequest, method: "GET" | "POST", path: string[]) {
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  if (!session) return NextResponse.json({ code: "signed_out", error: "Sign in to the Hash console to continue." }, { status: 401 });
  const member = await memberForSession(session);
  if (!member) return NextResponse.json({ code: "session_expired", error: "Your session has ended. Sign in again." }, { status: 401 });
  if (!covers(member, "marketplace")) return NextResponse.json({ code: "area_forbidden", error: "Your account doesn't cover the marketplace. Ask an owner to add it." }, { status: 403 });
  const route = target(path);
  if (!route || (method === "POST" && (route.endsWith("/document") || route.endsWith("/licence") || route === "reports"))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let body: string | undefined;
  if (method === "POST") {
    body = await request.text();
    let action = "";
    try { action = String(JSON.parse(body)?.action || ""); } catch { return NextResponse.json({ error: "Send the change as JSON." }, { status: 400 }); }
    const money = ["orders", "partners", "shipping"].includes(route) && MONEY_ACTIONS.includes(action);
    const signing = route === "agreements" && action === "sign_and_send";
    // A shipping price check changes nothing, so every member can ask for one.
    if (route !== "shipping-quote" && !(money ? MONEY : signing ? SIGNERS : WRITERS).includes(member.role)) return NextResponse.json({ code: "forbidden", error: `Your role (${member.role_label}) can't do this. Ask an owner or admin.` }, { status: 403 });
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: "Cross-origin admin mutation denied" }, { status: 403 });
  }
  const base = (process.env.MEDUSA_BACKEND_URL || "").replace(/\/$/, "");
  const key = process.env.MEDUSA_INTERNAL_API_KEY || "";
  if (!base || !key) return NextResponse.json({ error: SETUP, setup_required: true }, { status: 503 });
  const headers = new Headers({
    accept: route.endsWith("/document") ? "text/html, application/pdf" : route.endsWith("/licence") ? "application/pdf, application/json" : "application/json",
    "x-hash-internal-key": key,
    "x-hash-admin-actor": member.email || member.name || "",
    "x-hash-admin-ip": (request.headers.get("x-forwarded-for") || "").split(",")[0].trim(),
  });
  if (method === "POST") headers.set("content-type", "application/json");
  const query = new URL(request.url).search;
  try {
    const res = await fetch(`${base}/hash-internal/${route}${query}`, { method, headers, body, cache: "no-store", signal: AbortSignal.timeout(45000) });
    const text = await res.arrayBuffer(); // Bytes, so a PDF arrives intact.
    if (res.status === 401) return NextResponse.json({ error: "The marketplace backend rejected the internal key. Make MEDUSA_INTERNAL_API_KEY here match HASH_INTERNAL_API_KEY on the backend.", setup_required: true }, { status: 503 });
    return new NextResponse(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json", "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: `Marketplace backend unreachable: ${e instanceof Error ? e.message : "unknown error"}` }, { status: 502 });
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) { return forward(request, "GET", (await params).path); }
export async function POST(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) { return forward(request, "POST", (await params).path); }
