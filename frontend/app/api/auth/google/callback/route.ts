import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const err = req.nextUrl.searchParams.get("error");
  const expectedState = req.cookies.get("polaris_oauth_state")?.value;

  if (err) {
    return NextResponse.redirect(new URL(`/login?oauth_error=${encodeURIComponent(err)}`, origin));
  }

  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(new URL("/login?oauth_error=invalid_oauth_state", origin));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL("/login?oauth_error=google_not_configured", origin));
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: `${origin}/api/auth/google/callback`,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      return NextResponse.redirect(new URL("/login?oauth_error=token_exchange_failed", origin));
    }

    const tokenJson = (await tokenRes.json()) as { id_token?: string };
    if (!tokenJson.id_token) {
      return NextResponse.redirect(new URL("/login?oauth_error=missing_id_token", origin));
    }

    const pendingUsername = req.cookies.get("polaris_oauth_username")?.value?.trim();
    const apiRes = await fetch(`${BACKEND_URL}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id_token: tokenJson.id_token,
        ...(pendingUsername ? { username: pendingUsername } : {}),
      }),
    });

    if (apiRes.status === 409) {
      const conflict = NextResponse.redirect(
        new URL("/login?mode=signup&oauth_error=username_taken", origin),
      );
      conflict.cookies.delete("polaris_oauth_username");
      return conflict;
    }
    if (apiRes.status === 403) {
      return NextResponse.redirect(new URL("/login?oauth_error=account_suspended", origin));
    }
    if (!apiRes.ok) {
      return NextResponse.redirect(new URL("/login?oauth_error=backend_auth_failed", origin));
    }

    const sessionPayload = await apiRes.json();
    const res = NextResponse.redirect(new URL("/login?oauth=complete", origin));
    res.cookies.delete("polaris_oauth_state");
    res.cookies.delete("polaris_oauth_username");
    res.cookies.set("polaris_session", JSON.stringify(sessionPayload), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 86400,
    });
    return res;
  } catch {
    return NextResponse.redirect(new URL("/login?oauth_error=oauth_unexpected_error", origin));
  }
}
