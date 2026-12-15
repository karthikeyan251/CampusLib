import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { all,one,run,transaction,seed } from './db.mjs';
import { identity,session,refresh,logout,login,profile,passwordHash,createReset,resetPassword,emailAddress,fail } from './auth.mjs';
import { issue,returnLoan,renew,reserve,cancel,advance,audit,maintain,stock } from './circulation.mjs';
import { catalog,saveBook,archive,importBooks,field,integer,isbnValue,dashboard,reports } from './models.mjs';
import { smtp,mail,schedule,paymentOrder,confirmPayment,googleBook,receipt } from './integrations.mjs';

const roles=new Set(['student','librarian','admin']);
const fixedStaff=[
  {role:'librarian',email:'librarian@gmail.com',name:'Librarian',password:process.env.LIBRARIAN_PASSWORD},
  {role:'admin',email:'admin@gmail.com',name:'Administrator',password:process.env.ADMIN_PASSWORD}
];
const reservedStaffEmails=new Set(fixedStaff.map(account=>account.email));
const publicUrl=process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
const routes=[];
const add=(method,path,role,handler)=>routes.push({method,pattern:new RegExp('^/api'+path.replaceAll(':id','(?<id>\\d+)')+'$'),role,handler});
const limits=new Map();
function throttle(key,max) {
  const now=Date.now();
  const entry=limits.get(key);
  if (!entry || entry.until<now) limits.set(key,{count:1,until:now+600000});
  else if (++entry.count>max) fail('Too many attempts. Try again in a few minutes.',429);
}
const send=(res,data,type='application/json; charset=utf-8')=>{
  res.setHeader('Content-Type',type);
  res.end(type.startsWith('application/json') ? JSON.stringify(data ?? {}) : data);
};
function attachment(res,name,content,type) {
  res.setHeader('Content-Disposition','attachment; filename="'+name+'"');
  send(res,content,type);
}
function csvCell(value) {
  let text=String(value ?? '');
  if (/^[\s]*[=+@-]|^[\t\r\n]/.test(text)) text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
}
async function body(req) {
  let size=0;
  const chunks=[];
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>1024*1024) fail('Request is too large.',413);
    chunks.push(chunk);
  }
  try {
    const value=JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { fail('Expected a JSON object.'); }
}
const userFields=b=>({name:field(b.name,'name',100),department:field(b.department,'department',100),year:integer(b.year,1,10,'year of study')});
add('GET','/config',null,()=>({payments:Boolean(process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_') && process.env.RAZORPAY_KEY_SECRET),email:Boolean(smtp)}));
add('POST','/register',null,async ({b,res})=>{
  const email=emailAddress(b.email),roll=field(b.roll,'roll number',40).toUpperCase();
  if (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Enter a valid email address.');
  if (b.role!=='student') fail('Only students can create an account.',403);
  if (reservedStaffEmails.has(email)) fail('This email is reserved for a library staff account.',409);
  const fields=userFields(b);
  const hash=await passwordHash(b.password);
  return transaction(()=>{
    if (one('SELECT id FROM users WHERE email=? OR roll=?',email,roll)) fail('Email or roll number is already registered.',409);
    const id=Number(run('INSERT INTO users(email,password,name,roll,department,year) VALUES(?,?,?,?,?,?)',email,hash,fields.name,roll,fields.department,fields.year).lastInsertRowid);
    const user=profile(id);
    audit(user,'account.registered',{id});
    return session(res,user);
  });
});
add('POST','/login',null,async ({b,res})=>{
  if (!roles.has(b.role)) fail('Choose a role to sign in.');
  if (process.env.CAMPUSLIB_TEST_FIXTURES!=='1' && ['student@campus.test','librarian@campus.test','admin@campus.test'].includes(emailAddress(b.email))) fail('Email or password is incorrect, or the account is blocked.',401);
  const user=await login(b.email,b.password,b.role);
  audit(user,'account.login',{});
  return session(res,user);
});
add('POST','/refresh',null,({req,res})=>refresh(req,res));
add('POST','/logout',null,({req,res,user})=>logout(req,res,user));
add('POST','/logout-all','any',({req,res,user})=>{
  logout(req,res,user,true);
  audit(user,'account.logout_all',{});
});
add('POST','/forgot',null,async ({b})=>{
  if (!smtp) fail('Password-reset email is disabled. Configure SMTP first.',503);
  const reset=reservedStaffEmails.has(emailAddress(b.email)) ? undefined : createReset(b.email);
  if (reset) {
    const url=new URL(publicUrl || 'http://localhost:'+port);
    url.searchParams.set('reset',reset.token);
    await mail(reset.email,'Reset your CampusLib password','This link expires in 30 minutes. '+url);
  }
  return {message:'If the account exists, a reset link was sent.'};
});
add('POST','/reset',null,({b})=>resetPassword(b.token,b.password));
add('GET','/me','any',({user})=>({user}));
add('PATCH','/me','any',({user,b})=>transaction(()=>{
  const name=field(b.name,'name',100);
  if (user.role==='student') {
    const {department,year}=userFields(b);
    run('UPDATE users SET name=?,department=?,year=? WHERE id=?',name,department,year,user.id);
  } else run('UPDATE users SET name=? WHERE id=?',name,user.id);
  audit(user,'account.profile_updated',{});
  return {user:profile(user.id)};
}));
add('GET','/catalog','any',({query,user})=>catalog(query,user));
add('GET','/books/:id','any',({id})=>{
  const book=one('SELECT b.*, '+stock+' AS available FROM books b WHERE id=? AND archived=0',id);
  if (!book) fail('Book not found.',404);
  return {book,reviews:all('SELECT r.*,u.name FROM reviews r JOIN users u ON u.id=r.student WHERE r.book=? ORDER BY r.student',id)};
});
add('POST','/books','staff',({user,b})=>transaction(()=>saveBook(user,b)));
add('PATCH','/books/:id','staff',({user,b,id})=>transaction(()=>saveBook(user,b,id)));
add('DELETE','/books/:id','staff',({user,id})=>archive(user,id));
add('POST','/books/import','staff',({user,b})=>importBooks(user,field(b.csv,'CSV data',900000)));
add('GET','/isbn','staff',({query})=>googleBook(isbnValue(query.get('isbn'))));
add('GET','/dashboard','any',({user})=>{maintain();return dashboard(user);});
add('POST','/issue','staff',({user,b})=>issue(user,field(b.roll,'roll number',40).toUpperCase(),isbnValue(b.isbn)));
add('POST','/loans/:id/return','staff',({user,id,b})=>returnLoan(user,id,b.condition));
add('POST','/loans/:id/renew','any',({user,id})=>renew(user,id));
add('POST','/books/:id/reserve','student',({user,id})=>reserve(user,id));
add('DELETE','/reservations/:id','student',({user,id})=>cancel(user,id));
add('PATCH','/fines/:id','staff',({user,id,b})=>transaction(()=>{
  const waive=b.status==='waived';
  if (!waive && b.status!=='paid') fail('Choose a valid fine status.');
  if (waive && user.role!=='admin') fail('Only an admin can waive fines.',403);
  const reason=waive ? field(b.reason,'waiver reason',500) : null;
  if (!run("UPDATE fines SET status=?,reason=?,resolved=? WHERE id=? AND status='pending'",b.status,reason,Date.now(),id).changes) fail('No pending fine was found.',404);
  audit(user,'fine.'+b.status,{id,reason});
}));
add('GET','/fines/:id/receipt','any',({res,user,id})=>{
  const fine=one("SELECT f.*,u.name,u.roll,b.title,l.student FROM fines f JOIN loans l ON l.id=f.loan JOIN books b ON b.id=l.book JOIN users u ON u.id=l.student WHERE f.id=? AND f.status='paid'",id);
  if (!fine || (user.role==='student' && user.id!==fine.student)) fail('A paid receipt was not found.',404);
  attachment(res,'campuslib-receipt-'+id+'.pdf',receipt(fine),'application/pdf');
});
add('POST','/fines/:id/order','student',({user,id})=>paymentOrder(user,id));
add('POST','/payments/confirm','student',({user,b})=>confirmPayment(user,b));
add('PATCH','/notifications','student',({user})=>run('UPDATE notices SET seen=1 WHERE student=?',user.id));
add('PATCH','/students/:id','admin',({user,id,b})=>transaction(()=>{
  const blocked=Number(b.blocked===true);
  if (!run("UPDATE users SET blocked=? WHERE id=? AND role='student'",blocked,id).changes) fail('Student not found.',404);
  if (blocked) {
    run('DELETE FROM sessions WHERE user=?',id);
    run('DELETE FROM resets WHERE user=?',id);
    const reservations=all("SELECT id,book FROM reservations WHERE student=? AND status IN ('waiting','ready')",id);
    for (const row of reservations) {
      run("UPDATE reservations SET status='cancelled' WHERE id=?",row.id);
      advance(row.book);
    }
  }
  audit(user,blocked?'student.blocked':'student.reactivated',{id});
}));
add('PUT','/books/:id/review','student',({user,id,b})=>transaction(()=>{
  if (!one('SELECT id FROM books WHERE id=? AND archived=0',id)) fail('Book not found.',404);
  const rating=integer(b.rating,1,5,'rating'),comment=field(b.comment,'review',1000);
  run('INSERT INTO reviews VALUES(?,?,?,?) ON CONFLICT(student,book) DO UPDATE SET rating=excluded.rating,comment=excluded.comment',user.id,id,rating,comment);
  audit(user,'book.reviewed',{id,rating});
}));
add('POST','/wishlist','student',({user,b})=>transaction(()=>{
  const title=field(b.title,'title'),author=String(b.author || '').trim().slice(0,150);
  const id=Number(run('INSERT INTO wishlist(student,title,author,created) VALUES(?,?,?,?)',user.id,title,author,Date.now()).lastInsertRowid);
  audit(user,'wishlist.requested',{id});
  return {id};
}));
add('GET','/reports.csv','admin',({res})=>{
  const data=reports();
  const rows=[['Report','Label','Value'],...['books','months','categories','borrowers','collections'].flatMap(key=>data[key].map(row=>[key,row.label,row.value])),['students','Active students',data.active],['fines','Total collected (INR)',data.collected]];
  attachment(res,'campuslib-report.csv','\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n'),'text/csv; charset=utf-8');
});

const assets={'/':['index.html','text/html'], '/app.js':['app.js','text/javascript'], '/styles.css':['styles.css','text/css'], '/logo.svg':['logo.svg','image/svg+xml']};
const port=Number(process.env.PORT || 3000);
seed();
for (const account of fixedStaff) {
  if (!account.password) continue;
  const existing=one('SELECT * FROM users WHERE email=?',account.email);
  if (existing && existing.role!==account.role) throw new Error('A reserved staff email belongs to a different role.');
  if (existing && await login(account.email,account.password,account.role).catch(error=>{
    if (error.status!==401) throw error;
    return null;
  })) continue;
  const hash=await passwordHash(account.password);
  transaction(()=>{
    if (existing) {
      run('UPDATE users SET password=? WHERE id=?',hash,existing.id);
      run('DELETE FROM sessions WHERE user=?',existing.id);
      run('DELETE FROM resets WHERE user=?',existing.id);
    } else run('INSERT INTO users(email,password,role,name) VALUES(?,?,?,?)',account.email,hash,account.role,account.name);
  });
}
if (process.env.STAFF_EMAIL && process.env.STAFF_PASSWORD) {
  const role=process.env.STAFF_ROLE || 'admin';
  if (!['admin','librarian'].includes(role)) throw new Error('STAFF_ROLE must be admin or librarian.');
  const email=emailAddress(process.env.STAFF_EMAIL);
  if (!one('SELECT id FROM users WHERE email=?',email)) {
    run('INSERT INTO users(email,password,role,name) VALUES(?,?,?,?)',email,await passwordHash(process.env.STAFF_PASSWORD),role,process.env.STAFF_NAME || 'Library staff');
  }
}
maintain();
if (process.env.DISABLE_CRON!=='1') schedule();
const cleanup=setInterval(()=>{
  const now=Date.now();
  for (const [key,entry] of limits) if (entry.until<=now) limits.delete(key);
  run('DELETE FROM sessions WHERE expires<=?',now);
  run('DELETE FROM resets WHERE expires<=?',now);
},600000);
cleanup.unref();

const server=createServer(async (req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self' https://checkout.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://*.razorpay.com; frame-ancestors 'none'; base-uri 'none'");
  try {
    const url=new URL(req.url,'http://localhost');
    if (assets[url.pathname] && Object.hasOwn(assets,url.pathname) && req.method==='GET') {
      const [file,type]=assets[url.pathname];
      return send(res,await readFile(new URL('./public/'+file,import.meta.url)),type+'; charset=utf-8');
    }
    res.setHeader('Cache-Control','no-store');
    const match=routes.find(route=>route.method===req.method && route.pattern.test(url.pathname));
    if (!match) fail('Page not found.',404);
    if (!['GET','HEAD'].includes(req.method)) {
      const expected=publicUrl ? new URL(publicUrl).origin : (process.env.SECURE_COOKIES==='1'?'https://':'http://')+req.headers.host;
      if (req.headers.origin && req.headers.origin!==expected) fail('Cross-site requests are not allowed.',403);
      if (req.headers['sec-fetch-site']==='cross-site') fail('Cross-site requests are not allowed.',403);
      if (/^\/api\/(login|register|forgot|reset)$/.test(url.pathname)) throttle(url.pathname+':'+req.socket.remoteAddress,20);
    }
    const user=identity(req);
    if (match.role && !user) fail('Please sign in.',401);
    if (match.role==='staff' ? !['librarian','admin'].includes(user.role) : match.role && match.role!=='any' && match.role!==user.role) fail('You do not have access to this action.',403);
    const b=['POST','PATCH','PUT'].includes(req.method) ? await body(req) : {};
    const id=Number(url.pathname.match(match.pattern).groups?.id);
    const result=await match.handler({req,res,user,b,id,query:url.searchParams});
    if (!res.writableEnded) send(res,result);
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) {
      res.statusCode=error.status || 500;
      send(res,{error:error.status ? error.message : 'CampusLib could not complete this request.'});
    } else res.end();
  }
});
server.listen(port,process.env.HOST || '127.0.0.1',()=>console.log('CampusLib ready at http://localhost:'+server.address().port));



