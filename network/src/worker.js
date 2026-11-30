import {handleAuth} from "./auth.js";
import {handleCommunity} from "./community.js";

const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(!url.pathname.startsWith("/api/network")) return json({ok:false,error:"Not found"},404);
    if(request.method==="OPTIONS") return new Response(null,{status:204,headers:{"allow":"GET, POST, OPTIONS","cache-control":"no-store"}});
    try {
      const result=await handleAuth(url.pathname.slice("/api/network".length)||"/",request,env);
      if(result) return result;
      const community=await handleCommunity(url.pathname.slice("/api/network".length)||"/",request,env);
      if(community) return community;
      return json({ok:false,error:"مسیر یا روش درخواست شناخته‌شده نیست."},404);
    } catch(error) {
      // Internal exception details must never be returned to clients.
      return json({ok:false,error:"خطای داخلی رخ داد. شناسه پیگیری: "+crypto.randomUUID()},500);
    }
  }
};
