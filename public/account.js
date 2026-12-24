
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
