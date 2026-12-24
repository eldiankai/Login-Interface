
    const form=document.querySelector('#auth-form'), email=document.querySelector('#email'), code=document.querySelector('#code');
    const codeField=document.querySelector('#code-field'), notice=document.querySelector('#notice'), submit=document.querySelector('#submit-button');
    let csrfToken='', codeRequested=false;
    function message(text,ok=false){notice.textContent=text;notice.classList.toggle('ok',ok)}
    async function api(path,body){
      const response=await fetch('/api'+path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-csrf-token':csrfToken},body:JSON.stringify(body)});
      const data=await response.json().catch(()=>({error:'Unexpected server response.'}));
      if(!response.ok) throw new Error(data.error||'Request failed.');
      return data;
    }
    async function initialise(){
      try{const session=await fetch('/api/me',{credentials:'same-origin'}).then(response=>response.json());if(session.user){window.location.replace('/account');return}}catch{}
      try{
        const response=await fetch('/api/csrf',{credentials:'same-origin'});
        const data=await response.json();csrfToken=data.csrfToken;
      }catch{message('Could not initialise secure sign-in. Refresh and try again.')}
      try{
        const response=await fetch('/api/providers');
        const data=await response.json();
        const available=new Set((data.providers||[]).map(provider=>provider.id));
        if(!data.emailEnabled){document.querySelector('.divider').hidden=true;form.hidden=true;document.querySelector('#switch-copy').hidden=true;}
        if(!data.emailEnabled&&!available.size){document.querySelector('#subtitle').textContent='No sign-in methods are configured yet.';}
        document.querySelectorAll('[data-provider]').forEach(button=>{
          const id=button.dataset.provider.toLowerCase();
          if(id!=='more options') button.hidden=!available.has(id);
        });
        if(!available.size) document.querySelector('.providers').hidden=true;
      }catch{document.querySelector('.providers').hidden=true}
    }
    document.querySelectorAll('[data-provider]').forEach(button=>button.addEventListener('click',()=>{
      const id=button.dataset.provider.toLowerCase();
      if(id==='more options'){message('More sign-in providers can be enabled by the site administrator.');return}
      window.location.assign('/api/auth/'+encodeURIComponent(id));
    }));
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(!email.validity.valid){message('Enter a valid email address.');email.focus();return}
      submit.disabled=true;submit.textContent=codeRequested?'Verifying…':'Sending…';message('');
      try{
        if(!codeRequested){
          const result=await api('/email/request',{email:email.value});
          codeRequested=true;codeField.hidden=false;code.required=true;code.focus();
          submit.textContent='Verify code';message(result.message||'Check your inbox for a sign-in code.',true);
          email.readOnly=true;
        }else{
          const result=await api('/email/verify',{email:email.value,code:code.value});
          message('Signed in successfully.',true);window.location.assign('/account');
        }
      }catch(error){message(error.message);submit.textContent=codeRequested?'Verify code':'Send sign-in code'}
      finally{submit.disabled=false}
    });
    initialise();
  