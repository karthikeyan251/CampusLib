import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { one, run, transaction, day } from './db.mjs';

const secret = process.env.JWT_SECRET || randomBytes(48).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');
const signature = value => createHmac('sha256',secret).update(value).digest('base64url');
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
export const opaque = () => randomBytes(32).toString('base64url');
export const fail = (message, status=400) => { throw Object.assign(new Error(message),{ status }); };
export const profile = id => one('SELECT id,email,role,name,roll,department,year,blocked FROM users WHERE id=?',id);
const dummy = bcrypt.hashSync(opaque(),12);
const cookie = (name,value,age) => name + '=' + value + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + age + (process.env.SECURE_COOKIES==='1' ? '; Secure' : '');
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(part => part.trim().split('=')));
export function session(res,user,id=opaque()) {
  const refresh = opaque();
  const expires = Date.now()+30*day;
  run('INSERT INTO sessions VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET hash=excluded.hash,expires=excluded.expires',id,user.id,digest(refresh),expires);
  const payload = encode({sub:user.id,sid:id,exp:Math.floor(Date.now()/1000)+900});
  const unsigned = encode({alg:'HS256',typ:'JWT'}) + '.' + payload;
  res.setHeader('Set-Cookie',[cookie('campus_access',unsigned+'.'+signature(unsigned),900),cookie('campus_refresh',id+'.'+refresh,2592000)]);
  return {user};
}
export function identity(req) {
  try {
    const [header,body,sig] = cookies(req).campus_access.split('.');
    const expected = signature(header+'.'+body);
    if (!timingSafeEqual(Buffer.from(sig),Buffer.from(expected))) return;
    const claims = JSON.parse(Buffer.from(body,'base64url'));
    if (claims.exp <= Date.now()/1000 || !one('SELECT id FROM sessions WHERE id=? AND user=? AND expires>?',claims.sid,claims.sub,Date.now())) return;
    const user = profile(claims.sub);
    if (user && !user.blocked) return user;
  } catch { return undefined; }
}
export function refresh(req,res) {
  return transaction(() => {
    const [id,token] = (cookies(req).campus_refresh || '').split('.');
    const row = id && token && one('SELECT * FROM sessions WHERE id=? AND hash=? AND expires>?',id,digest(token),Date.now());
    const user = row && profile(row.user);
    if (!user || user.blocked) fail('Please sign in.',401);
    return session(res,user,id);
  });
}
export function logout(req,res,user,everywhere=false) {
  if (everywhere) run('DELETE FROM sessions WHERE user=?',user.id);
  else {
    const [id,token] = (cookies(req).campus_refresh || '').split('.');
    if (id && token) run('DELETE FROM sessions WHERE id=? AND hash=?',id,digest(token));
  }
  res.setHeader('Set-Cookie',[cookie('campus_access','',0),cookie('campus_refresh','',0)]);
}
export const emailAddress = email => String(email || '').trim().toLowerCase();
export async function login(email,password,role) {
  const user = one('SELECT * FROM users WHERE email=?',emailAddress(email));
  const valid = await bcrypt.compare(String(password || ''),user?.password || dummy);
  if (!valid || !user || user.blocked || user.role!==role) fail('Email or password is incorrect, or the account is blocked.',401);
  return profile(user.id);
}
export function passwordHash(password) {
  if (typeof password !== 'string' || password.length<8 || Buffer.byteLength(password)>72) fail('Password must contain at least 8 characters and at most 72 bytes.');
  return bcrypt.hash(password,12);
}
export function createReset(email) {
  const user = one('SELECT id,email FROM users WHERE email=? AND blocked=0',emailAddress(email));
  if (!user) return;
  const token = opaque();
  transaction(() => {
    run('DELETE FROM resets WHERE user=? OR expires<=?',user.id,Date.now());
    run('INSERT INTO resets VALUES(?,?,?)',digest(token),user.id,Date.now()+1800000);
  });
  return {token,email:user.email};
}
export async function resetPassword(token,password) {
  const hash = await passwordHash(password);
  transaction(() => {
    const row = one('SELECT user FROM resets WHERE hash=? AND expires>?',digest(String(token)),Date.now());
    if (!row) fail('This reset link has expired or was already used.');
    run('UPDATE users SET password=? WHERE id=?',hash,row.user);
    run('DELETE FROM resets WHERE user=?',row.user);
    run('DELETE FROM sessions WHERE user=?',row.user);
  });
}
