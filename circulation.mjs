import { all, one, run, transaction, day } from './db.mjs';
import { fail } from './auth.mjs';

export function audit(actor,action,detail) {
  run('INSERT INTO audit(actor,action,detail,created) VALUES(?,?,?,?)',actor?.id ?? null,action,JSON.stringify(detail),Date.now());
}
export function notice(student,message,event) {
  run('INSERT OR IGNORE INTO notices(student,message,event,created) VALUES(?,?,?,?)',student,message,event,Date.now());
}
export const stock = '(b.copies-(SELECT count(*) FROM loans l WHERE l.book=b.id AND l.returned IS NULL)-(SELECT count(*) FROM reservations r WHERE r.book=b.id AND r.status=\'ready\'))';
export function advance(bookId,now=Date.now()) {
  const book = one('SELECT b.*, '+stock+' AS available FROM books b WHERE id=?',bookId);
  if (!book || book.archived || book.reference) return;
  for (const row of all("SELECT id FROM reservations WHERE book=? AND status='ready' AND expires<=?",bookId,now)) {
    run("UPDATE reservations SET status='expired' WHERE id=?",row.id);
    audit(null,'reservation.expired',{id:row.id});
    book.available++;
  }
  const queue = all("SELECT r.* FROM reservations r JOIN users u ON u.id=r.student WHERE r.book=? AND r.status='waiting' AND u.blocked=0 ORDER BY r.id LIMIT ?",bookId,Math.max(0,book.available));
  for (const row of queue) {
    run("UPDATE reservations SET status='ready',expires=? WHERE id=?",now+2*day,row.id);
    notice(row.student,book.title+' is ready for pickup. Collect it within 48 hours.','ready:'+row.id);
    audit(null,'reservation.ready',{id:row.id});
  }
}
export function maintain() {
  transaction(() => {
    const now = Date.now();
    for (const {book} of all("SELECT DISTINCT book FROM reservations WHERE status IN ('ready','waiting')")) advance(book,now);
    for (const loan of all('SELECT l.*,b.title FROM loans l JOIN books b ON b.id=l.book WHERE l.returned IS NULL AND l.due<=?',now+2*day)) {
      const overdue = loan.due<now;
      notice(loan.student,loan.title+(overdue ? ' is overdue.' : ' is due within two days.'),(overdue ? 'overdue:' : 'due:')+loan.id+':'+loan.due);
    }
  });
}
export function issue(user,roll,isbn) {
  return transaction(() => {
    const student = one("SELECT * FROM users WHERE roll=? AND role='student'",roll);
    const book = one('SELECT * FROM books WHERE isbn=? AND archived=0',isbn);
    if (!student || !book) fail('Student roll number or ISBN was not found.',404);
    if (student.blocked || book.reference) fail('The student is blocked or the book is reference only.');
    const now = Date.now();
    const current = all('SELECT * FROM loans WHERE student=? AND returned IS NULL',student.id);
    if (current.length>=3) fail('This student already has three active loans.');
    if (current.some(row => row.due<now)) fail('This student has an overdue book.');
    if (current.some(row => row.book===book.id)) fail('This student already has this book.');
    if (one("SELECT coalesce(sum(f.amount),0) AS amount FROM fines f JOIN loans l ON f.loan=l.id WHERE l.student=? AND f.status='pending'",student.id).amount>50) fail('This student has more than ₹50 in unpaid fines.');
    advance(book.id,now);
    const ready = one("SELECT id FROM reservations WHERE student=? AND book=? AND status='ready'",student.id,book.id);
    if (!ready && one('SELECT '+stock+' AS available FROM books b WHERE id=?',book.id).available<=0) fail('No copy is available to issue.');
    if (ready) run("UPDATE reservations SET status='collected' WHERE id=?",ready.id);
    const id = Number(run('INSERT INTO loans(student,book,issued,due) VALUES(?,?,?,?)',student.id,book.id,now,now+14*day).lastInsertRowid);
    audit(user,'loan.issued',{id,student:student.id,book:book.id});
    return {id,due:now+14*day};
  });
}
export function returnLoan(user,id,condition='good') {
  return transaction(() => {
    const loan = one('SELECT * FROM loans WHERE id=? AND returned IS NULL',id);
    if (!loan) fail('No active loan was found.',404);
    const penalties = {good:0,damaged:100,lost:300};
    if (!Object.hasOwn(penalties,condition)) fail('Choose a valid return condition.');
    const now = Date.now();
    const amount = Math.max(0,Math.ceil((now-loan.due)/day))*2 + penalties[condition];
    run('UPDATE loans SET returned=?,condition=? WHERE id=?',now,condition,id);
    if (condition==='lost') run('UPDATE books SET copies=copies-1 WHERE id=?',loan.book);
    if (amount) run('INSERT INTO fines(loan,amount) VALUES(?,?)',id,amount);
    advance(loan.book,now);
    audit(user,'loan.returned',{id,condition,amount});
    return {amount};
  });
}
export function renew(user,id) {
  return transaction(() => {
    const loan = one('SELECT * FROM loans WHERE id=? AND returned IS NULL',id);
    if (!loan || (user.role==='student' && user.id!==loan.student)) fail('No active loan was found.',404);
    if (loan.renewed || loan.due<Date.now()) fail('This loan is overdue or has already been renewed.');
    advance(loan.book);
    if (one("SELECT id FROM reservations WHERE book=? AND student<>? AND status IN ('waiting','ready')",loan.book,loan.student)) fail('Someone has reserved this book.');
    run('UPDATE loans SET renewed=1,due=due+? WHERE id=?',7*day,id);
    audit(user,'loan.renewed',{id});
    return {due:loan.due+7*day};
  });
}
export function reserve(user,id) {
  return transaction(() => {
    advance(id);
    const book = one('SELECT b.*, '+stock+' AS available FROM books b WHERE id=? AND archived=0',id);
    if (!book || book.reference || book.available>0) fail('This book cannot be reserved.');
    if (one('SELECT id FROM loans WHERE book=? AND student=? AND returned IS NULL',id,user.id)) fail('You already have this book.');
    if (one("SELECT id FROM reservations WHERE student=? AND book=? AND status IN ('waiting','ready')",user.id,id)) fail('You already have a reservation.');
    const reservation = Number(run('INSERT INTO reservations(student,book,placed) VALUES(?,?,?)',user.id,id,Date.now()).lastInsertRowid);
    audit(user,'reservation.placed',{id:reservation,book:id});
    return {id:reservation};
  });
}
export function cancel(user,id) {
  return transaction(() => {
    const row = one("SELECT * FROM reservations WHERE id=? AND student=? AND status IN ('ready','waiting')",id,user.id);
    if (!row) fail('No open reservation was found.',404);
    run("UPDATE reservations SET status='cancelled' WHERE id=?",id);
    advance(row.book);
    audit(user,'reservation.cancelled',{id});
    return {};
  });
}

