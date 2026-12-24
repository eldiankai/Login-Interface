
let csrf='';
const $=selector=>document.querySelector(selector);
function status(text,ok=false){$('#status').textContent=text;$('#status').classList.toggle('ok',ok)}
async function request(url,options={}){const response=await fetch(url,{credentials:'same-origin',...options,headers:{...(options.headers||{}),'x-csrf-token':csrf}});const data=await response.json().catch(()=>({error:'Unexpected response.'}));if(!response.ok)throw new Error(data.error||'Request failed.');return data}
async function load(){
 try{
  const token=await fetch('/api/csrf',{credentials:'same-origin'}).then(r=>r.json());csrf=token.csrfToken;
  const me=await fetch('/api/me',{credentials:'same-origin'}).then(r=>r.json());
  if(!me.user){location.replace('/');return}
  const user=me.user;if(user.role==='admin')$('#adminLink').hidden=false;$('#name').textContent=user.display_name||'Your account';$('#email').textContent=user.email||'No email address shared by provider';$('#verified').textContent=user.email_verified_at?'Email verified':'';
  if(user.avatar_url){const img=document.createElement('img');img.src=user.avatar_url;img.alt='';$('#avatar').replaceChildren(img)}else $('#avatar').textContent=(user.display_name||user.email||'N').slice(0,1).toUpperCase();
  await loadSecurity();
  const [accountsData,providersData]=await Promise.all([fetch('/api/accounts',{credentials:'same-origin'}).then(r=>r.json()),fetch('/api/providers').then(r=>r.json())]);
  const accounts=accountsData.accounts||[], available=providersData.providers||[];
  $('#connected').replaceChildren();
  if(!accounts.length){const item=document.createElement('div');item.className='empty';item.textContent='You signed in with email. You can connect a provider below.';$('#connected').append(item)}
  for(const account of accounts){const row=document.createElement('div');row.className='provider';const label=document.createElement('strong');label.textContent=account.provider[0].toUpperCase()+account.provider.slice(1);const remove=document.createElement('button');remove.className='remove';remove.type='button';remove.textContent='Disconnect';remove.addEventListener('click',async()=>{try{await request('/api/accounts/'+encodeURIComponent(account.provider),{method:'DELETE'});status('Account disconnected.',true);load()}catch(e){status(e.message)}});row.append(label,remove);$('#connected').append(row)}
  $('#available').replaceChildren();
  const connected=new Set(accounts.map(item=>item.provider));
  for(const provider of available){if(connected.has(provider.id))continue;const row=document.createElement('div');row.className='provider';const label=document.createElement('strong');label.textContent=provider.label;const connect=document.createElement('button');connect.type='button';connect.textContent='Connect';connect.addEventListener('click',()=>location.assign('/api/auth/'+encodeURIComponent(provider.id)));row.append(label,connect);$('#available').append(row)}
  if(!available.some(item=>!connected.has(item.id))){const item=document.createElement('div');item.className='empty';item.textContent='No additional providers are currently enabled.';$('#available').append(item)}
 }catch(error){status(error.message)}
}
$('#logout').addEventListener('click',async()=>{try{await request('/api/logout',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});location.assign('/')}catch(error){status(error.message)}});
load();

async function loadSecurity(){
 const sessions=$('#sessions'),history=$('#loginHistory'),button=$('#revokeOthers');
 try{const data=await request('/api/sessions');sessions.replaceChildren();
  if(!data.sessions.length){const e=document.createElement('div');e.className='empty';e.textContent='No active sessions found.';sessions.append(e)}
  for(const item of data.sessions){const row=document.createElement('div');row.className='session-row';const info=document.createElement('div');info.className='session-info';const title=document.createElement('strong');title.textContent=item.current?'This device · Current session':'Active device';const detail=document.createElement('span');detail.textContent=item.userAgent;const meta=document.createElement('small');meta.textContent='Sign-in: '+item.provider+' · Session expires '+new Date(item.lastSeenExpiresAt).toLocaleString();info.append(title,detail,meta);row.append(info);if(item.current){const badge=document.createElement('span');badge.className='current-badge';badge.textContent='Current';row.append(badge)}sessions.append(row)}
  history.replaceChildren();for(const event of data.history){const row=document.createElement('div');row.className='history-row';const label=document.createElement('strong');label.textContent=event.event_type==='login_failed_email_code'?'Failed email code attempt':'Successful sign-in';const detail=document.createElement('span');detail.textContent=(event.provider||'Email / provider')+' · '+(event.user_agent||'Unknown device');const time=document.createElement('time');time.dateTime=event.created_at;time.textContent=new Date(event.created_at).toLocaleString();row.append(label,detail,time);history.append(row)}
  if(!data.history.length){const e=document.createElement('div');e.className='empty';e.textContent='No recent activity recorded.';history.append(e)}button.disabled=data.sessions.length<2;
 }catch(error){sessions.textContent=error.message;button.disabled=true}
}
$('#revokeOthers').addEventListener('click',async()=>{if(!confirm('Sign out all other active devices?'))return;const b=$('#revokeOthers');b.disabled=true;try{const result=await request('/api/sessions/revoke-others',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});status(result.revoked+' other session(s) signed out.',true);await loadSecurity()}catch(error){status(error.message)}finally{b.disabled=false}});
