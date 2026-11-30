import {randomToken,sha256,hashPassword,verifyPassword,parseCookies,sessionCookie,clearSessionCookie} from "./security.js";

const SESSION_SECONDS = 60 * 60 * 12;
const json = (data,status=200,headers={}) => new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff",...headers}});
const fail = (message,status=400) => json({ok:false,error:message},status);
const normalizeEmail = value => String(value||"").trim().toLowerCase();
const validEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
async function body(request) {
  const length = Number(request.headers.get("content-length")||0);
  if(length > 12000) throw new Error("درخواست بیش از حد بزرگ است.");
  const raw = await request.text();
  if(raw.length > 12000) throw new Error("درخواست بیش از حد بزرگ است.");
  try { return JSON.parse(raw); } catch { throw new Error("بدنه درخواست معتبر نیست."); }
}
function originAllowed(request) {
  const origin=request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}
async function currentSession(request,env) {
  const token=parseCookies(request).oa_network_session;
  if(!token) return null;
  const hash=await sha256(token);
  return env.DB.prepare(`SELECT s.id session_id,s.user_id,s.csrf_hash,s.expires_at,u.email_normalized,u.display_name,u.account_status
    FROM network_sessions s JOIN network_users u ON u.id=s.user_id
    WHERE s.session_hash=? AND s.revoked_at IS NULL AND s.expires_at>datetime('now') AND u.account_status='active'`).bind(hash).first();
}
export async function handleAuth(path,request,env) {
  if(!originAllowed(request)) return fail("مبدأ درخواست مجاز نیست.",403);
  if(path==="/bootstrap" && request.method==="POST") {
    if(!env.BOOTSTRAP_KEY) return fail("راه‌اندازی اولیه در محیط سرور پیکربندی نشده است.",503);
    let data; try { data=await body(request); } catch(e){return fail(e.message);}
    const key=String(data.key||"");
    if(key.length<24 || (await sha256(key)) !== (await sha256(env.BOOTSTRAP_KEY))) return fail("کلید راه‌اندازی معتبر نیست.",403);
    const email=normalizeEmail(data.email), name=String(data.displayName||"").trim(), password=String(data.password||"");
    if(!validEmail(email)||name.length<2||name.length>80||password.length<12||password.length>128) return fail("ایمیل، نام نمایشی یا رمز عبور شرایط لازم را ندارد.");
    const exists=await env.DB.prepare("SELECT 1 FROM network_users LIMIT 1").first();
    if(exists) return fail("راه‌اندازی اولیه قبلاً انجام شده است.",409);
    const id=crypto.randomUUID(), credentials=await hashPassword(password);
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO network_users(id,email_normalized,display_name,password_hash,password_salt,account_status) VALUES(?,?,?,?,?,'active')").bind(id,email,name,credentials.hash,credentials.salt),
        env.DB.prepare("INSERT INTO network_user_roles(user_id,role_id,scope_type,scope_id) VALUES(?,'role-super-admin','global','')").bind(id),
        env.DB.prepare("INSERT INTO network_audit_log(id,actor_id,action_key,target_type,target_id) VALUES(?,?,'bootstrap.super_admin.created','user',?)").bind(crypto.randomUUID(),id,id)
      ]);
    } catch { return fail("ایجاد مدیر اصلی انجام نشد؛ احتمالاً راه‌اندازی قبلاً تکمیل شده یا داده تکراری است.",409); }
    return json({ok:true,message:"مدیر اصلی ایجاد شد. کلید راه‌اندازی را از تنظیمات سرور حذف کنید."},201);
  }
  if(path==="/login" && request.method==="POST") {
    let data; try { data=await body(request); } catch(e){return fail(e.message);}
    const email=normalizeEmail(data.email), password=String(data.password||"");
    if(!validEmail(email)||password.length>128) return fail("ایمیل یا رمز عبور نادرست است.",401);
    const user=await env.DB.prepare("SELECT id,password_hash,password_salt,account_status FROM network_users WHERE email_normalized=?").bind(email).first();
    if(!user || user.account_status!=="active" || !(await verifyPassword(password,user.password_salt,user.password_hash))) return fail("ایمیل یا رمز عبور نادرست است.",401);
    const token=randomToken(), csrf=randomToken(), sessionId=crypto.randomUUID();
    await env.DB.prepare("INSERT INTO network_sessions(id,user_id,session_hash,csrf_hash,expires_at) VALUES(?,?,?,?,datetime('now',?))")
      .bind(sessionId,user.id,await sha256(token),await sha256(csrf),`+${SESSION_SECONDS} seconds`).run();
    await env.DB.prepare("UPDATE network_users SET last_login_at=datetime('now'),updated_at=datetime('now') WHERE id=?").bind(user.id).run();
    return json({ok:true,csrfToken:csrf,expiresIn:SESSION_SECONDS},{headers:{"set-cookie":sessionCookie(token,SESSION_SECONDS)}});
  }
  if(path==="/me" && request.method==="GET") {
    const session=await currentSession(request,env);
    if(!session) return fail("نشست معتبر نیست؛ دوباره وارد شوید.",401);
    const roles=await env.DB.prepare("SELECT r.role_key,ur.scope_type,ur.scope_id FROM network_user_roles ur JOIN network_roles r ON r.id=ur.role_id WHERE ur.user_id=?").bind(session.user_id).all();
    return json({ok:true,user:{id:session.user_id,email:session.email_normalized,displayName:session.display_name,roles:roles.results}});
  }
  if(path==="/logout" && request.method==="POST") {
    const session=await currentSession(request,env);
    if(session) {
      const supplied=request.headers.get("X-CSRF-Token")||"";
      if(!supplied || (await sha256(supplied))!==session.csrf_hash) return fail("توکن امنیتی درخواست معتبر نیست.",403);
      await env.DB.prepare("UPDATE network_sessions SET revoked_at=datetime('now') WHERE id=?").bind(session.session_id).run();
    }
    return json({ok:true},{headers:{"set-cookie":clearSessionCookie()}});
  }
  return null;
}
