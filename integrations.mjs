import { createHmac, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';
import cron from 'node-cron';
import { all,one,run,transaction,day } from './db.mjs';
import { fail } from './auth.mjs';
import { audit,maintain } from './circulation.mjs';

export const smtp = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;
export const mail = (to,subject,text) => smtp.sendMail({from:process.env.MAIL_FROM,to,subject,text});
export function schedule() {
  const timezone=process.env.LIBRARY_TIMEZONE || 'Asia/Kolkata';
  const options={timezone,noOverlap:true};
  cron.schedule('* * * * *',maintain,options);
  if (!smtp) return;
  cron.schedule('*/15 * * * *',async () => {
    const now=Date.now();
    const loans=all('SELECT l.id,l.due,b.title,u.email FROM loans l JOIN books b ON b.id=l.book JOIN users u ON u.id=l.student WHERE l.returned IS NULL AND l.due>? AND l.due<=? AND u.blocked=0',now,now+2*day);
    for (const loan of loans) {
      const event='due:'+loan.id+':'+loan.due;
      if (one('SELECT event FROM mail_events WHERE event=?',event)) continue;
      await mail(loan.email,'CampusLib due date reminder',loan.title+' is due '+new Date(loan.due).toLocaleString('en-IN',{timeZone:timezone})+'.');
      run('INSERT OR IGNORE INTO mail_events VALUES(?,?)',event,Date.now());
    }
  },options);
  cron.schedule('0 8 * * *',async () => {
    const overdue=all('SELECT b.title,u.roll,u.name,l.due FROM loans l JOIN books b ON b.id=l.book JOIN users u ON u.id=l.student WHERE l.returned IS NULL AND l.due<? ORDER BY l.due',Date.now());
    const text=overdue.map(row=>[row.title,row.roll,row.name,new Date(row.due).toLocaleDateString('en-IN',{timeZone:timezone})].join(' | ')).join('\n') || 'No overdue loans.';
    for (const {email} of all("SELECT email FROM users WHERE role='librarian' AND blocked=0")) await mail(email,'CampusLib daily overdue report',text);
  },options);
}
const keys = () => {
  const key=process.env.RAZORPAY_KEY_ID;
  const secret=process.env.RAZORPAY_KEY_SECRET;
  if (!key?.startsWith('rzp_test_') || !secret) fail('Razorpay test payments are not configured.',503);
  return {key,secret};
};
async function razor(path,options={}) {
  const {key,secret}=keys();
  const result=await fetch('https://api.razorpay.com/v1/'+path,{...options,signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json',Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64')}});
  if (!result.ok) fail('Razorpay could not process this request.',502);
  return result.json();
}
export async function paymentOrder(user,id) {
  const fine=one("SELECT f.* FROM fines f JOIN loans l ON l.id=f.loan WHERE f.id=? AND l.student=? AND f.status='pending'",id,user.id);
  if (!fine) fail('No pending fine was found.',404);
  const order=await razor('orders',{method:'POST',body:JSON.stringify({amount:fine.amount*100,currency:'INR',receipt:'campus-fine-'+id})});
  run('INSERT INTO orders VALUES(?,?,?)',order.id,id,user.id);
  return {key:keys().key,id:order.id,amount:order.amount,currency:order.currency};
}
export async function confirmPayment(user,body) {
  const id=String(body.razorpay_order_id || '');
  const payment=String(body.razorpay_payment_id || '');
  const sig=String(body.razorpay_signature || '');
  const order=one('SELECT o.*,f.amount,f.status,f.payment FROM orders o JOIN fines f ON f.id=o.fine WHERE o.id=? AND o.student=?',id,user.id);
  const expected=createHmac('sha256',keys().secret).update(id+'|'+payment).digest('hex');
  if (!order || !/^pay_[A-Za-z0-9]+$/.test(payment) || !/^[a-f0-9]{64}$/.test(sig) || !timingSafeEqual(Buffer.from(sig),Buffer.from(expected))) fail('Payment verification failed.');
  if (order.payment===payment) return {};
  const remote=await razor('payments/'+payment);
  if (remote.status!=='captured' || remote.amount!==order.amount*100 || remote.order_id!==id || remote.currency!=='INR') fail('Razorpay has not confirmed capture of this payment.');
  return transaction(() => {
    const result=run("UPDATE fines SET status='paid',resolved=?,payment=? WHERE id=? AND status='pending'",Date.now(),payment,order.fine);
    if (result.changes) audit(user,'fine.online_paid',{id:order.fine,payment});
    else if (one('SELECT payment FROM fines WHERE id=?',order.fine)?.payment!==payment) fail('This fine was already resolved. Contact the library about payment '+payment+'.',409);
    return {};
  });
}
export async function googleBook(isbn) {
  const url=new URL('https://www.googleapis.com/books/v1/volumes');
  url.searchParams.set('q','isbn:'+isbn);
  if (process.env.GOOGLE_BOOKS_KEY) url.searchParams.set('key',process.env.GOOGLE_BOOKS_KEY);
  const result=await fetch(url,{signal:AbortSignal.timeout(8000)});
  if (!result.ok) fail('Google Books is currently unavailable.',502);
  const info=(await result.json()).items?.[0]?.volumeInfo;
  if (!info) fail('Google Books did not find this ISBN.',404);
  return {title:info.title,author:info.authors?.join(', ') || '',category:info.categories?.[0] || '',year:Number(info.publishedDate?.slice(0,4)) || '',cover:info.imageLinks?.thumbnail?.replace(/^http:/,'https:') || ''};
}
export function receipt(fine) {
  const escape=value=>String(value).replace(/[^ -~]/g,'?').replace(/[\\()]/g,'\\$&');
  const lines=['CampusLib | Fine receipt','Receipt #'+fine.id,'Student: '+fine.name+' ('+fine.roll+')','Book: '+fine.title,'Amount recorded: INR '+fine.amount,'Paid on: '+new Date(fine.resolved).toISOString().slice(0,10),'Reference: '+(fine.payment || 'Library desk')];
  const stream='BT /F1 15 Tf 55 760 Td '+lines.map((line,index)=>(index?'0 -30 Td ':'')+'('+escape(line)+') Tj').join('\n')+' ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf='%PDF-1.4\n';
  const offsets=objects.map((obj,index)=>{const offset=pdf.length;pdf+=(index+1)+' 0 obj\n'+obj+'\nendobj\n';return offset;});
  const start=pdf.length;
  pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
  return Buffer.from(pdf);
}
