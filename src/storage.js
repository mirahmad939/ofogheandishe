const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/avif", "image/gif",
  "application/pdf", "audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav"
]);
const PRIVATE_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff"
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...PRIVATE_HEADERS, ...headers }
  });
}

function safeName(value) {
  return String(value || "file").replaceAll("/", "_").replaceAll("\\", "_").replace(/[\x00-\x1f\x7f]/g, "_").slice(0, 180);
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; }
  catch { return false; }
}

async function logEvent(env, type, key, bytes, status, details = "") {
  try {
    await env.DB.prepare(
      "INSERT INTO storage_events(id,provider_id,event_type,object_key,bytes,status,details) VALUES(?,?,?,?,?,?,?)"
    ).bind(crypto.randomUUID(), "provider-cloudflare-r2", type, key || "", bytes || 0, status, String(details).slice(0, 500)).run();
  } catch { /* logging must not break media delivery */ }
}

export async function handleStorageRequest(request, env, adminUser = null) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/admin/storage/status" && request.method === "GET") {
    if (!adminUser) return json({ error: "ابتدا وارد پنل شوید." }, 401);
    const provider = await env.DB.prepare(
      "SELECT provider_key,provider_type,display_name,enabled,priority FROM storage_providers ORDER BY priority"
    ).all();
    const media = await env.DB.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes),0) AS bytes FROM media").first();
    return json({
      providers: provider.results || [],
      r2Binding: !!env.MEDIA_BUCKET,
      bucketName: env.MEDIA_BUCKET_NAME || null,
      mediaCount: media?.count || 0,
      mediaBytes: media?.bytes || 0,
      ready: !!env.MEDIA_BUCKET
    });
  }

  if (path === "/api/admin/media" && request.method === "GET") {
    if (!adminUser) return json({ error: "ابتدا وارد پنل شوید." }, 401);
    const rows = await env.DB.prepare(
      "SELECT m.id,m.file_name,m.mime_type,m.size_bytes,m.alt_text,m.created_at,l.visibility,l.public_url,l.object_key,p.display_name AS provider_name FROM media m LEFT JOIN media_storage_locations l ON l.media_id=m.id LEFT JOIN storage_providers p ON p.id=l.provider_id ORDER BY m.created_at DESC LIMIT 100"
    ).all();
    return json({ media: rows.results || [] });
  }

  if (path === "/api/admin/media" && request.method === "POST") {
    if (!adminUser) return json({ error: "ابتدا وارد پنل شوید." }, 401);
    if (!sameOrigin(request)) return json({ error: "درخواست از مبدأ نامعتبر پذیرفته نیست." }, 403);
    if (!env.MEDIA_BUCKET) return json({ error: "مخزن رسانه هنوز فعال نشده است." }, 503);
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > MAX_UPLOAD_BYTES + 1024 * 1024) return json({ error: "حداکثر حجم فایل ۲۰ مگابایت است." }, 413);

    let form;
    try { form = await request.formData(); }
    catch { return json({ error: "فرم بارگذاری معتبر نیست." }, 400); }
    const file = form.get("file");
    if (!file || typeof file.stream !== "function" || !file.size) return json({ error: "فایلی انتخاب نشده است." }, 400);
    if (file.size > MAX_UPLOAD_BYTES) return json({ error: "حداکثر حجم فایل ۲۰ مگابایت است." }, 413);
    const mime = String(file.type || "").toLowerCase();
    if (!ALLOWED_TYPES.has(mime)) return json({ error: "این نوع فایل مجاز نیست. تصاویر، PDF و صوت پشتیبانی می‌شوند." }, 415);

    const id = crypto.randomUUID();
    const ext = ({
      "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif",
      "image/gif": "gif", "application/pdf": "pdf", "audio/mpeg": "mp3",
      "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/wav": "wav"
    })[mime];
    const objectKey = "media/" + new Date().toISOString().slice(0, 7) + "/" + id + "." + ext;
    const alt = String(form.get("alt_text") || "").trim().slice(0, 300);
    const originalName = safeName(file.name);
    const visibility = form.get("visibility") === "private" ? "private" : "public";

    try {
      await env.MEDIA_BUCKET.put(objectKey, file.stream(), {
        httpMetadata: {
          contentType: mime,
          cacheControl: visibility === "public" ? "public, max-age=86400, s-maxage=604800" : "private, no-store"
        },
        customMetadata: { mediaId: id, originalName, visibility }
      });
      await env.DB.prepare(
        "INSERT INTO media(id,file_name,object_key,mime_type,size_bytes,alt_text) VALUES(?,?,?,?,?,?)"
      ).bind(id, originalName, objectKey, mime, file.size, alt).run();
      await env.DB.prepare(
        "INSERT INTO media_storage_locations(id,media_id,provider_id,bucket_name,object_key,visibility,public_url,is_primary) VALUES(?,?,?,?,?,?,?,1)"
      ).bind(crypto.randomUUID(), id, "provider-cloudflare-r2", env.MEDIA_BUCKET_NAME || "ofogh-media", objectKey, visibility, visibility === "public" ? "/media/" + id : "").run();
      await env.DB.prepare("UPDATE storage_providers SET enabled=1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind("provider-cloudflare-r2").run();
      await logEvent(env, "upload", objectKey, file.size, "ok");
      return json({ ok: true, id, fileName: originalName, mimeType: mime, sizeBytes: file.size, url: visibility === "public" ? "/media/" + id : null }, 201);
    } catch (error) {
      try { await env.MEDIA_BUCKET.delete(objectKey); } catch {}
      await logEvent(env, "upload", objectKey, file.size, "error", error?.message || "upload failed");
      return json({ error: "ذخیره فایل کامل نشد. لطفاً دوباره تلاش کنید." }, 502);
    }
  }

  const mediaMatch = path.match(/^\/media\/([0-9a-f-]{36})$/i);
  if (mediaMatch && request.method === "GET") {
    if (!env.MEDIA_BUCKET) return new Response("Media storage unavailable", { status: 503, headers: PRIVATE_HEADERS });
    const row = await env.DB.prepare(
      "SELECT m.id,m.mime_type,m.file_name,l.object_key,l.visibility FROM media m JOIN media_storage_locations l ON l.media_id=m.id WHERE m.id=?"
    ).bind(mediaMatch[1]).first();
    if (!row || row.visibility !== "public") return new Response("Not found", { status: 404, headers: PRIVATE_HEADERS });
    const object = await env.MEDIA_BUCKET.get(row.object_key);
    if (!object) return new Response("Not found", { status: 404, headers: PRIVATE_HEADERS });
    const headers = new Headers({
      "content-type": row.mime_type,
      "content-length": String(object.size),
      "x-content-type-options": "nosniff",
      "cache-control": "public, max-age=86400, s-maxage=604800",
      "etag": object.httpEtag,
      "content-disposition": "inline; filename*=UTF-8''" + encodeURIComponent(row.file_name)
    });
    if (object.httpMetadata?.cacheControl) headers.set("cache-control", object.httpMetadata.cacheControl);
    return new Response(object.body, { headers });
  }

  const privateMatch = path.match(/^\/api\/admin\/media\/([0-9a-f-]{36})\/content$/i);
  if (privateMatch && request.method === "GET") {
    if (!adminUser) return json({ error: "ابتدا وارد پنل شوید." }, 401);
    if (!env.MEDIA_BUCKET) return json({ error: "مخزن رسانه هنوز فعال نشده است." }, 503);
    const row = await env.DB.prepare(
      "SELECT m.mime_type,m.file_name,l.object_key,l.visibility FROM media m JOIN media_storage_locations l ON l.media_id=m.id WHERE m.id=?"
    ).bind(privateMatch[1]).first();
    if (!row || row.visibility !== "private") return json({ error: "فایل خصوصی پیدا نشد." }, 404);
    const object = await env.MEDIA_BUCKET.get(row.object_key);
    if (!object) return json({ error: "فایل پیدا نشد." }, 404);
    return new Response(object.body, { headers: {
      "content-type": row.mime_type, "content-length": String(object.size),
      "cache-control": "private, no-store", "x-content-type-options": "nosniff",
      "content-disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(row.file_name)
    }});
  }

  const deleteMatch = path.match(/^\/api\/admin\/media\/([0-9a-f-]{36})$/i);
  if (deleteMatch && request.method === "DELETE") {
    if (!adminUser) return json({ error: "ابتدا وارد پنل شوید." }, 401);
    if (!sameOrigin(request)) return json({ error: "درخواست از مبدأ نامعتبر پذیرفته نیست." }, 403);
    if (!env.MEDIA_BUCKET) return json({ error: "مخزن رسانه هنوز فعال نشده است." }, 503);
    const row = await env.DB.prepare(
      "SELECT m.id,l.object_key FROM media m JOIN media_storage_locations l ON l.media_id=m.id WHERE m.id=?"
    ).bind(deleteMatch[1]).first();
    if (!row) return json({ error: "فایل پیدا نشد." }, 404);
    try {
      await env.MEDIA_BUCKET.delete(row.object_key);
      await env.DB.prepare("DELETE FROM media WHERE id=?").bind(row.id).run();
      await logEvent(env, "delete", row.object_key, 0, "ok");
      return json({ ok: true });
    } catch (error) {
      await logEvent(env, "delete", row.object_key, 0, "error", error?.message || "delete failed");
      return json({ error: "حذف فایل کامل نشد." }, 502);
    }
  }

  return null;
}
