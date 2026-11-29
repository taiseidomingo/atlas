import { NextRequest, NextResponse } from "next/server";
import { getSession, permissionsFor } from "@/lib/auth";
import { listClaimableRooms } from "@/lib/rooms";
import { withSharedState } from "@/lib/persist";

export const runtime = "nodejs";

async function handleGET(request: NextRequest) {
  const session = getSession(request);
  const permissions = permissionsFor(session?.role);
  return NextResponse.json(
    {
      teacher: session?.name ?? null,
      role: session?.role ?? null,
      // Admin Dashboard access (Admin or Super Admin); also unlocks map tools.
      admin: permissions.adminDashboard,
      superAdmin: session?.role === "superadmin",
      permissions,
      rooms: permissions.claimRooms ? listClaimableRooms() : [],
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export const GET = withSharedState(handleGET);
