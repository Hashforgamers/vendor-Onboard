import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, backendBase, clientIp, memberForSession } from "../../../lib/backend";
import { covers } from "../../../lib/areas";

export const dynamic = "force-dynamic";

const READ_METHODS = ["GET", "HEAD", "OPTIONS"];
// Roles that may change cafes, the games catalog and partner products.
const CATALOG_WRITERS = ["owner", "admin", "operations"];
const SETTINGS_WRITERS = ["owner", "admin"];
// Partner, product and game catalog endpoints on hfg-onboard also check the key and the
// member's session (role needs cafes.write), so forward both, like for /admin paths.
const CATALOG_ROOTS = ["collaborators", "products", "games"];

async function proxy(request: NextRequest, pathSegments: string[]): Promise<NextResponse> {
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  if (!session) {
    return NextResponse.json({ code: "signed_out", error: "Sign in to the Hash console to continue." }, { status: 401 });
  }
  if (!pathSegments.length) {
    return NextResponse.json({ error: "Missing backend path" }, { status: 400 });
  }

  const method = request.method.toUpperCase();
  const origin = request.headers.get("origin");
  if (!READ_METHODS.includes(method) && origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Cross-origin admin mutation denied" }, { status: 403 });
  }

  const isAdmin = pathSegments[0] === "admin";
  const isWhatsApp = isAdmin && pathSegments[1] === "whatsapp";
  const isCatalog = CATALOG_ROOTS.includes(pathSegments[0]);
  const adminKey = process.env.SUPER_ADMIN_API_KEY;

  // hfg-onboard checks /admin requests itself (session + role). Everything else, and
  // WhatsApp (served by the booking service), is checked here first.
  if (!isAdmin || isWhatsApp) {
    const member = await memberForSession(session);
    if (!member) return NextResponse.json({ code: "session_expired", error: "Your session has ended. Sign in again." }, { status: 401 });
    // Members limited to some verticals: WhatsApp is Platform, partners and products are Marketplace, the rest is Cafes.
    const area = isWhatsApp ? "platform" : ["collaborators", "products"].includes(pathSegments[0]) ? "marketplace" : "cafes";
    if (!covers(member, area)) {
      return NextResponse.json({ code: "area_forbidden", error: "Your account doesn't cover this part of the console. Ask an owner to add it." }, { status: 403 });
    }
    const writers = isWhatsApp ? SETTINGS_WRITERS : CATALOG_WRITERS;
    if (!READ_METHODS.includes(method) && !writers.includes(member.role) && !(isWhatsApp && pathSegments[2] === "validate")) {
      return NextResponse.json({ code: "forbidden", error: `Your role (${member.role_label}) can't make this change. Ask an owner or admin.` }, { status: 403 });
    }
  }

  const query = new URL(request.url).search || "";
  const backend = isWhatsApp ? (process.env.BOOKING_BACKEND_URL || process.env.NEXT_PUBLIC_BOOKING_URL || "").replace(/\/$/, "") : backendBase();
  if (!backend) return NextResponse.json({error:"Setup needed: set BOOKING_BACKEND_URL in the super-admin deployment to the HFG booking service HTTPS origin, then redeploy. Contact your deployment administrator."},{status:503});
  const targetUrl = `${backend}/api/${pathSegments.join("/")}${query}`;

  const headers = new Headers();
  headers.set("accept", "application/json");
  if (isWhatsApp && !adminKey) {
    return NextResponse.json({error:"WhatsApp admin access is not configured. Set the same SUPER_ADMIN_API_KEY in the super-admin and booking service deployments."},{status:503});
  }
  if (isCatalog && adminKey) {
    headers.set("x-admin-key", adminKey);
    headers.set("x-admin-session", session);
  }
  if (isAdmin) {
    if (!adminKey) return NextResponse.json({ error: "Set SUPER_ADMIN_API_KEY in this deployment to the same value as hfg-onboard." }, { status: 503 });
    headers.set("x-admin-key", adminKey);
    if (!isWhatsApp) headers.set("x-admin-session", session);
    const ip = clientIp(request);
    if (ip) headers.set("x-admin-client-ip", ip);
  }

  let body: BodyInit | undefined;
  if (!["GET", "HEAD"].includes(method)) {
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      body = await request.formData();
    } else {
      const text = await request.text();
      if (text) {
        body = text;
        headers.set("content-type", contentType || "application/json");
      }
    }
  }

  try {
    const upstream = await fetch(targetUrl, { method, headers, body, cache: "no-store" });
    const upstreamType = upstream.headers.get("content-type") || "application/json";
    if (!/json|text\//i.test(upstreamType)) {
      // Files (document previews, PDFs, images): pass the bytes through untouched.
      const fileHeaders = new Headers({ "content-type": upstreamType, "cache-control": "private, no-store", "x-content-type-options": "nosniff" });
      const disposition = upstream.headers.get("content-disposition");
      if (disposition) fileHeaders.set("content-disposition", disposition);
      return new NextResponse(await upstream.arrayBuffer(), { status: upstream.status, headers: fileHeaders });
    }
    const responseText = await upstream.text();
    if (isWhatsApp && upstream.status === 401) {
      return NextResponse.json({error:"The super-admin and booking service SUPER_ADMIN_API_KEY values do not match. Set the same value in both deployments."},{status:503});
    }
    const responseHeaders = new Headers();
    responseHeaders.set("content-type", upstream.headers.get("content-type") || "application/json");
    responseHeaders.set("cache-control", "no-store");
    return new NextResponse(responseText, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    return NextResponse.json(
      { error: "Upstream proxy failed", details: error instanceof Error ? error.message : "Unknown error" },
      { status: 502 }
    );
  }
}

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const params = await context.params;
  return proxy(request, params.path || []);
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE, handle as OPTIONS };
