import { db } from "./db.js";

let rrIndex = 0;

export async function uploadWithLoadBalancer(
  imageBytes: Buffer | null | undefined
): Promise<[string | null, boolean, boolean]> {
  if (!imageBytes || imageBytes.length === 0) {
    return [null, true, false];
  }

  let keys: any[] = [];
  try {
    const allKeys = await db.select("imgbb_keys", {
      order: "usage_count.asc,id.asc",
    });
    keys = (allKeys || []).filter((k: any) => {
      const active = k?.is_active;
      const cleanKey = String(k?.api_key || "").trim();
      return (active === true || active === "true" || active === 1 || active === "1") && cleanKey.length > 0;
    });
  } catch {
    keys = [];
  }

  if (!keys.length) {
    return [null, true, false];
  }

  const total = keys.length;
  const start = rrIndex % total;
  rrIndex++;
  const ordered = [...keys.slice(start), ...keys.slice(0, start)];
  const encodedImage = imageBytes.toString("base64");

  for (const keyRow of ordered) {
    const cleanKey = String(keyRow.api_key || "").trim().replace(/^["']|["']$/g, "");
    if (!cleanKey) continue;

    try {
      const form = new FormData();
      form.append("image", encodedImage);

      const resp = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(cleanKey)}`, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(25000),
      });

      const rawText = await resp.text();
      let result: any = null;
      try {
        result = JSON.parse(rawText);
      } catch {
        result = null;
      }

      const uploadedUrl = result?.data?.display_url || result?.data?.url;
      if (resp.ok && result?.success && uploadedUrl) {
        try {
          await db.update(
            "imgbb_keys",
            { id: keyRow.id },
            {
              usage_count: Number(keyRow.usage_count || 0) + 1,
            }
          );
        } catch {}
        return [String(uploadedUrl), false, false];
      } else {
        try {
          await db.update(
            "imgbb_keys",
            { id: keyRow.id },
            { fail_count: Number(keyRow.fail_count || 0) + 1 }
          );
        } catch {}
      }
    } catch {
      try {
        await db.update(
          "imgbb_keys",
          { id: keyRow.id },
          { fail_count: Number(keyRow.fail_count || 0) + 1 }
        );
      } catch {}
    }
  }

  return [null, true, true];
}
