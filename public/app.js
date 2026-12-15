const app=document.querySelector('#app'), modal=document.querySelector('#modal'), toast=document.querySelector('#toast');
const state={user:null,config:{},view:'catalog',query:new URLSearchParams(),mode:'role',role:'',tab:'all',theme:localStorage.getItem('campus-theme') || 'light'};
document.documentElement.dataset.theme=state.theme;
const resetToken=new URLSearchParams(location.search).get('reset');
if(resetToken)state.mode='reset';
const icons={
  catalog:'<path d="M4 4h5v16H4zm6 0h5v16h-5zm6 1 4-1 3 15-4 1z"/>',
  overview:'<path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z"/>',
  loan:'<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  heart:'<path d="M12 21 3 12a5 5 0 0 1 9-4 5 5 0 0 1 9 4z"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
  moon:'<path d="M20.9 13.4A9 9 0 0 1 10.6 3.1 9 9 0 1 0 20.9 13.4z"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  chevron:'<path d="m9 6 6 6-6 6"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>',plus:'<path d="M12 5v14M5 12h14"/>',
  grid:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16"/>',list:'<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  chart:'<path d="M3 3v18h18M8 17v-4m5 4V8m5 9V5"/>',coins:'<circle cx="12" cy="12" r="9"/><path d="M9 8h6m-6 3h6m-6-3c5 0 5 6 0 6l5 4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',exit:'<path d="M10 3H5v18h5m2-9h9m-4-4 4 4-4 4"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>'
};
const icon=(name,size=19)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[name] || '')+'</svg>';
const e=value=>String(value ?? '').replace(/[&<>"']/g,key=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[key]));
const admin=()=>state.user?.role==='admin';
const staff=()=>['librarian','admin'].includes(state.user?.role);
const date=value=>value ? new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric'}).format(value) : '—';
const money=value=>'₹'+Number(value || 0).toLocaleString('en-IN');
const button=(action,label,id='',kind='secondary',extra='')=>'<button type="button" class="btn '+kind+'" data-action="'+action+'" data-id="'+e(id)+'" '+extra+'>'+label+'</button>';
const submit=label=>'<button class="btn primary" type="submit">'+label+'</button>';
const field=(label,name,value='',type='text',extra='required')=>'<label class="field"><span>'+label+'</span><input name="'+name+'" type="'+type+'" value="'+e(value)+'" '+extra+'></label>';
const select=(label,name,choices,value='')=>'<label class="field"><span>'+label+'</span><select name="'+name+'">'+choices.map(([key,text])=>'<option value="'+e(key)+'" '+(String(key)===String(value)?'selected':'')+'>'+e(text)+'</option>').join('')+'</select></label>';
const form=(key,html,label,id='')=>'<form class="stack" data-form="'+key+'" data-id="'+e(id)+'">'+html+(label?'<div class="form-actions">'+submit(label)+'</div>':'')+'</form>';
const brand=()=>'<div class="brand"><img width="38" height="38" src="/logo.svg" alt=""><div><strong>CampusLib</strong><small>Campus Library</small></div></div>';
const empty=text=>'<div class="empty">'+e(text)+'</div>';
const badge=(value,color='neutral')=>'<span class="pill '+color+'"><i></i>'+e(value)+'</span>';
const initials=name=>name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
let refreshing,toastTimer;
async function api(path,method='GET',body,retry=true){
  const response=await fetch('/api'+path,{method,...(body && {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  if(response.status===401 && retry && !['/login','/register','/refresh'].includes(path)){
    try{
      refreshing ||= api('/refresh','POST',null,false).finally(()=>{refreshing=null;});
      await refreshing;
      return api(path,method,body,false);
    }catch(error){
      if(error.status===401 && state.user){state.user=null;modal.close();auth();}
      throw error;
    }
  }
  const result=await response.json();
  if(!response.ok)throw Object.assign(new Error(result.error || 'Request failed.'),{status:response.status});
  return result;
}
function notice(text,error=false){
  toast.textContent=text;toast.className=error?'visible error':'visible';
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.className='',4400);
}
function auth(){
  const mode=state.mode;
  const labelForRole={student:'Student',librarian:'Librarian',admin:'Admin'};
  if(mode==='role'){
    renderAuthCard('Choose your role','Select how you use CampusLib.',
      '<div class="stack">'+Object.entries(labelForRole).map(([role,label])=>button('auth-role',label,role)).join('')+'</div>');
    return;
  }
  const [title,summary,label]={login:['Welcome back','Sign in to access your campus library.','Sign in'],register:['Create an account','Register with your student details.','Create account'],forgot:['Reset your password','Enter the email address on your account.','Send reset link'],reset:['Choose a new password','Enter a new password for your account.','Save password']}[mode];
  const fields=(mode==='register'?field('Full name','name')+field('Roll number','roll')+field('Department','department')+field('Year of study','year','','number','required min="1" max="10"'):'')+(mode!=='reset'?field('Email address','email','','email','required autocomplete="email"'):'')+(mode!=='forgot'?field('Password','password','','password','required autocomplete="'+(mode==='login'?'current-password':'new-password')+'"'):'');
  const links='<div class="auth-links">'+button('auth-back','← Back','','plain')+
    (mode==='login' && state.role==='student' ? button('auth-mode','Create student account','register','plain') : '')+
    (mode==='login' && state.role==='student' && state.config.email ? button('auth-mode','Forgot password?','forgot','plain') : '')+'</div>';
  renderAuthCard(mode==='login'?labelForRole[state.role]+' sign in':title,summary,form('auth',fields,label)+links);
}
function renderAuthCard(title,summary,content){
  app.innerHTML='<main class="auth"><section class="auth-art">'+brand()+'<div><span class="auth-kicker">CAMPUS LIBRARY</span><h1>A little curiosity goes a long way.</h1><p>Discover your next read and keep track of everything you borrow.</p></div><div class="hero-shelves" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div></section><section class="auth-main"><div class="auth-card"><h2>'+title+'</h2><p>'+summary+'</p>'+content+'</div></section></main>';
}
const studentNav=[['catalog','Book Catalog','catalog'],['overview','Overview','overview'],['loans','My Loans','loan'],['reservations','Reservations','calendar'],['fines','Fines','coins'],['wishlist','Wishlist','heart']];
const staffNav=[['overview','Overview','overview'],['catalog','Book Catalog','catalog'],['circulation','Circulation','loan'],['fines','Fines','coins'],['wishlist','Book Requests','heart']];
const adminNav=[['reports','Reports','chart'],['accounts','Students','user'],['audit','Activity Log','list']];
function shell(content){
  const items=staff()?[...staffNav,...(admin()?adminNav:[])]:studentNav;
  const nav=([view,label,key])=>'<button class="nav-item '+(state.view===view?'active':'')+'" data-nav="'+view+'" '+(state.view===view?'aria-current="page"':'')+'>'+icon(key)+'<span>'+label+'</span></button>';
  const iconButton=(key,label,attr)=>'<button class="icon-btn" aria-label="'+label+'" title="'+label+'" '+attr+'>'+icon(key)+'</button>';
  const avatar=initials(state.user.name), title=items.find(row=>row[0]===state.view)?.[1] || (state.view==='notifications'?'Notifications':'Profile');
  app.innerHTML='<div class="layout"><aside class="sidebar" id="sidebar">'+brand()+'<div class="side-label">LIBRARY</div><nav>'+items.map(nav).join('')+'</nav><div class="side-label account-label">ACCOUNT</div><nav>'+nav(['profile','Profile','user'])+nav(['logout','Sign out','exit'])+'</nav><div class="sidebar-bottom"><div class="avatar">'+e(avatar)+'</div><div><strong>'+e(state.user.name)+'</strong><small>'+e(state.user.role)+'</small></div></div></aside><div class="workspace"><header class="topbar"><div class="breadcrumb"><button class="icon-btn menu" data-action="menu" aria-label="Toggle menu">'+icon('menu')+'</button><span>Library</span>'+icon('chevron',14)+'<strong>'+title+'</strong></div><div class="tools">'+iconButton(state.theme==='dark'?'sun':'moon','Toggle dark mode','data-action="theme"')+(staff()?'':'<button class="icon-btn has-notice" aria-label="Notifications" title="Notifications" data-nav="notifications">'+icon('bell')+(state.data?.notifications?.some(n=>!n.seen)?'<i></i>':'')+'</button>')+'<button class="avatar" data-nav="profile" aria-label="Profile">'+e(avatar)+'</button></div></header><main id="content">'+content+'</main></div></div>';
}
const head=(title,subtitle,actions='')=>'<div class="page-head"><div><h1>'+title+'</h1><p>'+subtitle+'</p></div><div class="head-actions">'+actions+'</div></div>';
const palettes=[['#dcc4ea','#694489','#f2e8f5'],['#edd8ad','#3a2921','#f7ecd9'],['#afd4ce','#185d59','#e4f2ed'],['#efc5be','#823f46','#fae9e6'],['#b0c5dd','#26446d','#e5ebf5'],['#bfc6e2','#39367e','#ecebfa'],['#d3bfb2','#633d32','#f3e9e1'],['#d2c3e3','#534574','#efe9f5']];
function cover(book){
  const i=(book.id-1)%palettes.length,[paper,ink,back]=palettes[i];
  return '<div class="cover-stage" style="--paper:'+paper+';--ink:'+ink+';--cover-bg:'+back+'"><div class="cover cover-'+i+'">'+(book.cover?'<img src="'+e(book.cover)+'" alt="Cover of '+e(book.title)+'" loading="lazy">':'<div class="cover-print" aria-hidden="true"><span>'+e(book.author)+'</span><strong>'+e(book.title)+'</strong><i></i></div>')+'</div></div>';
}
function card(book){
  return '<article class="book-card"><button class="cover-button" data-action="book" data-id="'+book.id+'" aria-label="View '+e(book.title)+'">'+cover(book)+'</button><div class="book-info"><div class="book-meta"><span>'+e(book.category)+'</span><span>'+e(book.year)+'</span></div><button class="book-title" data-action="book" data-id="'+book.id+'">'+e(book.title)+'</button><p>'+e(book.author)+'</p><div class="book-bottom">'+(book.reference?badge('Reference only'):book.available?badge('Available','green'):badge(book.copies?'On loan':'Out of stock','amber'))+(book.available && !book.reference?'<small>'+book.available+' '+(book.available===1?'copy':'copies')+'</small>':'')+'</div></div></article>';
}
function catalog(result){
  const q=state.query,pages=Math.ceil(result.total/result.pageSize);
  const hero='<section class="hero"><div class="hero-content"><div class="hero-label">'+icon('catalog',16)+' THE CAMPUS COLLECTION</div><h1>Find your next<br>great read<span>.</span></h1><p>Explore the campus collection across subjects and genres.</p><form class="search" data-form="search">'+icon('search')+'<input aria-label="Search books" type="search" name="q" placeholder="Search by title, author, ISBN, or category…" value="'+e(q.get('q'))+'">'+submit('Search')+'</form></div><div class="hero-art" aria-hidden="true"><div class="orbit one"></div><div class="orbit two"></div><div class="orbit three"></div><span class="spark s1">✦</span><span class="spark s2">✧</span><span class="spark s3">✦</span><div class="stack-books"><div class="hero-book upright"><b></b></div><div class="hero-book top"><b></b></div><div class="hero-book middle"><b></b></div><div class="hero-book bottom"><b></b></div></div></div></section>';
  const tabs=[['all','All books'],['recent','New arrivals'],...(staff()?[]:[['recommended','Recommended']])];
  const filters='<form class="filters" data-form="filters">'+select('Category','category',[['','All categories'],...result.categories.map(item=>[item,item])],q.get('category') || '')+select('Publication year','year',[['','Any year'],...result.years.map(item=>[item,item])],q.get('year') || '')+'<label class="check"><input type="checkbox" name="available" '+(q.has('available')?'checked':'')+'> Available only</label>'+select('Sort by','sort',[['','Default order'],['recent','Newest added'],['title','Title A–Z'],['year','Publication year'],['available','Most copies available']],q.get('sort') || '')+([...q.keys()].some(key=>['q','category','year','available'].includes(key))?button('clear','Clear filters','','plain'):'')+'</form>';
  return hero+'<div class="collection-head"><div><h2>Browse the catalog</h2><p>'+result.total+' '+(result.total===1?'book':'books')+' found</p></div><div class="head-actions">'+(staff()?button('import','Import CSV')+button('edit-book',icon('plus',17)+' Add book','','primary'):'')+'<div class="display-toggle">'+button('display',icon('grid',17),'grid','plain','aria-label="Grid view" aria-pressed="'+(state.display!=='list')+'"')+button('display',icon('list',17),'list','plain','aria-label="List view" aria-pressed="'+(state.display==='list')+'"')+'</div></div></div><div class="tabs">'+tabs.map(([key,label])=>'<button data-action="tab" data-id="'+key+'" class="'+(state.tab===key?'selected':'')+'">'+label+'</button>').join('')+'</div>'+filters+(result.books.length?'<div class="books '+(state.display==='list'?'as-list':'')+'">'+result.books.map(card).join('')+'</div>':empty(state.tab==='recommended'?'Borrow a book to get recommendations based on its category.':'No books match your search.'))+(pages>1?'<div class="pagination">'+button('page','‹ Previous',result.page-1,'secondary',result.page===1?'disabled':'')+'<span>Page '+result.page+' of '+pages+'</span>'+button('page','Next ›',result.page+1,'secondary',result.page===pages?'disabled':'')+'</div>':'');
}
function table(headers,rows,fallback='Nothing to show yet.'){
  return rows.length?'<div class="table-wrap"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':empty(fallback);
}
const panel=(name,html)=>'<section class="panel"><h2>'+name+'</h2>'+html+'</section>';
const stats=rows=>'<div class="stats">'+rows.map(([title,value,key])=>'<div class="stat"><span>'+icon(key)+'</span><div><strong>'+value+'</strong><p>'+title+'</p></div></div>').join('')+'</div>';
function loans(rows,history=false){
  return table(['Book',...(staff()?['Student']:[]),history?'Returned':'Due date','Status','Actions'],rows.map(l=>[
    '<strong>'+e(l.title)+'</strong><small>'+e(l.isbn)+'</small>',...(staff()?[e(l.name)+'<small>'+e(l.roll)+'</small>']:[]),date(history?l.returned:l.due),
    l.returned?badge(l.condition==='good'?'Returned':l.condition):l.due<Date.now()?badge('Overdue','red'):badge('On loan','green'),
    l.returned?'':(!l.renewed && l.due>Date.now()?button('renew','Renew',l.id):'')+(staff()?button('return','Return',l.id,'primary'):'')
  ]),'No loans to show.');
}
function reservations(rows){
  return table(['Book',...(staff()?['Student']:[]),'Status','Queue or pickup','Actions'],rows.map(r=>[e(r.title),...(staff()?[e(r.name)+'<small>'+e(r.roll)+'</small>']:[]),badge(r.status,r.status==='ready'?'green':'amber'),r.status==='ready'?'Collect by '+date(r.expires):'#'+r.position,staff()?'':button('cancel','Cancel',r.id)]),'No open reservations.');
}
function fines(rows){
  return table(['Book',...(staff()?['Student']:[]),'Amount','Status','Actions'],rows.map(f=>[
    e(f.title),...(staff()?[e(f.name)+'<small>'+e(f.roll)+'</small>']:[]),money(f.amount),badge(f.status,f.status==='pending'?'amber':f.status==='paid'?'green':'neutral')+(f.reason?'<small>'+e(f.reason)+'</small>':''),
    f.status==='paid'?'<a class="btn secondary" href="/api/fines/'+f.id+'/receipt">Receipt PDF</a>':f.status==='pending'?(staff()?button('paid','Mark paid',f.id)+(admin()?button('waive','Waive',f.id):''):state.config.payments?button('pay','Pay online',f.id,'primary'):''):''
  ]),'No fines to show.');
}
function chart(title,rows){
  const max=Math.max(1,...rows.map(row=>row.value));
  return panel(title,rows.length?'<div class="bars">'+rows.map(row=>'<div><div><strong>'+e(row.label)+'</strong><span>'+row.value+'</span></div><div class="bar-track"><i style="width:'+(100*row.value/max)+'%"></i></div></div>').join('')+'</div>':empty('No borrowing data yet.'));
}
function dashboard(data){
  const pending=data.fines.filter(fine=>fine.status==='pending');
  const issueButton=button('issue',icon('plus',17)+' Issue book','','primary');
  switch(state.view){
    case 'overview': {
      if(staff()){
        const overdue=data.active.filter(l=>l.due<Date.now());
        return head('Library overview','Track circulation and pickups.',issueButton)+stats([['Issues today',data.issues.length,'loan'],['Returns today',data.returns.length,'catalog'],['Overdue loans',overdue.length,'clock'],['Open reservations',data.reservations.length,'calendar']])+panel('Overdue loans',loans(overdue))+panel('Issues today',loans(data.issues))+panel('Returns today',loans(data.returns,true))+panel('Open reservations',reservations(data.reservations));
      }
      const current=data.loans.filter(l=>!l.returned);
      return head('Welcome, '+e(state.user.name.split(' ')[0]),'Manage your loans, reservations, and fines.')+stats([['Current loans',current.length,'loan'],['Reservations',data.reservations.length,'calendar'],['Pending fines',money(pending.reduce((sum,f)=>sum+f.amount,0)),'coins']])+panel('Current loans',loans(current))+panel('Borrowing history',loans(data.loans.filter(l=>l.returned),true))+panel('Pending fines',fines(pending))+panel('Reservations',reservations(data.reservations));
    }
    case 'loans':return head('My loans','See due dates, renew eligible books, and browse your history.')+panel('Current loans',loans(data.loans.filter(l=>!l.returned)))+panel('Borrowing history',loans(data.loans.filter(l=>l.returned),true));
    case 'reservations':return head('Reservations','See your queue position and pickup deadlines.')+panel('Open reservations',reservations(data.reservations));
    case 'fines':return head('Fines',staff()?'View and resolve library fines.':'View your pending fines and download paid receipts.')+panel('Pending fines',fines(pending))+panel('Payment history',fines(data.fines.filter(f=>f.status!=='pending')));
    case 'circulation':{
      const query=(state.loanSearch || '').toLowerCase();
      const rows=data.active.filter(l=>[l.title,l.isbn,l.roll,l.name].some(value=>String(value).toLowerCase().includes(query)));
      return head('Circulation','Issue, return, and renew library books.',issueButton)+panel('Active loans','<form class="inline-form" data-form="loan-search">'+field('Find an active loan','search',state.loanSearch,'search','placeholder="Scan ISBN or search by student"')+submit('Find loan')+button('scan-return','Scan barcode')+'</form>'+loans(rows))+panel('Open reservations',reservations(data.reservations));
    }
    case 'wishlist':return head(staff()?'Book requests':'Wishlist',staff()?'See the books students have requested.':'Request a book you would like the library to add.',staff()?'':button('wishlist',icon('plus',17)+' Request a book','','primary'))+panel('Requested books',table(['Title','Author',...(staff()?['Requested by']:[]),'Requested'],data.wishlist.map(w=>[e(w.title),e(w.author || '—'),...(staff()?[e(w.name)+'<small>'+e(w.roll)+'</small>']:[]),date(w.created)]),'No book requests yet.'));
    case 'notifications':return head('Notifications','Check reminders for due dates, overdue loans, and pickups.',button('read','Mark all as read'))+panel('Recent notifications',data.notifications.length?'<div class="notices">'+data.notifications.map(n=>'<article class="'+(n.seen?'':'unread')+'">'+icon('bell')+'<div><strong>'+e(n.message)+'</strong><small>'+date(n.created)+'</small></div></article>').join('')+'</div>':empty('No notifications yet.'));
    case 'profile':return head('Profile','Manage your account details and sessions.')+panel('Account details','<div class="profile-form">'+form('profile',field('Full name','name',state.user.name)+field('Email address','email',state.user.email,'email','readonly')+(!staff()?field('Roll number','roll',state.user.roll,'text','readonly')+field('Department','department',state.user.department)+field('Year of study','year',state.user.year,'number','required min="1" max="10"'):''),'Save profile')+'</div>')+panel('Sessions',button('logout-all','Sign out of all devices'));
    case 'accounts':return head('Student accounts','Block or reactivate student access.')+panel('Students',table(['Name','Roll number','Email','Status','Actions'],data.students.map(s=>[e(s.name),e(s.roll),e(s.email),badge(s.blocked?'Blocked':'Active',s.blocked?'red':'green'),button('block',s.blocked?'Reactivate':'Block',s.id,'secondary','data-blocked="'+s.blocked+'"')])));
    case 'audit':return head('Activity log','See the latest 100 recorded actions.')+panel('Recent activity',table(['Time','Actor','Action','Details'],data.audit.map(a=>[e(new Date(a.created).toLocaleString('en-IN')),e(a.name || 'System'),e(a.action),'<code>'+e(a.detail)+'</code>'])));
    case 'reports':return head('Library reports','Track circulation, active accounts, and collections.','<a class="btn primary" href="/api/reports.csv">Export CSV</a>')+stats([['Active students',data.reports.active,'user'],['Fines collected',money(data.reports.collected),'coins']])+'<div class="charts">'+chart('Most borrowed books',data.reports.books)+chart('Books issued by month',data.reports.months)+chart('Category usage',data.reports.categories)+chart('Active borrowers by month',data.reports.borrowers)+chart('Fines collected by month (₹)',data.reports.collections)+'</div>';
    default:return '';
  }
}
let version=0;
async function load(){
  const current=++version,view=state.view;
  if(!state.user)return auth();
  const [books,data]=await Promise.all([view==='catalog'?api('/catalog?'+state.query):null,view!=='catalog' || !staff()?api('/dashboard'):null]);
  if(current!==version || !state.user)return;
  state.data=data;
  shell(books?catalog(books):dashboard(data));
}
function dialog(title,html){
  modal.innerHTML='<div class="modal-head"><h2 id="modal-title">'+title+'</h2><button class="icon-btn" data-action="close" aria-label="Close">'+icon('close')+'</button></div><div class="modal-body">'+html+'</div>';
  if(!modal.open)modal.showModal();
}
function editBook(book={}){
  dialog(book.id?'Edit book':'Add book',form('edit-book','<div class="inline-form isbn-line">'+field('ISBN','isbn',book.isbn)+button('isbn','Look up ISBN')+'</div>'+field('Title','title',book.title)+field('Author','author',book.author)+'<div class="form-grid">'+field('Category','category',book.category)+field('Shelf location','shelf',book.shelf)+field('Copies','copies',book.copies ?? 1,'number','required min="0"')+field('Publication year','year',book.year,'number','min="1" max="2100"')+'</div>'+field('Cover image URL','cover',book.cover,'url','placeholder="https://"')+'<label class="check"><input name="reference" type="checkbox" '+(book.reference?'checked':'')+'> Reference only</label>','Save book',book.id));
}
async function bookDetails(id){
  const {book,reviews}=await api('/books/'+id);
  const mine=reviews.find(r=>r.student===state.user.id);
  const rating=reviews.length?(reviews.reduce((sum,r)=>sum+r.rating,0)/reviews.length).toFixed(1):'';
  dialog(e(book.title),'<div class="book-details">'+cover(book)+'<div><p>'+e(book.author)+'</p><dl><dt>ISBN</dt><dd>'+e(book.isbn)+'</dd><dt>Category</dt><dd>'+e(book.category)+'</dd><dt>Shelf</dt><dd>'+e(book.shelf)+'</dd><dt>Availability</dt><dd>'+e(book.reference?'Reference only':book.available+' of '+book.copies+' copies available')+'</dd></dl></div></div><div class="detail-actions">'+(staff()?button('edit-book','Edit',id)+button('archive','Archive',id,'danger'):!book.reference && book.available===0?button('reserve','Reserve copy',id,'primary'):'')+'</div><h3>Reviews'+(rating?' · '+rating+'/5':'')+'</h3>'+
  (reviews.length?'<div class="reviews">'+reviews.map(r=>'<article><strong>'+e(r.name)+' · '+r.rating+'/5</strong><p>'+e(r.comment)+'</p></article>').join('')+'</div>':empty('No reviews yet.'))+
  (!staff()?form('review',select('Rating','rating',[[5,'5 stars'],[4,'4 stars'],[3,'3 stars'],[2,'2 stars'],[1,'1 star']],mine?.rating || 5)+'<label class="field"><span>Your review</span><textarea name="comment" required maxlength="1000">'+e(mine?.comment)+'</textarea></label>','Save review',id):''));
}
async function update(path,method,body,text){
  const result=await api(path,method,body);
  if(modal.open)modal.close();
  notice(typeof text==='function'?text(result):text);
  await load();
}
async function signIn(path,body){
  state.user=(await api(path,'POST',body)).user;
  state.view=staff()?'overview':'catalog';state.query=new URLSearchParams();state.tab='all';state.loanSearch='';
  await load();
}
async function signOut(everywhere=false){
  await api(everywhere?'/logout-all':'/logout','POST');
  if(modal.open)modal.close();
  state.user=null;state.mode='role';state.role='';auth();
}
let scanning;
function stopScan(){
  scanning?.getTracks().forEach(track=>track.stop());
  scanning=null;
}
modal.addEventListener('close',stopScan);
async function scan(target,returning){
  if(!window.BarcodeDetector || !navigator.mediaDevices)throw new Error('Camera scanning is unavailable here. Use a USB scanner or type the ISBN.');
  stopScan();
  const input=target.closest('form')?.elements.isbn;
  if(returning)dialog('Scan return barcode','<p>Point the camera at the ISBN barcode or QR code.</p>');
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});
  if(!modal.open){stream.getTracks().forEach(track=>track.stop());return;}
  scanning=stream;
  const video=document.createElement('video');
  video.autoplay=true;video.playsInline=true;video.srcObject=stream;
  modal.querySelector('video')?.remove();modal.querySelector('.modal-body').prepend(video);
  const detector=new BarcodeDetector();
  const poll=async()=>{
    if(scanning!==stream)return;
    const [result]=video.readyState>=2?await detector.detect(video).catch(()=>[]):[];
    if(scanning!==stream)return;
    if(!result){setTimeout(()=>poll().catch(error=>notice(error.message,true)),250);return;}
    stopScan();video.remove();
    if(input){input.value=result.rawValue;input.focus();}
    else {modal.close();state.loanSearch=result.rawValue;await load();}
  };
  await poll();
}
async function pay(id){
  const order=await api('/fines/'+id+'/order','POST');
  if(!window.Razorpay)await new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://checkout.razorpay.com/v1/checkout.js';
    script.onload=resolve;script.onerror=()=>reject(new Error('Could not load Razorpay Checkout.'));document.head.append(script);
  });
  const checkout=new window.Razorpay({key:order.key,amount:order.amount,currency:order.currency,order_id:order.id,name:'CampusLib',description:'Library fine',prefill:{name:state.user.name,email:state.user.email},handler:result=>update('/payments/confirm','POST',result,'Payment recorded.').catch(error=>notice(error.message,true))});
  checkout.on('payment.failed',()=>notice('The payment failed.',true));
  checkout.open();
}
const actions={
  menu:()=>document.querySelector('#sidebar')?.classList.toggle('opened'),
  close:()=>modal.close(),
  theme:()=>{state.theme=state.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=state.theme;localStorage.setItem('campus-theme',state.theme);return load();},
  'auth-mode':id=>{state.mode=id;auth();},
  'auth-role':id=>{state.role=id;state.mode='login';auth();},
  'auth-back':()=>{if(state.mode==='reset') history.replaceState({},'','/');state.mode=['register','forgot'].includes(state.mode)?'login':'role';auth();},
  display:id=>{state.display=id;return load();},
  tab:id=>{state.tab=id;state.query=new URLSearchParams();if(id==='recent')state.query.set('sort','recent');if(id==='recommended')state.query.set('recommended','1');return load();},
  clear:()=>{for(const key of ['q','category','year','available','page'])state.query.delete(key);return load();},
  page:async id=>{state.query.set('page',id);await load();document.querySelector('.collection-head')?.scrollIntoView({block:'start'});},
  book:bookDetails,
  'edit-book':async id=>editBook(id?(await api('/books/'+id)).book:{}),
  archive:id=>dialog('Archive book?',form('archive','<p>The book will disappear from the catalog. Borrowing history stays available.</p>','Archive book',id)),
  import:()=>dialog('Import books',form('import','<p>Upload a UTF-8 CSV with the columns <code>title,author,isbn,category,shelf,copies,year,cover,reference</code>. The last three are optional.</p><label class="field"><span>CSV file</span><input name="file" type="file" accept=".csv,text/csv" required></label>','Import books')),
  isbn:async (id,target)=>{
    const values=await api('/isbn?isbn='+encodeURIComponent(target.form.elements.isbn.value));
    for(const [key,value] of Object.entries(values))if(value && target.form.elements[key])target.form.elements[key].value=value;
    notice('Book details loaded.');
  },
  issue:()=>dialog('Issue a book',form('issue',field('Student roll number','roll','')+'<div class="inline-form isbn-line">'+field('Book ISBN','isbn')+button('scan','Scan barcode')+'</div>','Issue book')),
  scan:(id,target)=>scan(target,false),
  'scan-return':(id,target)=>scan(target,true),
  return:id=>dialog('Return a book',form('return',select('Book condition','condition',[['good','Good condition'],['damaged','Damaged (+₹100)'],['lost','Lost (+₹300)']]),'Confirm return',id)),
  renew:id=>update('/loans/'+id+'/renew','POST',{},r=>'Renewed through '+date(r.due)+'.'),
  reserve:id=>update('/books/'+id+'/reserve','POST',{},'Reservation added.'),
  cancel:id=>update('/reservations/'+id,'DELETE',null,'Reservation cancelled.'),
  paid:id=>dialog('Mark fine as paid',form('paid','<p>Confirm the library has received payment.</p>','Mark paid',id)),
  waive:id=>dialog('Waive fine',form('waive',field('Reason','reason'),'Waive fine',id)),
  pay,
  wishlist:()=>dialog('Request a book',form('wishlist',field('Book title','title')+field('Author','author','','text',''),'Send request')),
  read:()=>update('/notifications','PATCH',{},'Notifications marked as read.'),
  block:(id,target)=>{
    const blocked=target.dataset.blocked==='1';
    dialog(blocked?'Reactivate student?':'Block student?',form('block','<input type="hidden" name="blocked" value="'+(blocked?'0':'1')+'"><p>'+(blocked?'The student can sign in and borrow again, subject to lending rules.':'Blocking ends active sessions and cancels open reservations.')+'</p>',blocked?'Reactivate':'Block',id));
  },
  'logout-all':()=>dialog('Sign out of all devices?',form('logout-all','<p>CampusLib will end all sessions for this account.</p>','Sign out everywhere'))
};
const forms={
  auth:async body=>{
    if(['login','register'].includes(state.mode))return signIn('/'+state.mode,{...body,role:state.role});
    if(state.mode==='forgot')return notice((await api('/forgot','POST',body)).message);
    await api('/reset','POST',{...body,token:resetToken});
    history.replaceState({},'','/');state.mode='login';state.role='student';auth();notice('Password updated.');
  },
  search:body=>{if(body.q.trim())state.query.set('q',body.q.trim());else state.query.delete('q');state.query.delete('page');return load();},
  filters:body=>{for(const key of ['category','year','available','sort']){if(body[key])state.query.set(key,body[key]);else state.query.delete(key);}state.query.delete('page');return load();},
  'loan-search':body=>{state.loanSearch=body.search;return load();},
  'edit-book':(body,id)=>update(id?'/books/'+id:'/books',id?'PATCH':'POST',{...body,reference:body.reference==='on'},'Book saved.'),
  archive:(body,id)=>update('/books/'+id,'DELETE',null,'Book archived.'),
  import:async body=>update('/books/import','POST',{csv:await body.file.text()},r=>'Imported '+r.count+' books.'),
  issue:body=>update('/issue','POST',body,r=>'Book issued. Due '+date(r.due)+'.'),
  return:(body,id)=>update('/loans/'+id+'/return','POST',body,r=>'Book returned. Fine '+money(r.amount)+'.'),
  review:async (body,id)=>{await update('/books/'+id+'/review','PUT',body,'Review saved.');await bookDetails(id);},
  paid:(body,id)=>update('/fines/'+id,'PATCH',{status:'paid'},'Fine marked paid.'),
  waive:(body,id)=>update('/fines/'+id,'PATCH',{status:'waived',reason:body.reason},'Fine waived.'),
  wishlist:body=>update('/wishlist','POST',body,'Request sent.'),
  block:(body,id)=>update('/students/'+id,'PATCH',{blocked:body.blocked==='1'},'Student access updated.'),
  profile:async body=>{state.user=(await api('/me','PATCH',body)).user;notice('Profile saved.');await load();},
  'logout-all':()=>signOut(true)
};
document.addEventListener('click',async event=>{
  const target=event.target.closest('[data-action],[data-nav]');
  if(!target || target.disabled)return;
  target.disabled=true;
  try{
    if(target.dataset.nav==='logout')await signOut();
    else if(target.dataset.nav){state.view=target.dataset.nav;await load();window.scrollTo(0,0);}
    else await actions[target.dataset.action]?.(target.dataset.id,target);
  }catch(error){notice(error.message,true);}
  finally{target.disabled=false;}
});
document.addEventListener('change',event=>{
  if(event.target.form?.dataset.form==='filters')event.target.form.requestSubmit();
});
document.addEventListener('submit',async event=>{
  const target=event.target,handler=forms[target.dataset.form];
  if(!handler)return;
  event.preventDefault();
  const submitter=target.querySelector('[type=submit]');
  if(submitter)submitter.disabled=true;
  try{await handler(Object.fromEntries(new FormData(target)),target.dataset.id);}
  catch(error){notice(error.message,true);}
  finally{if(submitter)submitter.disabled=false;}
});
try{
  state.config=await api('/config');
  if(!resetToken){
    try{state.user=(await api('/me')).user;}catch(error){if(error.status!==401)throw error;}
    if(staff())state.view='overview';
  }
  await load();
}catch(error){auth();notice(error.message,true);}


