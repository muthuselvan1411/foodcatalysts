const fs = require('fs'), os = require('os'), path = require('path');
const {spawn,execFileSync}=require('child_process');
const root=path.join(__dirname,'..'), data=fs.mkdtempSync(path.join(os.tmpdir(),'fc-email-'));
const port=3930, base=`http://localhost:${port}`;
const env={...process.env,DATA_DIR:data,PORT:String(port),NODE_ENV:'test',LIVE_SITE:'',RAZORPAY_KEY_ID:''};
function client(){const jar={};async function call(method,url,body){const h={cookie:Object.entries(jar).map(([k,v])=>`${k}=${v}`).join('; ')};if(body&&!(body instanceof FormData))h['content-type']='application/json';const r=await fetch(base+url,{method,headers:h,body:body instanceof FormData?body:body?JSON.stringify(body):undefined});for(const c of r.headers.getSetCookie()){const [kv]=c.split(';'),i=kv.indexOf('=');jar[kv.slice(0,i)]=kv.slice(i+1)}let value;try{value=await r.json()}catch{value=await r.text()}return {status:r.status,value}}return {get:u=>call('GET',u),post:(u,b)=>call('POST',u,b)}}
(async()=>{let server;try{
 execFileSync(process.execPath,[path.join(root,'scripts/first_run.js')],{env,stdio:'ignore'});
 server=spawn(process.execPath,[path.join(root,'server.js')],{env,stdio:'ignore'});
 for(let i=0;i<100;i++){try{const r=await fetch(base);if(r.ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 const a=client(),s=client(),l=client();
 const admin=await a.post('/api/account/login',{ident:'admin@foodcatalysts.local',password:'Admin@12345'});
 const sent=await s.post('/api/account/email-otp/send',{email:'emailstudent@example.com'});
 const needProfile=await s.post('/api/account/email-otp/verify',{email:'emailstudent@example.com',code:'123456',mode:'signup'});
 const sign=await s.post('/api/account/email-otp/verify',{email:'emailstudent@example.com',code:'123456',mode:'signup',name:'Email Student',password:'ExamplePass123!'});
 const sentAgain=await l.post('/api/account/email-otp/send',{email:'emailstudent@example.com'});
 const login=await l.post('/api/account/email-otp/verify',{email:'emailstudent@example.com',code:'123456',mode:'login'});
 const blockedWhileActive=login.status===403;
 await s.post('/api/account/logout',{});
 const afterLogout=await l.post('/api/account/email-otp/verify',{email:'emailstudent@example.com',code:'123456',mode:'login'});
 await l.post('/api/account/logout',{});
 await s.post('/api/account/login',{ident:'emailstudent@example.com',password:'ExamplePass123!'});
 const reset=await a.post(`/api/admin/users/${sign.value.user.id}/password`,{password:'NewStrongPass123'});
 const relog=await s.post('/api/account/login',{ident:'emailstudent@example.com',password:'NewStrongPass123'});
 const checkout=await s.post('/api/shop/checkout',{agree:true,items:['ch1-v1'],bill:{name:'Email Student',email:'emailstudent@example.com',state:'Tamil Nadu'}});
 const otp=await s.post('/api/account/otp/send',{phone:'9876543210'});
 const books=(await a.get('/api/admin/books')).value.books;
 const book=books[0];
 const group=await a.post(`/api/admin/books/${book.id}/group`,{group:'test_batch'});
 const lib=await s.get('/api/account/library');
 const courses=(await a.get('/api/admin/store/courses')).value.courses;
 const course=courses[0];
 const form=new FormData();form.append('cover',new Blob([fs.readFileSync(path.join(root,'public/fc_logo.png'))],{type:'image/png'}),'logo.png');
 const cover=await a.post(`/api/admin/store/courses/${course.id}/cover`,form);
 const publicCover=cover.value.url?await fetch(base+cover.value.url):null;
 const results={admin:admin.status,otpSent:sent.status,needProfile:needProfile.value.needProfile,signup:sign.status,otpSentAgain:sentAgain.status,blockedWhileActive,emailLoginAfterLogout:afterLogout.status,otpDisabled:otp.status,checkout:checkout.status,checkoutDemo:checkout.value.demo,passwordReset:reset.status,newPasswordLogin:relog.status,group:group.status,libraryHasBatch:(lib.value.testBatch||[]).some(x=>x.id===book.id),coverUpload:cover.status,coverFetch:publicCover?.status};
 console.log(results);
 if(admin.status!==200||sent.status!==200||!needProfile.value.needProfile||sign.status!==200||sentAgain.status!==200||!blockedWhileActive||afterLogout.status!==200||otp.status!==410||checkout.status!==200||!checkout.value.demo||reset.status!==200||relog.status!==200||group.status!==200||!results.libraryHasBatch||cover.status!==200||results.coverFetch!==200)process.exitCode=1;
}catch(e){console.error(e);process.exitCode=1}finally{if(server)server.kill();fs.rmSync(data,{recursive:true,force:true})}})();
