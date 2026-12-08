import test from "node:test";
import assert from "node:assert/strict";
import { handleStorageRequest } from "../src/storage.js";

function fakeDB() {
  const rows = [];
  return {
    prepare(sql) {
      return {
        sql,
        bind(...args) { this.args = args; this.sql = sql; return this; },
        async all() {
          if (this.sql.includes("storage_providers")) return { results: [
            { provider_key: "external-links", provider_type: "external", enabled: 1 },
            { provider_key: "cloudflare-r2", provider_type: "r2", enabled: 0 }
          ] };
          return { results: rows };
        },
        async first() {
          if (this.sql.includes("COUNT(*)")) return { count: 0, bytes: 0 };
          return null;
        },
        async run() { rows.push({ sql: this.sql, args: this.args }); return { success: true }; }
      };
    }
  };
}
const admin = { id: "admin-1" };

test("storage is ready in no-card external-link mode without R2", async () => {
  const response = await handleStorageRequest(new Request("https://example.test/api/admin/storage/status"), { DB: fakeDB() }, admin);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.r2Binding, false);
  assert.equal(body.ready, true);
  assert.equal(body.activeMode, "external-links");
});
test("storage management requires an authenticated admin", async () => {
  const response = await handleStorageRequest(new Request("https://example.test/api/admin/storage/status"), { DB: fakeDB() }, null);
  assert.equal(response.status, 401);
});
test("external URL registration rejects non-HTTPS and local destinations", async () => {
  for (const url of ["http://files.example.org/a.jpg", "https://localhost/a.jpg", "https://192.168.1.2/a.jpg"]) {
    const response = await handleStorageRequest(new Request("https://example.test/api/admin/media", {
      method: "POST", headers: { origin: "https://example.test", "content-type": "application/json" },
      body: JSON.stringify({ url, file_name: "a.jpg" })
    }), { DB: fakeDB() }, admin);
    assert.equal(response.status, 400);
  }
});
test("unrelated paths are not intercepted", async () => {
  const response = await handleStorageRequest(new Request("https://example.test/api/health"), { DB: fakeDB() }, null);
  assert.equal(response, null);
});
