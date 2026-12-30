import { getLiveEntry } from "astro:content";

export const prerender = false;

export async function GET() {
  const { entry, error } = await getLiveEntry("gauges", "east");
  const now = 100;
  if (error || !entry || entry.id !== "east" || entry.data.sampled > now || now - entry.data.sampled > 10) {
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
  return Response.json({ level: entry.data.level });
}
