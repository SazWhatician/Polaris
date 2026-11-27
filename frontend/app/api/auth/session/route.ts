import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const raw = req.cookies.get("polaris_session")?.value;
  if (!raw) {
    return NextResponse.json({ session: null });
  }
  try {
    const parsed = JSON.parse(raw);
    return NextResponse.json({ session: parsed });
  } catch {
    return NextResponse.json({ session: null });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete("polaris_session");
  return res;
}
