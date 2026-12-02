import assistantHTML from "./assistant.js";
if (url.pathname === "/assistant" || url.pathname === "/assistant/") {
  return new Response(assistantHTML, { headers });
}
const assistantHTML = String.raw`<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#102a43">
<title>دستیار مدیریت افق اندیشه</title>
<style>
:root{font-family:Tahoma,Arial,sans-serif;color:#172b4d;background:#f3f6fa}
*{box-sizing:border-box}
body{margin:0;line-height:1.8}
main{width:min(900px,94%);margin:24px auto}
header,section{background:white;border:1px solid #e1e8ef;border-radius:14px;padding:20px;margin-bottom:16px}
h1,h2{color:#102a43;margin-top:0}
label{display:block;font-weight:bold;margin:10px 0 4px}
input,textarea,select,button{font:inherit;width:100%;padding:11px;border:1px solid #cbd5df;border-radius:8px;margin:4px 0}
textarea{min-height:110px;resize:vertical}
button{background:#126b68;color:white;border:0;cursor:pointer;font-weight:bold}
button.secondary{background:#e8eef4;color:#17324d}
button.warn{background:#9b3b32}
button:disabled{opacity:.55;cursor:wait}
.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.hidden{display:none!important}
.notice{padding:10px;border-radius:8px;background:#eef5f7;white-space:pre-wrap}
.item{border-top:1px solid #e5e9ef;padding:12px 0}
.small{color:#62748a;font-size:14px}
.actions{display:flex;gap:8px;flex-wrap:wrap}
.actions button{width:auto;min-width:120px}
@media(max-width:600px){main{margin:10px auto}.row{grid-template-columns:1fr}header,section{padding:15px}}
</style>
</head>
<body>
<main>
<header>
<h1>دستیار مدیریت افق اندیشه</h1>
<p class="small">پنل فارسی برای مدیریت سایت. انتشار هر نوشته نیازمند تأیید جداگانه است.</p>
<div id="notice" class="notice" role="status" aria-live="polite">در حال بررسی وضعیت سایت…</div>
</header>

<section id="loginBox">
<h2 id="loginTitle">ورود مدیر</h2>
<p id="setupHint" class="small hidden">به نظر می‌رسد هنوز مدیر اولیه ساخته نشده است. فقط اگر اولین مدیر را خودتان ایجاد می‌کنید، توکن راه‌اندازی را وارد کنید.</p>
<form id="loginForm">
<div id="tokenWrap" class="hidden">
<label for="setupToken">توکن راه‌اندازی اولیه</label>
<input id="setupToken" type="password" autocomplete="off">
</div>
<label for="email">ایمیل مدیر</label>
<input id="email" type="email" autocomplete="username" required>
<label for="password">رمز عبور</label>
<input id="password" type="password" autocomplete="current-password" required minlength="12">
<button id="loginButton" type="submit">ورود</button>
</form>
</section>

<div id="panel" class="hidden">
<section>
<div class="actions">
<button id="refreshButton" class="secondary" type="button">به‌روزرسانی اطلاعات</button>
<button id="logoutButton" class="secondary" type="button">خروج امن</button>
</div>
<p id="health" class="small"></p>
</section>

<section>
<h2>آماده‌کردن نوشته</h2>
<p class="small">برای دیکته، ابتدا روی دکمهٔ میکروفون کنار فیلد بزنید و اجازهٔ میکروفون را فقط در مرورگر خودتان بدهید.</p>
<form id="postForm">
<label for="postType">نوع نوشته</label>
<select id="postType">
<option value="article">مقاله</option>
<option value="news">خبر</option>
</select>

<label for="postTitle">عنوان</label>
<div class="row">
<input id="postTitle" required minlength="2" placeholder="عنوان نوشته">
<button class="secondary voice" data-target="postTitle" type="button">🎙 دیکتهٔ عنوان</button>
</div>

<label for="postExcerpt">خلاصه</label>
<div class="row">
<textarea id="postExcerpt" placeholder="خلاصهٔ کوتاه"></textarea>
<button class="secondary voice" data-target="postExcerpt" type="button">🎙 دیکتهٔ خلاصه</button>
</div>

<label for="postBody">متن نوشته</label>
<div class="row">
<textarea id="postBody" placeholder="متن نوشته را وارد یا دیکته کنید"></textarea>
<button class="secondary voice" data-target="postBody" type="button">🎙 دیکتهٔ متن</button>
</div>

<label for="coverUrl">نشانی تصویر (اختیاری)</label>
<input id="coverUrl" type="url" placeholder="https://...">

<button id="saveDraft" type="submit">ذخیره به‌صورت پیش‌نویس</button>
</form>
</section>

<section>
<h2>نوشته‌های سایت</h2>
<div id="posts">برای بارگذاری، «به‌روزرسانی اطلاعات» را بزنید.</div>
</section>

<section>
<h2>پیام‌های دریافتی</h2>
<div id="messages">برای بارگذاری، «به‌روزرسانی اطلاعات» را بزنید.</div>
</section>
</div>
</main>

<script>
(function(){
"use strict";
const $=id=>document.getElementById(id);
let setupRequired=false;

function show(message){$("notice").textContent=message}
async function api(path,options){
  const response=await fetch(path,Object.assign({
    credentials:"same-origin",
    cache:"no-store",
    headers:{"content-type":"application/json"}
  },options||{}));
  let data={};
  try{data=await response.json()}catch{}
  if(!response.ok)throw new Error(data.error||("خطای سرور ("+response.status+")"));
  return data;
}
function textElement(tag,text,className){
  const el=document.createElement(tag);
  el.textContent=text==null?"":String(text);
  if(className)el.className=className;
  return el;
}
async function checkStatus(){
  const data=await api("/api/admin/status");
  setupRequired=!!data.setup;
  $("loginTitle").textContent=setupRequired?"ساخت مدیر اولیه":"ورود مدیر";
  $("setupHint").classList.toggle("hidden",!setupRequired);
  $("tokenWrap").classList.toggle("hidden",!setupRequired);
  $("setupToken").required=setupRequired;
  const logged=!!(await api("/api/admin/check")).ok;
  $("loginBox").classList.toggle("hidden",logged);
  $("panel").classList.toggle("hidden",!logged);
  if(logged)await refresh();
  else show(setupRequired?"برای راه‌اندازی اولیه، اطلاعات مدیر را وارد کنید.":"برای مدیریت سایت وارد شوید.");
}
async function refresh(){
  try{
    const health=await api("/api/health");
    $("health").textContent="وضعیت سایت: "+(health.ok?"فعال":"نیازمند بررسی")+
      " | اتصال دیتابیس: "+(health.database?"برقرار":"در دسترس نیست");
    const results=await Promise.all([
      api("/api/admin/posts"),
      api("/api/admin/messages")
    ]);
    renderPosts(results[0].posts||[]);
    renderMessages(results[1].messages||[]);
    show("اطلاعات پنل به‌روزرسانی شد.");
  }catch(error){show("خطا در دریافت اطلاعات: "+error.message)}
}
function renderPosts(posts){
  const root=$("posts");root.replaceChildren();
  if(!posts.length){root.append(textElement("p","هنوز نوشته‌ای ثبت نشده.","small"));return}
  posts.forEach(post=>{
    const item=textElement("article","","item");
    item.append(textElement("strong",post.title||"بدون عنوان"));
    item.append(textElement("p","نوع: "+(post.type==="news"?"خبر":"مقاله")+" | وضعیت: "+
      (post.status==="published"?"منتشرشده":"پیش‌نویس"),"small"));
    if(post.excerpt)item.append(textElement("p",post.excerpt));
    const actions=textElement("div","","actions");
    const button=textElement("button",post.status==="published"?"بازگرداندن به پیش‌نویس":"انتشار");
    button.type="button";
    button.className=post.status==="published"?"warn":"";
    button.addEventListener("click",async()=>{
      const next=post.status==="published"?"draft":"published";
      const question=next==="published"
        ?"این نوشته برای همهٔ بازدیدکنندگان منتشر شود؟"
        :"این نوشته از سایت برداشته و به پیش‌نویس برگردانده شود؟";
      if(!window.confirm(question))return;
      button.disabled=true;
      try{
        await api("/api/admin/posts/"+encodeURIComponent(post.id),{
          method:"PUT",body:JSON.stringify({status:next})
        });
        show(next==="published"?"نوشته منتشر شد.":"نوشته به پیش‌نویس برگشت.");
        await refresh();
      }catch(error){show("انجام نشد: "+error.message);button.disabled=false}
    });
    actions.append(button);item.append(actions);root.append(item);
  });
}
function renderMessages(messages){
  const root=$("messages");root.replaceChildren();
  if(!messages.length){root.append(textElement("p","پیامی برای نمایش نیست.","small"));return}
  messages.forEach(message=>{
    const item=textElement("article","","item");
    item.append(textElement("strong",(message.name||"بی‌نام")+" — "+(message.subject||"بدون موضوع")));
    item.append(textElement("p",message.email||""));
    item.append(textElement("p",message.message||""));
    item.append(textElement("p","وضعیت: "+(message.status||"نامشخص"),"small"));
    root.append(item);
  });
}
$("loginForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const button=$("loginButton");button.disabled=true;
  try{
    const body={
      email:$("email").value.trim(),
      password:$("password").value
    };
    if(setupRequired){
      body.token=$("setupToken").value;
      await api("/api/admin/setup",{method:"POST",body:JSON.stringify(body)});
    }else{
      await api("/api/admin/login",{method:"POST",body:JSON.stringify(body)});
    }
    $("password").value="";$("setupToken").value="";
    await checkStatus();
  }catch(error){show("ورود یا راه‌اندازی انجام نشد: "+error.message)}
  finally{button.disabled=false}
});
$("postForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const button=$("saveDraft");button.disabled=true;
  try{
    await api("/api/admin/posts",{
      method:"POST",
      body:JSON.stringify({
        type:$("postType").value,
        title:$("postTitle").value.trim(),
        excerpt:$("postExcerpt").value.trim(),
        body:$("postBody").value,
        cover_url:$("coverUrl").value.trim(),
        status:"draft"
      })
    });
    $("postForm").reset();
    show("پیش‌نویس ذخیره شد؛ هنوز منتشر نشده است.");
    await refresh();
  }catch(error){show("ذخیره انجام نشد: "+error.message)}
  finally{button.disabled=false}
});
$("refreshButton").addEventListener("click",refresh);
$("logoutButton").addEventListener("click",async()=>{
  try{await api("/api/admin/logout",{method:"POST"});await checkStatus()}
  catch(error){show("خروج انجام نشد: "+error.message)}
});
document.querySelectorAll(".voice").forEach(button=>{
  button.addEventListener("click",()=>{
    const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Recognition){show("دیکتهٔ صوتی در این مرورگر پشتیبانی نمی‌شود. از Chrome یا Edge به‌روز استفاده کنید یا متن را تایپ کنید.");return}
    const target=$(button.dataset.target);
    const recognition=new Recognition();
    recognition.lang="fa-IR";
    recognition.interimResults=false;
    recognition.maxAlternatives=1;
    button.disabled=true;
    show("گوش می‌دهم؛ صحبت کنید…");
    recognition.onresult=event=>{
      const transcript=event.results[0][0].transcript;
      target.value=(target.value?target.value+" ":"")+transcript;
      show("گفتار به متن تبدیل شد. لطفاً متن را بازبینی کنید.");
    };
    recognition.onerror=()=>show("دیکته انجام نشد. اجازهٔ میکروفون و اتصال اینترنت مرورگر را بررسی کنید.");
    recognition.onend=()=>{button.disabled=false};
    try{recognition.start()}catch(error){button.disabled=false;show("شروع میکروفون ممکن نشد: "+error.message)}
  });
});
checkStatus().catch(error=>show("اتصال پنل برقرار نشد: "+error.message));
})();
</script>
</body>
</html>`;

export default assistantHTML;
