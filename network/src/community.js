import {currentSession} from "./auth.js";
import {randomToken,sha256,hashPassword} from "./security.js";

const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const fail=(message,status=400)=>json({ok:false,error:message},status);
async function readBody(request){
  const raw=await request.text();
  if(raw.length>12000) throw new Error("درخواست بیش از حد بزرگ است.");
  try{return JSON.parse(raw);}catch{throw new Error("بدنه درخواست معتبر نیست.");}
}
async function csrf(request,session){
  const token=request.headers.get("X-CSRF-Token")||"";
  return token.length>20 && (await sha256(token))===session.csrf_hash;
}
async function hasPermission(env,userId,key,scopeId=""){
  return !!(await env.DB.prepare(`SELECT 1 FROM network_user_roles ur
    JOIN network_role_permissions rp ON rp.role_id=ur.role_id
    JOIN network_permissions p ON p.id=rp.permission_id
    WHERE ur.user_id=? AND p.permission_key=?
    AND ((ur.scope_type='global' AND ur.scope_id='')
      OR (ur.scope_type='committee' AND ur.scope_id=?)) LIMIT 1`)
    .bind(userId,key,scopeId).first());
}
async function isSuperAdmin(env,userId){
  return !!(await env.DB.prepare("SELECT 1 FROM network_user_roles ur JOIN network_roles r ON r.id=ur.role_id WHERE ur.user_id=? AND r.role_key='super_admin' AND ur.scope_type='global'").bind(userId).first());
}
async function requireSession(request,env){
  const session=await currentSession(request,env);
  if(!session) return {error:fail("برای ادامه وارد حساب شوید.",401)};
  return {session};
}
export async function handleCommunity(path,request,env){
  if(!path.startsWith("/")) return null;
  // Public invitation acceptance: token is one-time, expires, and is stored only as a hash.
  if(path==="/accept-invitation" && request.method==="POST"){
    let data;try{data=await readBody(request);}catch(e){return fail(e.message);}
    const token=String(data.token||""),password=String(data.password||"");
    if(token.length<32||password.length<12||password.length>128) return fail("دعوت یا رمز عبور معتبر نیست.");
    const invitation=await env.DB.prepare("SELECT id,user_id FROM network_invitations WHERE token_hash=? AND accepted_at IS NULL AND expires_at>datetime('now')").bind(await sha256(token)).first();
    if(!invitation) return fail("دعوت منقضی یا قبلاً استفاده شده است.",410);
    const credentials=await hashPassword(password);
    const results=await env.DB.batch([
      env.DB.prepare("UPDATE network_invitations SET accepted_at=datetime('now') WHERE id=? AND accepted_at IS NULL AND expires_at>datetime('now')").bind(invitation.id),
      env.DB.prepare("UPDATE network_users SET password_hash=?,password_salt=?,account_status='active',updated_at=datetime('now') WHERE id=? AND account_status='invited' AND EXISTS (SELECT 1 FROM network_invitations WHERE id=? AND accepted_at IS NOT NULL)").bind(credentials.hash,credentials.salt,invitation.user_id,invitation.id),
      env.DB.prepare("INSERT OR IGNORE INTO network_user_roles(user_id,role_id,scope_type,scope_id) SELECT ?,'role-member','global','' WHERE EXISTS (SELECT 1 FROM network_users WHERE id=? AND account_status='active')").bind(invitation.user_id,invitation.user_id)
    ]);
    if(!results[0]?.meta?.changes) return fail("دعوت قبلاً استفاده شده است.",410);
    return json({ok:true,message:"عضویت فعال شد؛ اکنون می‌توانید وارد شوید."},200);
  }

  if(path==="/admin/invitations" && request.method==="POST"){
    const gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;if(!await isSuperAdmin(env,session.user_id))return fail("فقط مدیر اصلی می‌تواند دعوت ایجاد کند.",403);
    if(!await csrf(request,session))return fail("توکن امنیتی معتبر نیست.",403);
    let data;try{data=await readBody(request);}catch(e){return fail(e.message);}
    const email=String(data.email||"").trim().toLowerCase(),name=String(data.displayName||"").trim();
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||name.length<2||name.length>80)return fail("ایمیل یا نام نمایشی معتبر نیست.");
    const userId=crypto.randomUUID(),inviteId=crypto.randomUUID(),token=randomToken(32),credentials=await hashPassword(randomToken(24));
    try{
      await env.DB.batch([
        env.DB.prepare("INSERT INTO network_users(id,email_normalized,display_name,password_hash,password_salt,account_status) VALUES(?,?,?,?,?,'invited')").bind(userId,email,name,credentials.hash,credentials.salt),
        env.DB.prepare("INSERT INTO network_invitations(id,user_id,token_hash,expires_at,created_by) VALUES(?,?,?,datetime('now','+48 hours'),?)").bind(inviteId,userId,await sha256(token),session.user_id),
        env.DB.prepare("INSERT INTO network_audit_log(id,actor_id,action_key,target_type,target_id) VALUES(?,?,'member.invited','user',?)").bind(crypto.randomUUID(),session.user_id,userId)
      ]);
    }catch{return fail("دعوت ایجاد نشد؛ ممکن است این ایمیل قبلاً ثبت شده باشد.",409);}
    return json({ok:true,userId,invitationToken:token,expiresInHours:48},201);
  }

  if(path==="/admin/roles" && request.method==="POST"){
    const gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;if(!await isSuperAdmin(env,session.user_id))return fail("فقط مدیر اصلی می‌تواند نقش مدیریتی واگذار کند.",403);
    if(!await csrf(request,session))return fail("توکن امنیتی معتبر نیست.",403);
    let data;try{data=await readBody(request);}catch(e){return fail(e.message);}
    const userId=String(data.userId||""),roleKey=String(data.roleKey||""),committeeId=String(data.committeeId||"");
    if(!userId||roleKey==="super_admin")return fail("این نقش قابل واگذاری نیست.",403);
    const role=await env.DB.prepare("SELECT id FROM network_roles WHERE role_key=?").bind(roleKey).first();
    const user=await env.DB.prepare("SELECT id FROM network_users WHERE id=? AND account_status='active'").bind(userId).first();
    if(!role||!user)return fail("کاربر یا نقش یافت نشد.",404);
    const scoped=["committee_manager","committee_secretary"].includes(roleKey);
    if(scoped&&!committeeId)return fail("برای این نقش، شناسه کمیته لازم است.");
    if(scoped&&!await env.DB.prepare("SELECT 1 FROM network_committees WHERE id=? AND status='active'").bind(committeeId).first())return fail("کمیته فعال یافت نشد.",404);
    const scopeType=scoped?"committee":"global",scopeId=scoped?committeeId:"";
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO network_user_roles(user_id,role_id,scope_type,scope_id,granted_by) VALUES(?,?,?,?,?)").bind(userId,role.id,scopeType,scopeId,session.user_id),
      ...(scoped?[
        env.DB.prepare("INSERT INTO network_committee_members(committee_id,user_id,member_role,status,appointed_by) VALUES(?,?,?,'active',?) ON CONFLICT(committee_id,user_id) DO UPDATE SET member_role=excluded.member_role,status='active',appointed_by=excluded.appointed_by").bind(committeeId,userId,roleKey==="committee_secretary"?"secretary":"moderator",session.user_id),
        env.DB.prepare("INSERT OR IGNORE INTO network_room_members(room_id,user_id,member_role) SELECT id,?,'moderator' FROM network_rooms WHERE committee_id=? AND room_type='committee'").bind(userId,committeeId)
      ]:[]),
      env.DB.prepare("INSERT INTO network_audit_log(id,actor_id,action_key,target_type,target_id,metadata_json) VALUES(?,?,'role.granted','user',?,?)").bind(crypto.randomUUID(),session.user_id,userId,JSON.stringify({roleKey,scopeType,scopeId}))
    ]);
    return json({ok:true});
  }

  if(path==="/committees" && request.method==="GET"){
    const gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;
    const global=await hasPermission(env,session.user_id,"committees.manage");
    const rows=global?await env.DB.prepare("SELECT c.id,c.title,c.slug,c.description,c.status FROM network_committees c WHERE c.status='active' ORDER BY c.title").all()
      :await env.DB.prepare("SELECT c.id,c.title,c.slug,c.description,c.status FROM network_committees c JOIN network_committee_members m ON m.committee_id=c.id WHERE m.user_id=? AND m.status='active' AND c.status='active' ORDER BY c.title").bind(session.user_id).all();
    return json({ok:true,committees:rows.results});
  }

  if(path==="/committees" && request.method==="POST"){
    const gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;if(!await hasPermission(env,session.user_id,"committees.manage"))return fail("مجوز ایجاد کمیته ندارید.",403);
    if(!await csrf(request,session))return fail("توکن امنیتی معتبر نیست.",403);
    let data;try{data=await readBody(request);}catch(e){return fail(e.message);}
    const title=String(data.title||"").trim(),slug=String(data.slug||"").trim().toLowerCase(),description=String(data.description||"").trim();
    if(title.length<2||title.length>120||!/^[a-z0-9-]{2,80}$/.test(slug)||description.length>2000)return fail("عنوان، شناسه یا توضیح کمیته معتبر نیست.");
    const id=crypto.randomUUID(),roomId=crypto.randomUUID();
    try{
      await env.DB.batch([
        env.DB.prepare("INSERT INTO network_committees(id,title,slug,description,created_by) VALUES(?,?,?,?,?)").bind(id,title,slug,description,session.user_id),
        env.DB.prepare("INSERT INTO network_committee_members(committee_id,user_id,member_role,status,appointed_by) VALUES(?,?,'moderator','active',?)").bind(id,session.user_id,session.user_id),
        env.DB.prepare("INSERT INTO network_user_roles(user_id,role_id,scope_type,scope_id,granted_by) VALUES(?,'role-committee-manager','committee',?,?)").bind(session.user_id,id,session.user_id),
        env.DB.prepare("INSERT INTO network_rooms(id,room_type,title,committee_id,created_by) VALUES(?,'committee',?,?,?)").bind(roomId,title,id,session.user_id),
        env.DB.prepare("INSERT INTO network_room_members(room_id,user_id,member_role) VALUES(?,?,'moderator')").bind(roomId,session.user_id),
        env.DB.prepare("INSERT INTO network_audit_log(id,actor_id,action_key,target_type,target_id) VALUES(?,?,'committee.created','committee',?)").bind(crypto.randomUUID(),session.user_id,id)
      ]);
    }catch{return fail("کمیته ایجاد نشد؛ شناسه ممکن است تکراری باشد.",409);}
    return json({ok:true,committeeId:id,roomId},201);
  }

  const memberMatch=path.match(/^\/committees\/([a-f0-9-]+)\/members$/i);
  if(memberMatch && request.method==="POST"){
    const committeeId=memberMatch[1],gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;if(!await hasPermission(env,session.user_id,"committee_members.manage",committeeId))return fail("در این کمیته مجوز مدیریت اعضا ندارید.",403);
    if(!await csrf(request,session))return fail("توکن امنیتی معتبر نیست.",403);
    let data;try{data=await readBody(request);}catch(e){return fail(e.message);}
    const userId=String(data.userId||""),memberRole=String(data.memberRole||"member");
    if(!userId||!["member","secretary","moderator"].includes(memberRole))return fail("عضو یا نوع نقش معتبر نیست.");
    const user=await env.DB.prepare("SELECT id FROM network_users WHERE id=? AND account_status='active'").bind(userId).first();
    if(!user)return fail("عضو فعال یافت نشد.",404);
    const role=memberRole==="secretary"?"secretary":"member";
    await env.DB.batch([
      env.DB.prepare("INSERT INTO network_committee_members(committee_id,user_id,member_role,status,appointed_by) VALUES(?,?,?,'active',?) ON CONFLICT(committee_id,user_id) DO UPDATE SET member_role=excluded.member_role,status='active',appointed_by=excluded.appointed_by").bind(committeeId,userId,role,session.user_id),
      env.DB.prepare("DELETE FROM network_user_roles WHERE user_id=? AND role_id='role-committee-secretary' AND scope_type='committee' AND scope_id=?").bind(userId,committeeId),
      ...(memberRole==="secretary"?[env.DB.prepare("INSERT OR IGNORE INTO network_user_roles(user_id,role_id,scope_type,scope_id,granted_by) VALUES(?,'role-committee-secretary','committee',?,?)").bind(userId,committeeId,session.user_id)]:[]),
      env.DB.prepare("INSERT OR IGNORE INTO network_room_members(room_id,user_id,member_role) SELECT r.id,?,'member' FROM network_rooms r WHERE r.committee_id=? AND r.room_type='committee'").bind(userId,committeeId)
    ]);
    return json({ok:true});
  }

  if(path==="/members" && request.method==="GET"){
    const gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;
    if(!await env.DB.prepare("SELECT 1 FROM network_user_roles WHERE user_id=? AND role_id='role-member' AND scope_type='global'").bind(session.user_id).first())return fail("فهرست اعضا فقط برای اعضای تأییدشده است.",403);
    const q=String(new URL(request.url).searchParams.get("q")||"").trim();
    if(q.length<2||q.length>80)return fail("برای جستجو حداقل دو نویسه وارد کنید.");
    const rows=await env.DB.prepare("SELECT id,display_name FROM network_users WHERE account_status='active' AND id<>? AND display_name LIKE ? ESCAPE '\\' ORDER BY display_name LIMIT 25").bind(session.user_id,"%"+q.replace(/[\\%_]/g,"\\  if(path==="/rooms" && request.method==="GET"){")+"%").all();
    return json({ok:true,members:rows.results});
  }
  if(path==="/rooms" && request.method==="GET"){
    const gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;
    const rows=await env.DB.prepare("SELECT r.id,r.room_type,r.title,r.committee_id,r.created_at FROM network_rooms r JOIN network_room_members m ON m.room_id=r.id WHERE m.user_id=? ORDER BY r.created_at DESC LIMIT 100").bind(session.user_id).all();
    return json({ok:true,rooms:rows.results});
  }
  if(path==="/rooms" && request.method==="POST"){
    const gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;if(!await csrf(request,session))return fail("توکن امنیتی معتبر نیست.",403);
    let data;try{data=await readBody(request);}catch(e){return fail(e.message);}
    const roomType=String(data.roomType||""),title=String(data.title||"").trim();
    let participantIds=Array.isArray(data.userIds)?data.userIds.map(x=>String(x)).filter(Boolean):[];
    participantIds=[...new Set(participantIds)].filter(x=>x!==session.user_id);
    if(!["direct","group"].includes(roomType))return fail("نوع اتاق معتبر نیست.");
    if(roomType==="direct" && participantIds.length!==1)return fail("گفتگوی خصوصی باید دقیقاً یک مخاطب داشته باشد.");
    if(roomType==="group" && (participantIds.length<1||participantIds.length>99||title.length<2||title.length>100))return fail("گروه باید نام معتبر و ۲ تا ۱۰۰ عضو داشته باشد.");
    const allIds=[session.user_id,...participantIds];
    const placeholders=allIds.map(()=>"?").join(",");
    const active=await env.DB.prepare("SELECT COUNT(*) AS n FROM network_users WHERE account_status='active' AND id IN ("+placeholders+")").bind(...allIds).first();
    if(Number(active?.n)!==allIds.length)return fail("یکی از کاربران انتخاب‌شده فعال نیست یا یافت نشد.",404);
    const id=crypto.randomUUID();
    if(roomType==="direct"){
      const pair=allIds.slice().sort().join(":");
      await env.DB.prepare("INSERT OR IGNORE INTO network_rooms(id,room_type,title,created_by,direct_pair_key) VALUES(?,'direct','',?,?)").bind(id,session.user_id,pair).run();
      const existing=await env.DB.prepare("SELECT id FROM network_rooms WHERE room_type='direct' AND direct_pair_key=?").bind(pair).first();
      const roomId=existing.id;
      await env.DB.batch(allIds.map(uid=>env.DB.prepare("INSERT OR IGNORE INTO network_room_members(room_id,user_id) VALUES(?,?)").bind(roomId,uid)));
      return json({ok:true,roomId,existing:roomId!==id},201);
    }
    await env.DB.prepare("INSERT INTO network_rooms(id,room_type,title,created_by) VALUES(?,'group',?,?)").bind(id,title,session.user_id).run();
    await env.DB.batch(allIds.map(uid=>env.DB.prepare("INSERT INTO network_room_members(room_id,user_id,member_role) VALUES(?,?,'member')").bind(id,uid)));
    return json({ok:true,roomId:id},201);
  }

  if(path==="/polls" && request.method==="GET"){
    const gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;
    const rows=await env.DB.prepare(`SELECT p.id,p.title,p.description,p.status,p.visibility,p.closes_at,p.created_at,
      (SELECT COUNT(*) FROM network_poll_votes v WHERE v.poll_id=p.id) AS vote_count
      FROM network_polls p WHERE p.status IN ('open','closed') AND
      (p.visibility='public' OR (p.visibility='members' AND EXISTS(SELECT 1 FROM network_user_roles ur WHERE ur.user_id=? AND ur.role_id='role-member' AND ur.scope_type='global'))
       OR (p.visibility='committee' AND EXISTS(SELECT 1 FROM network_committee_members cm WHERE cm.user_id=? AND cm.committee_id=p.committee_id AND cm.status='active')))
      ORDER BY p.created_at DESC LIMIT 50`).bind(session.user_id,session.user_id).all();
    return json({ok:true,polls:rows.results});
  }
  if(path==="/polls" && request.method==="POST"){
    const gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;if(!await csrf(request,session))return fail("توکن امنیتی معتبر نیست.",403);
    let data;try{data=await readBody(request);}catch(e){return fail(e.message);}
    const title=String(data.title||"").trim(),description=String(data.description||"").trim();
    const options=Array.isArray(data.options)?[...new Set(data.options.map(x=>String(x).trim()).filter(Boolean))]:[];
    const visibility=String(data.visibility||"members"),committeeId=String(data.committeeId||"")||null;
    if(title.length<3||title.length>200||description.length>2000||options.length<2||options.length>10||options.some(x=>x.length>250))return fail("عنوان یا گزینه‌های نظرسنجی معتبر نیستند.");
    if(!["public","members","committee"].includes(visibility))return fail("محدوده نظرسنجی معتبر نیست.");
    if(visibility==="committee"){
      if(!committeeId||!await hasPermission(env,session.user_id,"polls.manage",committeeId))return fail("برای این کمیته مجوز ایجاد نظرسنجی ندارید.",403);
    }else if(!await hasPermission(env,session.user_id,"polls.manage"))return fail("مجوز ایجاد نظرسنجی ندارید.",403);
    const id=crypto.randomUUID();
    try{
      await env.DB.batch([
        env.DB.prepare("INSERT INTO network_polls(id,committee_id,title,description,status,visibility,created_by,closes_at) VALUES(?,?,?,?,'open',?,?,?)").bind(id,committeeId,title,description,visibility,session.user_id,data.closesAt||null),
        ...options.map((option,index)=>env.DB.prepare("INSERT INTO network_poll_options(id,poll_id,option_text,sort_order) VALUES(?,?,?,?)").bind(crypto.randomUUID(),id,option,index))
      ]);
    }catch{return fail("نظرسنجی ایجاد نشد؛ تاریخ پایان یا اطلاعات واردشده را بررسی کنید.",400);}
    return json({ok:true,pollId:id},201);
  }
  const pollMatch=path.match(/^\/polls\/([a-f0-9-]+)$/i);
  if(pollMatch && request.method==="GET"){
    const pollId=pollMatch[1];
    const poll=await env.DB.prepare("SELECT id,committee_id,title,description,status,visibility,created_by,opens_at,closes_at FROM network_polls WHERE id=?").bind(pollId).first();
    if(!poll)return fail("نظرسنجی یافت نشد.",404);
    if(poll.visibility!=="public"){
      const gate=await requireSession(request,env);if(gate.error)return gate.error;
      const {session}=gate;
      if(poll.visibility==="members"){
        if(!await env.DB.prepare("SELECT 1 FROM network_user_roles WHERE user_id=? AND role_id='role-member' AND scope_type='global'").bind(session.user_id).first())return fail("این نظرسنجی ویژه اعضاست.",403);
      }else if(!await env.DB.prepare("SELECT 1 FROM network_committee_members WHERE user_id=? AND committee_id=? AND status='active'").bind(session.user_id,poll.committee_id).first())return fail("به این نظرسنجی دسترسی ندارید.",403);
    }
    const options=await env.DB.prepare("SELECT o.id,o.option_text,o.sort_order,(SELECT COUNT(*) FROM network_poll_votes v WHERE v.option_id=o.id) AS votes FROM network_poll_options o WHERE o.poll_id=? ORDER BY o.sort_order").bind(pollId).all();
    return json({ok:true,poll,options:options.results});
  }
  const voteMatch=path.match(/^\/polls\/([a-f0-9-]+)\/vote$/i);
  if(voteMatch && request.method==="POST"){
    const pollId=voteMatch[1],gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;if(!await csrf(request,session))return fail("توکن امنیتی معتبر نیست.",403);
    const poll=await env.DB.prepare("SELECT committee_id,status,visibility,opens_at,closes_at FROM network_polls WHERE id=?").bind(pollId).first();
    if(!poll)return fail("نظرسنجی یافت نشد.",404);
    if(poll.status!=="open"||(poll.opens_at&&poll.opens_at>new Date().toISOString())||(poll.closes_at&&poll.closes_at<=new Date().toISOString()))return fail("مهلت رأی‌گیری پایان یافته یا هنوز آغاز نشده است.",409);
    if(poll.visibility==="public"){
      if(!await hasPermission(env,session.user_id,"polls.vote"))return fail("مجوز رأی دادن ندارید.",403);
    }else if(poll.visibility==="members"){
      if(!await env.DB.prepare("SELECT 1 FROM network_user_roles WHERE user_id=? AND role_id='role-member' AND scope_type='global'").bind(session.user_id).first())return fail("این رأی‌گیری ویژه اعضاست.",403);
    }else if(!await hasPermission(env,session.user_id,"polls.vote",poll.committee_id))return fail("در این کمیته مجوز رأی دادن ندارید.",403);
    let data;try{data=await readBody(request);}catch(e){return fail(e.message);}
    const optionId=String(data.optionId||"");
    if(!await env.DB.prepare("SELECT 1 FROM network_poll_options WHERE id=? AND poll_id=?").bind(optionId,pollId).first())return fail("گزینه رأی متعلق به این نظرسنجی نیست.",400);
    try{await env.DB.prepare("INSERT INTO network_poll_votes(poll_id,option_id,voter_id) VALUES(?,?,?)").bind(pollId,optionId,session.user_id).run();}
    catch{return fail("رأی شما قبلاً ثبت شده یا امکان ثبت رأی وجود ندارد.",409);}
    return json({ok:true},201);
  }
  const closeMatch=path.match(/^\/polls\/([a-f0-9-]+)\/close$/i);
  if(closeMatch && request.method==="POST"){
    const pollId=closeMatch[1],gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;if(!await csrf(request,session))return fail("توکن امنیتی معتبر نیست.",403);
    const poll=await env.DB.prepare("SELECT committee_id,created_by FROM network_polls WHERE id=?").bind(pollId).first();
    if(!poll)return fail("نظرسنجی یافت نشد.",404);
    if(poll.created_by!==session.user_id&&!await hasPermission(env,session.user_id,"polls.manage",poll.committee_id||""))return fail("مجوز بستن نظرسنجی ندارید.",403);
    await env.DB.prepare("UPDATE network_polls SET status='closed' WHERE id=? AND status='open'").bind(pollId).run();
    return json({ok:true});
  }

  const messagesMatch=path.match(/^\/rooms\/([a-f0-9-]+)\/messages$/i);
  if(messagesMatch){
    const roomId=messagesMatch[1],gate=await requireSession(request,env);if(gate.error)return gate.error;
    const {session}=gate;
    const member=await env.DB.prepare("SELECT 1 FROM network_room_members WHERE room_id=? AND user_id=?").bind(roomId,session.user_id).first();
    if(!member)return fail("به این اتاق دسترسی ندارید.",403);
    if(request.method==="GET"){
      const limit=Math.min(50,Math.max(1,Number(new URL(request.url).searchParams.get("limit")||30)));
      const rows=await env.DB.prepare("SELECT id,sender_id,body,created_at,edited_at FROM network_messages WHERE room_id=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT ?").bind(roomId,limit).all();
      return json({ok:true,messages:rows.results.reverse()});
    }
    if(request.method==="POST"){
      if(!await csrf(request,session))return fail("توکن امنیتی معتبر نیست.",403);
      let data;try{data=await readBody(request);}catch(e){return fail(e.message);}
      const message=String(data.body||"").trim();
      if(!message||message.length>4000)return fail("پیام باید بین ۱ تا ۴۰۰۰ نویسه باشد.");
      const id=crypto.randomUUID();
      await env.DB.prepare("INSERT INTO network_messages(id,room_id,sender_id,body) VALUES(?,?,?,?)").bind(id,roomId,session.user_id,message).run();
      return json({ok:true,messageId:id},201);
    }
  }
  return null;
}
