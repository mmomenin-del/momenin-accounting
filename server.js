// Momenin Accounting PWA + Sync Server (Node.js 18+)
// Serves the installable app and its sync API from the same HTTPS origin.
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const PORT=Number(process.env.PORT||8080),TOKEN=process.env.SYNC_TOKEN||'',ROOT=__dirname,FILE=process.env.DATA_FILE||path.join(__dirname,'data.json');
if(!TOKEN||TOKEN.length<24){console.error('Set SYNC_TOKEN to a random secret of at least 24 characters.');process.exit(1)}
let state={revision:0,updatedAt:null,data:{},devices:[],logs:[]};
try{if(fs.existsSync(FILE))state=JSON.parse(fs.readFileSync(FILE,'utf8'));}catch(e){console.error('Could not read data file:',e.message);process.exit(1)}
let queue=Promise.resolve();
function persist(){fs.mkdirSync(path.dirname(FILE),{recursive:true});const tmp=FILE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state,null,2));fs.renameSync(tmp,FILE)}
function send(res,code,obj){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization, X-Device-Id, X-Device-Name','Access-Control-Allow-Methods':'GET, PUT, OPTIONS'});res.end(JSON.stringify(obj))}
function auth(req){const h=req.headers.authorization||'',got=h.startsWith('Bearer ')?h.slice(7):'',a=Buffer.from(got),b=Buffer.from(TOKEN);return a.length===b.length&&crypto.timingSafeEqual(a,b)}
function readBody(req){return new Promise((resolve,reject)=>{let s='',done=false;req.on('data',c=>{s+=c;if(s.length>50*1024*1024&&!done){done=true;reject(new Error('Payload too large'));req.destroy()}});req.on('end',()=>{if(done)return;try{resolve(JSON.parse(s||'{}'))}catch(e){reject(new Error('Invalid JSON'))}});req.on('error',e=>{if(!done)reject(e)})})}
function device(req){let name=String(req.headers['x-device-name']||'Device');try{name=decodeURIComponent(name)}catch{}return{id:String(req.headers['x-device-id']||'unknown').slice(0,120),name:name.slice(0,100),lastSeen:new Date().toISOString()}}
function touchDevice(req){const d=device(req),i=state.devices.findIndex(x=>x.id===d.id);if(i>=0)state.devices[i]=d;else state.devices.push(d);state.devices=state.devices.slice(-30);return d}
function log(action,d){state.logs.push({at:new Date().toISOString(),action,deviceName:d.name,deviceId:d.id,revision:state.revision});state.logs=state.logs.slice(-300)}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.txt':'text/plain; charset=utf-8'};
function staticFile(req,res){let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://local').pathname)}catch{return send(res,400,{error:'Bad URL'})}if(pathname==='/')pathname='/index.html';const file=path.resolve(ROOT,'.'+pathname);if(!file.startsWith(ROOT+path.sep)&&file!==path.join(ROOT,'index.html'))return send(res,403,{error:'Forbidden'});fs.stat(file,(err,st)=>{if(err||!st.isFile())return send(res,404,{error:'Not found'});res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':path.basename(file)==='index.html'?'no-cache':'public, max-age=3600'});fs.createReadStream(file).pipe(res)})}
const server=http.createServer(async(req,res)=>{
 if(req.method==='OPTIONS')return send(res,204,{});
 if(req.url==='/api/health'&&req.method==='GET')return send(res,200,{ok:true,service:'Momenin Sync',revision:state.revision});
 if(req.url.startsWith('/api/')){
  if(!auth(req))return send(res,401,{error:'Unauthorized'});
  try{
   if(req.url==='/api/state'&&req.method==='GET'){const d=touchDevice(req);log('دریافت وضعیت',d);persist();return send(res,200,{revision:state.revision,updatedAt:state.updatedAt,data:state.data})}
   if(req.url==='/api/state'&&req.method==='PUT'){
    const body=await readBody(req),expected=Number(body.expectedRevision);
    if(expected!==state.revision)return send(res,409,{error:'Revision conflict',revision:state.revision,updatedAt:state.updatedAt});
    if(!body.data||typeof body.data!=='object'||Array.isArray(body.data))return send(res,400,{error:'Invalid data'});
    for(const [k,v] of Object.entries(body.data)){if(!k.startsWith('momenin_')||k.startsWith('momenin_sync_')||typeof v!=='string')return send(res,400,{error:'Invalid key or value'});try{JSON.parse(v)}catch{return send(res,400,{error:'Invalid JSON value for '+k})}}
    const d=touchDevice(req);state.data=body.data;state.revision++;state.updatedAt=new Date().toISOString();log('ثبت/ارسال اطلاعات',d);persist();return send(res,200,{ok:true,revision:state.revision,updatedAt:state.updatedAt});
   }
   if(req.url==='/api/devices'&&req.method==='GET')return send(res,200,{devices:state.devices});
   if(req.url==='/api/logs'&&req.method==='GET')return send(res,200,{logs:state.logs});
   return send(res,404,{error:'Not found'});
  }catch(e){return send(res,400,{error:e.message})}
 }
 if(req.method==='GET'||req.method==='HEAD')return staticFile(req,res);
 return send(res,405,{error:'Method not allowed'});
});
server.listen(PORT,'0.0.0.0',()=>console.log('Momenin PWA + Sync listening on '+PORT));
