import { getStore } from "@netlify/blobs";

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// ต้นสัปดาห์ = วันจันทร์ 00:00 UTC (= 07:00 น. เวลาไทย)
const weekStart = () => {
  const d = new Date(), k = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - k);
};

export default async (req) => {
  const store = getStore({ name: "leaderboard", consistency: "strong" });
  const prefix = weekStart() + "/";
  try {
    if (req.method === "GET") {
      const pid = new URL(req.url).searchParams.get("pid") || "";
      const { blobs } = await store.list({ prefix });
      const rows = await Promise.all(
        blobs.slice(0, 500).map(async (b) => {
          const v = await store.get(b.key, { type: "json" }).catch(() => null);
          return v && typeof v.s === "number" && typeof v.n === "string"
            ? { n: v.n.slice(0, 12), s: v.s, ts: v.ts || 0, me: !!pid && b.key === prefix + pid }
            : null;
        })
      );
      const list = rows.filter(Boolean).sort((a, b) => b.s - a.s || a.ts - b.ts).slice(0, 10);
      return json({ ok: true, list });
    }

    if (req.method === "POST") {
      const body = await req.json().catch(() => null);
      if (!body) return json({ ok: false, err: "invalid" }, 400);
      const pid = String(body.pid || "");
      const s = Math.floor(Number(body.s));
      if (!/^[a-z0-9]{8,40}$/i.test(pid) || !Number.isFinite(s) || s < 0 || s > 5000)
        return json({ ok: false, err: "invalid" }, 400);
      const n = (String(body.n || "").trim() || "ไม่ระบุชื่อ").slice(0, 12);
      const key = prefix + pid;
      const cur = await store.get(key, { type: "json" }).catch(() => null);
      if (cur && typeof cur.s === "number" && cur.s >= s)
        return json({ ok: true, improved: false, best: cur.s, ts: cur.ts });
      const ts = Date.now();
      await store.setJSON(key, { n, s, ts });
      // ลบข้อมูลสัปดาห์เก่าทิ้ง (ไม่ให้สะสม)
      try {
        const all = await store.list();
        await Promise.all(all.blobs.filter((b) => !b.key.startsWith(prefix)).slice(0, 200).map((b) => store.delete(b.key)));
      } catch (_) {}
      return json({ ok: true, improved: true, ts });
    }
    return json({ ok: false, err: "method" }, 405);
  } catch (e) {
    return json({ ok: false, err: "fail" }, 500);
  }
};

export const config = { path: "/api/leaderboard" };
