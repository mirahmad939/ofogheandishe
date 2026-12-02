import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('ecosystem migration defines isolated identity, scoped roles and audit trail', async () => {
  const sql = await readFile(new URL('../migrations/0001_ecosystem.sql', import.meta.url), 'utf8');
  for (const token of ['CREATE TABLE IF NOT EXISTS users','CREATE TABLE IF NOT EXISTS modules','CREATE TABLE IF NOT EXISTS roles','CREATE TABLE IF NOT EXISTS permissions','CREATE TABLE IF NOT EXISTS user_roles','CREATE TABLE IF NOT EXISTS sessions','CREATE TABLE IF NOT EXISTS audit_log','CREATE TABLE IF NOT EXISTS content_items','CREATE TABLE IF NOT EXISTS media_objects']) assert.ok(sql.includes(token), token);
  assert.match(sql,/PRIMARY KEY\(user_id, role_id, module_id\)/);
  assert.match(sql,/role-superadmin/);
  assert.match(sql,/association-network/);
});

test('worker keeps setup token server-side and requires CSRF for mutations', async () => {
  const js = await readFile(new URL('../src/ecosystem-worker.js', import.meta.url), 'utf8');
  assert.match(js,/d\.setupToken!==env\.SETUP_TOKEN/);
  assert.match(js,/x-csrf-token/);
  assert.match(js,/HttpOnly; Secure; SameSite=Strict/);
  assert.match(js,/PBKDF2/);
  assert.match(js,/210000/);
});

test('public module catalog treats associations as one module among many', async () => {
  const js = await readFile(new URL('../src/ecosystem-worker.js', import.meta.url), 'utf8');
  assert.match(js,/شبکه انجمن‌ها یکی از بخش‌هاست/);
  assert.match(js,/media-publishing/);
  assert.match(js,/marketplace/);
});

test('identity security migration adds hashed login throttling and reset-token storage', async () => {
  const sql = await readFile(new URL('../migrations/0002_identity_security.sql', import.meta.url), 'utf8');
  assert.match(sql,/CREATE TABLE IF NOT EXISTS login_attempts/);
  assert.match(sql,/identifier_hash TEXT PRIMARY KEY/);
  assert.match(sql,/locked_until/);
  assert.match(sql,/CREATE TABLE IF NOT EXISTS password_reset_tokens/);
  assert.match(sql,/token_hash TEXT PRIMARY KEY/);
});

test('worker throttles failed logins, makes bootstrap conditional and supports session revocation', async () => {
  const js = await readFile(new URL('../src/ecosystem-worker.js', import.meta.url), 'utf8');
  assert.match(js,/login_attempts/);
  assert.match(js,/retry-after/);
  assert.match(js,/locked_until/);
  assert.match(js,/INSERT INTO users\(id,email,display_name,password_hash\) SELECT/);
  assert.match(js,/DELETE FROM sessions WHERE user_id=\? AND id_hash<>\?/);
  assert.match(js,/content-security-policy/);
  assert.match(js,/x-frame-options/);
});
