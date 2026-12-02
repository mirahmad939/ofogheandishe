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

test('account migration supports verified email, editable profiles and password recovery', async () => {
  const sql = await readFile(new URL('../migrations/0003_accounts_content_modules.sql', import.meta.url), 'utf8');
  for (const token of ['email_verified_at','CREATE TABLE IF NOT EXISTS user_profiles','CREATE TABLE IF NOT EXISTS email_verification_tokens','CREATE TABLE IF NOT EXISTS content_versions','CREATE TABLE IF NOT EXISTS content_workflow_events','CREATE TABLE IF NOT EXISTS module_records','CREATE TABLE IF NOT EXISTS user_notifications']) assert.ok(sql.includes(token), token);
});

test('worker implements one-use verification and password reset with session revocation', async () => {
  const js = await readFile(new URL('../src/ecosystem-worker.js', import.meta.url), 'utf8');
  assert.match(js,/api\/auth\/register/);
  assert.match(js,/api\/auth\/verify-email/);
  assert.match(js,/api\/auth\/forgot-password/);
  assert.match(js,/api\/auth\/reset-password/);
  assert.match(js,/UPDATE password_reset_tokens SET used_at=\? WHERE token_hash=\? AND used_at IS NULL AND expires_at>\?/);
  assert.match(js,/DELETE FROM sessions WHERE user_id=\?/);
  assert.match(js,/api\/account\/profile/);
  assert.match(js,/authThrottle/);
});

test('content workflow and seven module record types are wired to permission checks', async () => {
  const js = await readFile(new URL('../src/ecosystem-worker.js', import.meta.url), 'utf8');
  for (const moduleId of ['media-publishing','learning-library','public-services','marketplace','civic-projects','association-network','utility-apps']) assert.ok(js.includes(moduleId), moduleId);
  for (const action of ['submit','approve','reject','publish','archive']) assert.ok(js.includes("action==='"+action+"'"), action);
  assert.match(js,/api\/module-records/);
  assert.match(js,/allowed\(env,s\.id,moduleId,'manage'\)/);
});

test('transactional email binding and isolated media storage are configured without storing media bytes in D1', async () => {
  const config = await readFile(new URL('../wrangler.ecosystem.toml', import.meta.url), 'utf8');
  const js = await readFile(new URL('../src/ecosystem-worker.js', import.meta.url), 'utf8');
  assert.match(config,/\[\[send_email\]\]/);
  assert.match(config,/name = "EMAIL"/);
  assert.match(js,/env\.EMAIL\.send/);
  assert.match(js,/env\.MEDIA\.put/);
  assert.match(js,/فضای ذخیره رسانه هنوز ایجاد/);
});

test('community messaging migration provides direct/group conversations and media references', async () => {
  const sql = await readFile(new URL('../migrations/0004_community_messaging.sql', import.meta.url), 'utf8');
  for (const token of ['CREATE TABLE IF NOT EXISTS conversations','CREATE TABLE IF NOT EXISTS conversation_members','CREATE TABLE IF NOT EXISTS messages','pair_key TEXT UNIQUE','media_id TEXT REFERENCES media_objects']) assert.ok(sql.includes(token), token);
});

test('worker exposes authenticated direct/group chat and voice attachment APIs', async () => {
  const js = await readFile(new URL('../src/ecosystem-worker.js', import.meta.url), 'utf8');
  assert.match(js,/api\/chat\/conversations/);
  assert.match(js,/api\/chat\/messages/);
  assert.match(js,/api\/chat\/read/);
  assert.match(js,/chatAudio/);
  assert.match(js,/JOIN conversation_members cm ON cm\.conversation_id=m\.conversation_id/);
  assert.match(js,/lower\(hex\(randomblob\(16\)\)\)/);
});
