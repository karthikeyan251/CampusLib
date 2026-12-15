import { all,one,run,transaction,day } from './db.mjs';
import { fail } from './auth.mjs';
import { stock,advance,audit } from './circulation.mjs';
export function integer(value,min,max,label) {
  const number=Number(value);
  if (value==='' || value==null || !Number.isInteger(number) || number<min || number>max) fail('Enter a valid '+label+'.');
  return number;
}
export function field(value,label,max=150) {
  const result=String(value ?? '').trim();
  if (!result || result.length>max) fail('Enter a valid '+label+'.');
  return result;
}
export const isbnValue=value=>field(value,'ISBN',30).replace(/[ -]/g,'').toUpperCase();
function near(a,b) {
  if (Math.abs(a.length-b.length)>1) return false;
  if (a.length>b.length) [a,b]=[b,a];
  let i=0,j=0,mismatch=0;
  while (i<a.length && j<b.length) {
    if (a[i]===b[j]) {i++;j++;continue;}
    if (++mismatch>1) return false;
    if (a.length===b.length) {
      if (a[i]===b[j+1] && a[i+1]===b[j]) {i+=2;j+=2;continue;}
      i++;
    }
    j++;
  }
  return mismatch+b.length-j<=1;
}
export function catalog(query,user) {
  const categories=all('SELECT DISTINCT category FROM books WHERE archived=0 ORDER BY category').map(row=>row.category);
  const years=all('SELECT DISTINCT year FROM books WHERE archived=0 AND year IS NOT NULL ORDER BY year DESC').map(row=>row.year);
  const order={recent:'b.created DESC,b.id DESC',title:'b.title COLLATE NOCASE,b.id',year:'b.year DESC,b.title',available:'available DESC,b.title'};
  const sort=Object.hasOwn(order,query.get('sort')) ? order[query.get('sort')] : 'b.id';
  const items=all('SELECT b.*, '+stock+' AS available, (SELECT avg(rating) FROM reviews WHERE book=b.id) AS rating FROM books b WHERE b.archived=0 ORDER BY '+sort);
  const keywords=(query.get('q') || '').toLowerCase().trim().slice(0,150).split(/\s+/).filter(Boolean);
  const borrowed=new Set(user ? all('SELECT DISTINCT b.category FROM loans l JOIN books b ON b.id=l.book WHERE l.student=?',user.id).map(row=>row.category) : []);
  const results=items.filter(book=>{
    const hay=[book.title,book.author,book.isbn,book.category].join(' ').toLowerCase();
    return (!query.get('category') || query.get('category')===book.category)
      && (!query.get('year') || Number(query.get('year'))===book.year)
      && (!query.has('available') || (!book.reference && book.available>0))
      && (!query.has('recommended') || borrowed.has(book.category))
      && keywords.every(word=>hay.includes(word) || book.isbn.includes(word.replace(/-/g,'')) || (word.length>=4 && hay.split(/[^\p{L}\p{N}]+/u).some(candidate=>near(word,candidate))));
  });
  const page=Math.max(1,Math.min(Math.ceil(results.length/8)||1,Math.floor(Number(query.get('page')))||1));
  return {books:results.slice((page-1)*8,page*8),total:results.length,page,categories,years,pageSize:8};
}
export function saveBook(user,body,id) {
  const title=field(body.title,'title'),author=field(body.author,'author'),isbn=isbnValue(body.isbn);
  if (!/^(\d{13}|\d{9}[0-9X])$/.test(isbn)) fail('Enter a 10- or 13-digit ISBN.');
  const category=field(body.category,'category',60),shelf=field(body.shelf,'shelf',40);
  const copies=integer(body.copies,0,100000,'copy count');
  const year=body.year ? integer(body.year,1,2100,'publication year') : null;
  const cover=String(body.cover || '').trim();
  if (cover && (!/^https:\/\/\S+$/i.test(cover) || cover.length>1500)) fail('Enter an HTTPS cover image URL.');
  const reference=Number([true,1,'1','true','yes'].includes(body.reference));
  if (one('SELECT id FROM books WHERE isbn=? AND id<>?',isbn,id || 0)) fail('That ISBN is already in the catalog.',409);
  if (id) {
    if (!one('SELECT id FROM books WHERE id=? AND archived=0',id)) fail('Book not found.',404);
    const active=one('SELECT count(*) AS count FROM loans WHERE book=? AND returned IS NULL',id).count;
    const holds=one("SELECT count(*) AS count FROM reservations WHERE book=? AND status IN ('waiting','ready')",id).count;
    if (copies<active || copies<active+one("SELECT count(*) AS count FROM reservations WHERE book=? AND status='ready'",id).count || (reference && (active || holds))) fail('The update conflicts with active loans or reservations.');
    run('UPDATE books SET title=?,author=?,isbn=?,category=?,shelf=?,copies=?,year=?,cover=?,reference=? WHERE id=?',title,author,isbn,category,shelf,copies,year,cover,reference,id);
    advance(id);
  } else id=Number(run('INSERT INTO books(title,author,isbn,category,shelf,copies,year,cover,reference,created) VALUES(?,?,?,?,?,?,?,?,?,?)',title,author,isbn,category,shelf,copies,year,cover,reference,Date.now()).lastInsertRowid);
  audit(user,'book.saved',{id});
  return {id};
}
export function archive(user,id) {
  return transaction(()=>{
    if (one('SELECT id FROM loans WHERE book=? AND returned IS NULL',id) || one("SELECT id FROM reservations WHERE book=? AND status IN ('waiting','ready')",id)) fail('Resolve active loans and reservations before archiving this book.');
    if (!run('UPDATE books SET archived=1 WHERE id=? AND archived=0',id).changes) fail('Book not found.',404);
    audit(user,'book.archived',{id});
    return {};
  });
}
export function importBooks(user,text) {
  const rows=[];
  let row=[],value='',quoted=false;
  for (let i=0;i<text.length;i++) {
    const char=text[i];
    if (quoted && char==='"' && text[i+1]==='"') {value+='"';i++;}
    else if (char==='"') quoted=!quoted;
    else if (!quoted && (char===',' || char==='\n')) {
      row.push(value.replace(/\r$/,''));
      value='';
      if (char==='\n') {rows.push(row);row=[];}
    } else value+=char;
  }
  if (quoted) fail('CSV contains an unclosed quote.');
  if (row.length || value) rows.push([...row,value.replace(/\r$/,'')]);
  const headers=(rows.shift() || []).map(x=>x.trim().toLowerCase());
  if (!['title','author','isbn','category','shelf','copies'].every(key=>headers.includes(key))) fail('CSV needs title, author, isbn, category, shelf, and copies columns.');
  const entries=rows.filter(cells=>cells.some(x=>x.trim()));
  if (!entries.length || entries.length>500) fail('Import between 1 and 500 books at a time.');
  return transaction(()=>{
    entries.forEach((cells,index)=>{
      try { saveBook(user,Object.fromEntries(headers.map((key,i)=>[key,cells[i]]))); }
      catch (error) { fail('CSV record '+(index+2)+': '+error.message); }
    });
    return {count:entries.length};
  });
}
export function dashboard(user) {
  const loansSql='SELECT l.*,b.title,b.isbn,u.name,u.roll FROM loans l JOIN books b ON b.id=l.book JOIN users u ON u.id=l.student';
  const holdsSql="SELECT r.*,b.title,u.name,u.roll,(SELECT count(*) FROM reservations q WHERE q.book=r.book AND q.status IN ('waiting','ready') AND q.id<=r.id) AS position FROM reservations r JOIN books b ON b.id=r.book JOIN users u ON u.id=r.student";
  const fineSql='SELECT f.*,b.title,u.name,u.roll,l.student FROM fines f JOIN loans l ON l.id=f.loan JOIN books b ON b.id=l.book JOIN users u ON u.id=l.student';
  const now=Date.now();
  if (user.role==='student') return {
    loans:all(loansSql+' WHERE l.student=? ORDER BY l.issued DESC',user.id),
    reservations:all(holdsSql+" WHERE r.student=? AND r.status IN ('waiting','ready') ORDER BY r.id",user.id),
    fines:all(fineSql+' WHERE l.student=? ORDER BY f.id DESC',user.id),
    notifications:all('SELECT * FROM notices WHERE student=? ORDER BY id DESC LIMIT 100',user.id),
    wishlist:all('SELECT * FROM wishlist WHERE student=? ORDER BY id DESC',user.id)
  };
  const offset=Number(process.env.LIBRARY_UTC_OFFSET_MINUTES || 330)*60000;
  const today=Math.floor((now+offset)/day)*day-offset;
  return {
    active:all(loansSql+' WHERE l.returned IS NULL ORDER BY l.due'),
    issues:all(loansSql+' WHERE l.issued>=? ORDER BY l.issued DESC',today),
    returns:all(loansSql+' WHERE l.returned>=? ORDER BY l.returned DESC',today),
    reservations:all(holdsSql+" WHERE r.status IN ('waiting','ready') ORDER BY r.id"),
    fines:all(fineSql+' ORDER BY f.id DESC'),
    wishlist:all('SELECT w.*,u.name,u.roll FROM wishlist w JOIN users u ON u.id=w.student ORDER BY w.id DESC'),
    ...(user.role==='admin' && {students:all("SELECT id,name,roll,email,blocked FROM users WHERE role='student' ORDER BY name"),audit:all('SELECT a.*,u.name FROM audit a LEFT JOIN users u ON u.id=a.actor ORDER BY a.id DESC LIMIT 100'),reports:reports()})
  };
}
export function reports() {
  return {
    books:all('SELECT b.title AS label,count(*) AS value FROM loans l JOIN books b ON b.id=l.book GROUP BY b.id ORDER BY value DESC LIMIT 10'),
    months:all("SELECT strftime('%Y-%m',issued/1000,'unixepoch') AS label,count(*) AS value FROM loans GROUP BY label ORDER BY label"),
    categories:all('SELECT b.category AS label,count(*) AS value FROM loans l JOIN books b ON b.id=l.book GROUP BY label ORDER BY value DESC'),
    borrowers:all("SELECT strftime('%Y-%m',l.issued/1000,'unixepoch') AS label,count(DISTINCT l.student) AS value FROM loans l JOIN users u ON u.id=l.student WHERE u.blocked=0 GROUP BY label ORDER BY label"),
    collections:all("SELECT strftime('%Y-%m',resolved/1000,'unixepoch') AS label,sum(amount) AS value FROM fines WHERE status='paid' GROUP BY label ORDER BY label"),
    active:one("SELECT count(*) AS value FROM users WHERE role='student' AND blocked=0").value,
    collected:one("SELECT coalesce(sum(amount),0) AS value FROM fines WHERE status='paid'").value
  };
}


