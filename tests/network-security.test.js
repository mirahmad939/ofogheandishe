import test from "node:test";
import assert from "node:assert/strict";
import {randomToken,sha256,hashPassword,verifyPassword,sessionCookie,clearSessionCookie} from "../network/src/security.js";

test("random session tokens have URL-safe high-entropy representation",()=>{
  const token=randomToken(32);
  assert.match(token,/^[A-Za-z0-9_-]{43}$/);
});
test("password hashing uses salt and verifies correct credentials only",async()=>{
  const a=await hashPassword("test-only-password-123");
  assert.notEqual(a.hash,"test-only-password-123");
  assert.equal(await verifyPassword("test-only-password-123",a.salt,a.hash),true);
  assert.equal(await verifyPassword("wrong-password",a.salt,a.hash),false);
  assert.notEqual((await hashPassword("test-only-password-123")).salt,a.salt);
});
test("session cookies are secure, HttpOnly and scoped",()=>{
  const cookie=sessionCookie("test-token",120);
  assert.match(cookie,/HttpOnly/);
  assert.match(cookie,/Secure/);
  assert.match(cookie,/SameSite=Strict/);
  assert.match(cookie,/Path=\/api\/network/);
  assert.match(clearSessionCookie(),/Max-Age=0/);
});
test("hashing is deterministic for the same input",async()=>{
  assert.equal(await sha256("stable"),await sha256("stable"));
});
