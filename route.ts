import { db } from "@/db";
import { garageEntries } from "@/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

/** GET /api/garage?profileId=... -> all saved customizations */
export async function GET(request: Request) {
  if (!db) return Response.json({ error: "database_not_configured" }, { status: 503 });
  const url = new URL(request.url);
  const profileId = url.searchParams.get("profileId");
  if (!profileId) return Response.json({ error: "profileId required" }, { status: 400 });
  try {
    const rows = await db
      .select()
      .from(garageEntries)
      .where(eq(garageEntries.profileId, profileId));
    return Response.json({
      garage: rows.map((g) => ({ vehicleId: g.vehicleId, customization: g.customization })),
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "db error" },
      { status: 500 },
    );
  }
}

/** PUT /api/garage -> save one vehicle build (free, no purchases anywhere) */
export async function PUT(request: Request) {
  if (!db) return Response.json({ error: "database_not_configured" }, { status: 503 });
  try {
    const body = (await request.json()) as {
      profileId?: string;
      vehicleId?: string;
      customization?: Record<string, unknown>;
    };
    if (!body.profileId || !body.vehicleId) {
      return Response.json({ error: "profileId and vehicleId required" }, { status: 400 });
    }
    const values = {
      id: `${body.profileId}:${body.vehicleId}`,
      profileId: body.profileId,
      vehicleId: body.vehicleId,
      customization: body.customization ?? {},
      updatedAt: new Date(),
    };
    await db
      .insert(garageEntries)
      .values(values)
      .onConflictDoUpdate({
        target: garageEntries.id,
        set: { customization: values.customization, updatedAt: values.updatedAt },
      });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "db error" },
      { status: 500 },
    );
  }
}
