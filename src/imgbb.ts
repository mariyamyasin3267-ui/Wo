import { db } from "./db.js";

let rrIndex = 0;

export async function uploadWithLoadBalancer(
  imageBytes: Buffer | null | undefined
): Promise<[string | null, boolean]> {
  if (!imageBytes || imageBytes.length === 0) {
    return [null, true];
  }

  let keys: any[] = [];
  try {
    keys = await db.select("imgbb_keys", {
      filters: { is_active: "true" },
      order: "usage_count.asc,id.asc",
    });
  } catch {
    keys = [];
  }

  if (!keys.length) {
    return [null, true];
  }

  const total = keys.length;
  const start = rrIndex % total;
  rrIndex++;
  const ordered = [...keys.slice(start), ...keys.slice(0, start)];
  const encodedImage = imageBytes.toString("base64");

  for (const keyRow of ordered) {
    try {
      const form = new URLSearchParams();
      form.append("key", keyRow.api_key);
      form.append("image", encodedImage);
      const resp = await fetch("https://api.imgbb.com/1/upload", {
        method: "POST",
        body: form,
      });
      const result: any = await resp.json();
      if (resp.ok && result?.success) {
        await db.update(
          "imgbb_keys",
          { id: keyRow.id },
          {
            usage_count: (keyRow.usage_count || 0) + 1,
            last_used_at: new Date().toISOString(),
          }
        );
        return [result.data.url, false];
      } else {
        await db.update(
          "imgbb_keys",
          { id: keyRow.id },
          { fail_count: (keyRow.fail_count || 0) + 1 }
        );
      }
    } catch {
      try {
        await db.update(
          "imgbb_keys",
          { id: keyRow.id },
          { fail_count: (keyRow.fail_count || 0) + 1 }
        );
      } catch {}
    }
  }

  return [null, true];
}
