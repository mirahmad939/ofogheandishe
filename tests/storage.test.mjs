import test from "node:test";
import assert from "node:assert/strict";
import { handleStorageRequest } from "../src/storage.js";

function fakeDB() {
  return {
    prepare(sql) {
      return {
        bind() { return this; },
        async all() { return { results: [{ provider_key: "cloudflare-r2", enabled: 0 }] }; },
        async first() { return { count: 0, bytes: 0 }; },
        async run() { return { success: true }; }
      };
    }
  };
}

test("storage status reports a missing R2 binding without failing", async () => {
  const request = new Request("https://example.test/api/admin/storage/status");
  const response = await handleStorageRequest(request, { DB: fakeDB() }, { id: "admin-1" });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.r2Binding, false);
  assert.equal(body.ready, false);
});

test("storage management endpoints require an authenticated admin", async () => {
  const request = new Request("https://example.test/api/admin/storage/status");
  const response = await handleStorageRequest(request, { DB: fakeDB() }, null);
  assert.equal(response.status, 401);
});

test("upload endpoint clearly reports that R2 is not configured", async () => {
  const form = new FormData();
  form.set("file", new Blob(["hello"], { type: "image/png" }), "test.png");
  const request = new Request("https://example.test/api/admin/media", {
    method: "POST",
    headers: { origin: "https://example.test" },
    body: form
  });
  const response = await handleStorageRequest(request, { DB: fakeDB() }, { id: "admin-1" });
  assert.equal(response.status, 503);
});

test("public media endpoint stays unavailable until a bucket is bound", async () => {
  const request = new Request("https://example.test/media/123e4567-e89b-12d3-a456-426614174000");
  const response = await handleStorageRequest(request, { DB: fakeDB() }, null);
  assert.equal(response.status, 503);
});

test("unrelated paths are not intercepted", async () => {
  const request = new Request("https://example.test/api/health");
  assert.equal(await handleStorageRequest(request, { DB: fakeDB() }, null), null);
});
