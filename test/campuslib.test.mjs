import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';

test('CampusLib workflow across student, librarian, and admin accounts',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'campuslib-'));
  const dbPath=join(directory,'test.sqlite');
  const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,CAMPUSLIB_TEST_FIXTURES:'1',LIBRARIAN_PASSWORD:'LibrarianTest!1',ADMIN_PASSWORD:'AdminTest!1',DB_PATH:dbPath,PORT:'0',HOST:'127.0.0.1',DISABLE_CRON:'1',SECURE_COOKIES:'0',SMTP_URL:'',RAZORPAY_KEY_ID:''}});
  let stderr='',sql;
  child.stderr.on('data',chunk=>stderr+=chunk);
  t.after(async()=>{
    sql?.close();
    if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}
    rmSync(directory,{recursive:true,force:true});
  });
  const port=await new Promise((resolve,reject)=>{
    let stdout='';
    const timer=setTimeout(()=>reject(new Error('Server did not start: '+stderr)),8000);
    child.stdout.on('data',chunk=>{
      stdout+=chunk;
      const match=stdout.match(/localhost:(\d+)/);
      if(match){clearTimeout(timer);resolve(match[1]);}
    });
    child.once('exit',()=>{clearTimeout(timer);reject(new Error(stderr));});
    child.once('error',reject);
  });
  sql=new DatabaseSync(dbPath);
  const base='http://127.0.0.1:'+port;
  function client(){
    const cookies=new Map();
    return async (path,method='GET',body,expected=200)=>{
      const response=await fetch(base+path,{method,headers:{Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; '),'Content-Type':'application/json'},...(body && {body:JSON.stringify(body)})});
      for(const cookie of response.headers.getSetCookie()){
        const pair=cookie.split(';')[0],delimiter=pair.indexOf('=');
        cookies.set(pair.slice(0,delimiter),pair.slice(delimiter+1));
      }
      const type=response.headers.get('content-type');
      const result=type?.includes('json')?await response.json():await response.text();
      assert.equal(response.status,expected,path+': '+JSON.stringify(result).slice(0,260));
      return result;
    };
  }
  const anonymous=client(),student=client(),staff=client(),admin=client(),second=client(),third=client();
  const signIn=(request,role)=>request('/api/login','POST',{email:role==='student'?'student@campus.test':role+'@gmail.com',password:{student:'CampusDemo!26',librarian:'LibrarianTest!1',admin:'AdminTest!1'}[role],role});
  const register=(request,roll)=>request('/api/register','POST',{email:roll+'@campus.test',password:'CampusDemo!29',roll,name:roll,department:'History',year:3,role:'student'});
  assert.match(await anonymous('/'),/CampusLib/);
  await anonymous('/api/catalog','GET',null,401);
  await anonymous('/api/login','POST',{email:'admin@gmail.com',password:'AdminTest!1',role:'student'},401);
  await anonymous('/api/register','POST',{email:'newadmin@campus.test',roll:'NEWADMIN',name:'New Admin',year:2,department:'History',password:'ValidTest!1',role:'admin'},403);
  await signIn(student,'student');
  await signIn(staff,'librarian');
  await signIn(admin,'admin');
  const {user:registered}=await register(second,'CL102');
  await register(third,'CL103');
  assert.equal(registered.role,'student');
  assert.match(sql.prepare('SELECT password FROM users WHERE id=?').get(registered.id).password,/^\$2/);
  await second('/api/refresh','POST');
  assert.equal((await second('/api/me')).user.roll,'CL102');
  await student('/api/books','POST',{},403);
  await staff('/api/reports.csv','GET',null,403);
  const results=await student('/api/catalog?q=Atmoic');
  assert.equal(results.books[0].title,'Atomic Habits');
  assert.equal((await student('/api/catalog?page=2')).books.length,4);
  assert.equal((await student('/api/catalog?available=1&category=Technology')).total,1);
  assert.equal((await student('/api/dashboard')).fines[0].amount,6);

  const isbn='9780135957059',bookId=7;
  await second('/api/books/'+bookId+'/reserve','POST');
  await third('/api/books/'+bookId+'/reserve','POST');
  assert.equal((await third('/api/dashboard')).reservations[0].position,2);
  await student('/api/loans/1/renew','POST',{},400);
  await staff('/api/loans/1/return','POST',{condition:'good'});
  assert.equal((await second('/api/dashboard')).reservations[0].status,'ready');
  assert.match((await second('/api/dashboard')).notifications[0].message,/ready for pickup/);
  await staff('/api/issue','POST',{roll:'CL103',isbn},400);
  sql.prepare("UPDATE reservations SET expires=0 WHERE status='ready'").run();
  assert.equal((await third('/api/dashboard')).reservations[0].status,'ready');
  const issued=await staff('/api/issue','POST',{roll:'CL103',isbn});
  assert.ok(issued.due-Date.now()>13*86400000);
  await third('/api/loans/'+issued.id+'/renew','POST',{});
  await third('/api/loans/'+issued.id+'/renew','POST',{},400);
  sql.prepare('UPDATE loans SET due=? WHERE id=?').run(Date.now()-2.5*86400000,issued.id);
  await staff('/api/issue','POST',{roll:'CL103',isbn:'9780735211292'},400);
  const returned=await staff('/api/loans/'+issued.id+'/return','POST',{condition:'damaged'});
  assert.equal(returned.amount,106);
  await staff('/api/issue','POST',{roll:'CL103',isbn:'9780735211292'},400);
  const fine=(await third('/api/dashboard')).fines[0].id;
  await staff('/api/fines/'+fine,'PATCH',{status:'waived',reason:'Appeal'},403);
  await staff('/api/fines/'+fine,'PATCH',{status:'paid'});
  assert.match(await third('/api/fines/'+fine+'/receipt'),/^%PDF-1.4/);
  await second('/api/fines/'+fine+'/receipt','GET',null,404);
  for(const next of ['9780735211292','9780465050659','9780132350884'])await staff('/api/issue','POST',{roll:'CL103',isbn:next});
  await staff('/api/issue','POST',{roll:'CL103',isbn:'9781455586691'},400);
  await staff('/api/issue','POST',{roll:'CL102',isbn:'9780321573513'},400);

  const imported='title,author,isbn,category,shelf,copies,year,cover,reference\n"Test, Revised",Example Author,9781111111111,History,H-1,2,2024,,false';
  assert.equal((await staff('/api/books/import','POST',{csv:imported})).count,1);
  const newBook=(await staff('/api/catalog?q=9781111111111')).books[0];
  assert.equal(newBook.title,'Test, Revised');
  await second('/api/books/'+newBook.id+'/review','PUT',{rating:5,comment:'Excellent.'});
  assert.equal((await student('/api/books/'+newBook.id)).reviews[0].rating,5);
  await second('/api/wishlist','POST',{title:'New request'});
  assert.equal((await staff('/api/dashboard')).wishlist[0].title,'New request');
  await staff('/api/books/'+newBook.id,'DELETE');
  assert.equal((await staff('/api/catalog?q=9781111111111')).total,0);
  assert.match(await admin('/api/reports.csv'),/Total collected/);
  assert.ok((await admin('/api/dashboard')).audit.some(a=>a.action==='loan.issued'));
  await admin('/api/students/'+registered.id,'PATCH',{blocked:true});
  await second('/api/me','GET',null,401);
  await admin('/api/students/'+registered.id,'PATCH',{blocked:false});
  await second('/api/login','POST',{email:'CL102@campus.test',password:'CampusDemo!29',role:'student'});
  const secondDevice=client();
  await secondDevice('/api/login','POST',{email:'CL102@campus.test',password:'CampusDemo!29',role:'student'});
  await second('/api/logout-all','POST');
  await secondDevice('/api/me','GET',null,401);
});
