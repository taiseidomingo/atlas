import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth";
import { findTeacherById, setTeacherAdmin } from "@/lib/teacherAccounts";
import { withSharedState } from "@/lib/persist";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

/**
 * Promote a teacher to Admin or return them to Teacher (Super Admin only).
 * Body: { role: "admin" | "teacher" }. The account keeps its sign-in, room
 * claims and history; the new role applies on the teacher's next request.
 */
async function handlePUT(request: NextRequest, context: Context) {
  const denied = requireSuperAdmin(request);
  if (denied) return denied;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const role = body && typeof body === "object" ? (body as { role?: unknown }).role : undefined;
  if (role !== "admin" && role !== "teacher") {
    return NextResponse.json({ error: 'Role must be "admin" or "teacher".' }, { status: 400 });
  }
  const account = findTeacherById(id);
  if (!account) return NextResponse.json({ error: "Teacher account not found." }, { status: 404 });
  if (role === "admin" && !account.active) {
    return NextResponse.json(
      { error: "Activate this account before giving it Admin access." },
      { status: 400 },
    );
  }
  const result = setTeacherAdmin(id, role === "admin");
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 404 });
  return NextResponse.json({ account: result.value });
}

export const PUT = withSharedState(handlePUT);
