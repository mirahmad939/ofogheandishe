import test from "node:test";
import assert from "node:assert/strict";
import { handleAuth } from "../network/src/auth.js";
import { hashPassword, sha256 } from "../network/src/security.js";

function mockDb({ user = null, session = null } = {}) {
  return {
    prepare(sql) {
      let params = [];
      return {
        bind(...values) { params = values; return this; },
        async run() { return { success: true, meta: { changes: 1 } }; },
        async first() {
          if (sql.includes("SELECT attempt_count")) return { attempt_count: 1 };
          if (sql.includes("FROM network_users WHERE email_normalized")) return user;
          if (sql.includes("FROM network_sessions s JOIN network_users")) return session;
          return null;
        },
        async all() { return { results: [] }; }
      };
    }
  };
}

test("login returns a valid response and sets the secure session cookie", async () => {
  const credentials = await hashPassword("test-password-for-auth-123");
  const user = {
    id: "user-1",
    password_hash: credentials.hash,
    password_salt: credentials.salt,
    account_status: "active"
  };
  const request = new Request("https://network.example.test/api/network/login", {
    method: "POST",
    headers: { "content-type": "application/json", "Origin": "https://network.example.test" },
    body: JSON.stringify({ email: "ADMIN@example.test", password: "test-password-for-auth-123" })
  });
  const response = await handleAuth("/login", request, { DB: mockDb({ user }) });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.equal(typeof payload.csrfToken, "string");
  const cookie = response.headers.get("set-cookie") || "";
  assert.match(cookie, /oa_network_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
});

test("logout revokes the session and clears the session cookie", async () => {
  const session = {
    session_id: "session-1",
    user_id: "user-1",
    csrf_hash: await sha256("csrf-token-for-test")
  };
  const request = new Request("https://network.example.test/api/network/logout", {
    method: "POST",
    headers: {
      "Origin": "https://network.example.test",
      "Cookie": "oa_network_session=test-session-token",
      "X-CSRF-Token": "csrf-token-for-test"
    }
  });
  const response = await handleAuth("/logout", request, { DB: mockDb({ session }) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  const cookie = response.headers.get("set-cookie") || "";
  assert.match(cookie, /oa_network_session=/);
  assert.match(cookie, /Max-Age=0/);
  assert.match(cookie, /HttpOnly/);
});
