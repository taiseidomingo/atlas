import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth";
import { listProfessorActivities } from "@/lib/activityLog";
import { findTeacherById } from "@/lib/teacherAccounts";
import { withSharedState } from "@/lib/persist";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

/**
 * One faculty member's room activity (Super Admin only), shown before their
 * account is removed so the Super Admin can decide whether to delete it too.
 */
async function handleGET(request: NextRequest, context: Context) {
  const denied = requireSuperAdmin(request);
  if (denied) return denied;
  const { id } = await context.params;
  const account = findTeacherById(id);
  if (!account) return NextResponse.json({ error: "Teacher account not found." }, { status: 404 });
  return NextResponse.json(
    {
      activities: listProfessorActivities({
        username: account.username,
        displayName: account.displayName,
      }),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export const GET = withSharedState(handleGET);
