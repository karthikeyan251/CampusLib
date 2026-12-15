import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import bcrypt from 'bcryptjs';

const file = process.env.DB_PATH || 'data/campuslib.sqlite';
if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
export const db = new DatabaseSync(file);
db.exec(`
  PRAGMA foreign_keys=ON;
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'student', name TEXT NOT NULL, roll TEXT UNIQUE, department TEXT DEFAULT '', year INTEGER, blocked INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS books(id INTEGER PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL, isbn TEXT UNIQUE NOT NULL, category TEXT NOT NULL, shelf TEXT NOT NULL, copies INTEGER NOT NULL CHECK(copies>=0), year INTEGER, cover TEXT DEFAULT '', reference INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS loans(id INTEGER PRIMARY KEY, student INTEGER NOT NULL REFERENCES users, book INTEGER NOT NULL REFERENCES books, issued INTEGER NOT NULL, due INTEGER NOT NULL, returned INTEGER, renewed INTEGER DEFAULT 0, condition TEXT DEFAULT 'good');
  CREATE TABLE IF NOT EXISTS reservations(id INTEGER PRIMARY KEY, student INTEGER NOT NULL REFERENCES users, book INTEGER NOT NULL REFERENCES books, placed INTEGER NOT NULL, expires INTEGER, status TEXT NOT NULL DEFAULT 'waiting');
  CREATE UNIQUE INDEX IF NOT EXISTS open_reservation ON reservations(student,book) WHERE status IN ('waiting','ready');
  CREATE TABLE IF NOT EXISTS fines(id INTEGER PRIMARY KEY, loan INTEGER NOT NULL UNIQUE REFERENCES loans, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', resolved INTEGER, reason TEXT, payment TEXT UNIQUE);
  CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY, student INTEGER NOT NULL REFERENCES users, message TEXT NOT NULL, event TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER DEFAULT 0, UNIQUE(student,event));
  CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users, hash TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS resets(hash TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, actor INTEGER REFERENCES users, action TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS reviews(student INTEGER NOT NULL REFERENCES users, book INTEGER NOT NULL REFERENCES books, rating INTEGER NOT NULL, comment TEXT, PRIMARY KEY(student,book));
  CREATE TABLE IF NOT EXISTS wishlist(id INTEGER PRIMARY KEY, student INTEGER NOT NULL REFERENCES users, title TEXT NOT NULL, author TEXT, created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, fine INTEGER NOT NULL REFERENCES fines, student INTEGER NOT NULL REFERENCES users);
  CREATE TABLE IF NOT EXISTS mail_events(event TEXT PRIMARY KEY, sent INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS open_loans ON loans(book,returned);
  CREATE INDEX IF NOT EXISTS student_loans ON loans(student,returned);
`);
export const one = (sql, ...params) => db.prepare(sql).get(...params);
export const all = (sql, ...params) => db.prepare(sql).all(...params);
export const run = (sql, ...params) => db.prepare(sql).run(...params);
export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export const day = 86_400_000;
export function seed() {
  const fixtures=process.env.CAMPUSLIB_TEST_FIXTURES==='1';
  if ((!fixtures && process.env.SEED_CATALOG!=='1') || one('SELECT id FROM books LIMIT 1')) return;
  transaction(() => {
    const now = Date.now();
    if (fixtures) {
      const hash = bcrypt.hashSync('CampusDemo!26',12);
      for (const [email, role, name, roll, dept, year] of [
        ['student@campus.test','student','Alex Morgan','CL24017','Computer Science',2],
        ['librarian@campus.test','librarian','Jamie Lee',null,'Library Services',null],
        ['admin@campus.test','admin','Sam Rivera',null,'Administration',null]
      ]) run('INSERT INTO users(email,password,role,name,roll,department,year) VALUES(?,?,?,?,?,?,?)',email,hash,role,name,roll,dept,year);
    }
    for (const book of [
      ['The Design of Everyday Things','Don Norman','9780465050659','Design','B-04',3,2013],
      ['Atomic Habits','James Clear','9780735211292','Self Development','C-12',5,2018],
      ['Clean Code','Robert C. Martin','9780132350884','Technology','A-03',2,2008],
      ['The Psychology of Money','Morgan Housel','9780857197689','Finance','D-01',3,2020],
      ['Deep Work','Cal Newport','9781455586691','Productivity','C-07',4,2016],
      ['A Brief History of Time','Stephen Hawking','9780553380163','Science','E-02',2,1998],
      ['The Pragmatic Programmer','David Thomas & Andrew Hunt','9780135957059','Technology','A-05',1,2019],
      ['The Creative Act','Rick Rubin','9780593652886','Design','B-09',2,2023],
      ['Thinking, Fast and Slow','Daniel Kahneman','9780374533557','Psychology','F-04',3,2013],
      ['The Lean Startup','Eric Ries','9780307887894','Business','D-03',2,2011],
      ['Sapiens','Yuval Noah Harari','9780062316097','History','G-02',2,2015],
      ['Algorithms','Robert Sedgewick & Kevin Wayne','9780321573513','Technology','A-08',1,2011]
    ]) run('INSERT INTO books(title,author,isbn,category,shelf,copies,year,created) VALUES(?,?,?,?,?,?,?,?)',...book,now);
    run('UPDATE books SET reference=1 WHERE id=12');
    if (!fixtures) return;
    run('INSERT INTO loans(student,book,issued,due) VALUES(1,7,?,?)',now-12*day,now+2*day-1000);
    run('INSERT INTO loans(student,book,issued,due,returned) VALUES(1,4,?,?,?)',now-22*day,now-8*day,now-5*day);
    run('INSERT INTO fines(loan,amount) VALUES(2,6)');
  });
}
