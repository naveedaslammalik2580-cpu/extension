(function () {
'use strict';
var runtime=window.HubRuntime, config=null, account=null, lastSync=0, epoch=0, loginEpoch=0, refreshPromise=null, pending=null,lastUserId=null;
var $=function(id){return document.getElementById(id);};
function status(text){$('accountStatus').textContent=text||'';}
function hasAccount(){return account!==null;}
function openAccountPage(path){
 if(!config){status('Please wait while AE Nural starts.');return;}
 try{
  runtime.open(new URL(path,config.websiteOrigin).href);
  status(config.apiBase?'Return to Premiere and select Sign In to connect your account.':'Website opened. Account connection is currently unavailable.');
 }catch(error){status(error.message);}
}
function paid(){return !!account&&(account.entitlements||[]).some(function(e){return e.tool_id==='captions'&&e.allowed===true;});}
function drawSilence(usage){if(!usage||!$('silenceUsage'))return;$('silenceUsage').textContent=usage.unlimited?'Unlimited Silence Remover access. Analysis is free.':usage.remaining+' of '+usage.limit+' free applies remaining. Analysis is free.';}
function draw(){
 $('accountIdentity').textContent=account?account.user.email+(account.plan==='free'?' · Free plan':''):'Connect your AENural account';
 if(account&&account.user&&account.user.email){try{localStorage.setItem('aenural-account-email',account.user.email);}catch(ignore){}if($('accountEmail'))$('accountEmail').value=account.user.email;}
 if($('accountEmailBox'))$('accountEmailBox').hidden=hasAccount();
 $('accountSignIn').hidden=hasAccount();
 $('accountSignUp').hidden=hasAccount();
 $('accountSignOut').hidden=!hasAccount();
 ['openCaptions','openSilence','openConverter'].forEach(function(id){$(id).disabled=!hasAccount();});
 drawSilence(account&&account.tool_usage&&account.tool_usage.silence_remover);
 var conversion=account&&account.tool_usage&&account.tool_usage.format_converter;
 $('converterUsage').textContent=conversion?conversion.remaining+' of '+conversion.limit+' daily conversions remaining.':'';
 var usage=account&&account.caption_usage;
 $('accountUsage').textContent=usage?(usage.unlimited?'Unlimited captions':usage.remaining+' of '+usage.limit+' free generations remaining'):'Sign in to see your plan allowance.';
}
function invalidate(clear){account=null;lastSync=0;draw();if(clear){lastUserId=null;window.dispatchEvent(new Event('aenural-account-changed'));}}
function api(method,path,data){
 return runtime.api(method,path,data).catch(function(error){
  if(error.status!==401)throw error;
  return runtime.restore().then(function(ok){if(!ok)throw Error('Sign in to your AENural account.');return runtime.api(method,path,data);});
 });
}
function refresh(force){
 if(!config||!config.apiBase){status('Account connection is currently unavailable.');return Promise.reject(Error('Account connection is currently unavailable.'));}
 if(refreshPromise)return refreshPromise;
 var captured=epoch;
 refreshPromise=api(force?'POST':'GET',force?'/account/refresh':'/me',force?{}:undefined).then(function(data){
  if(captured!==epoch)throw Error('Account changed. Please try again.');
  if(!data.user||typeof data.user.id!=='string'||!Array.isArray(data.entitlements))throw Error('Invalid account response.');
  if(lastUserId&&lastUserId!==data.user.id){pending=null;window.dispatchEvent(new Event('aenural-account-changed'));}
  account=data;lastUserId=data.user.id;lastSync=Date.now();draw();status('Account connected.');return data;
 }).catch(function(error){if(captured===epoch){invalidate();status(error.message);}throw error;}).then(function(result){refreshPromise=null;return result;},function(error){refreshPromise=null;throw error;});
 return refreshPromise;
}
function ensure(){if(!hasAccount())return Promise.reject(Error('Sign in to your AENural account to use this tool.'));return refresh(false);}
function signIn(){
 if(!config){status('Please wait while AE Nural starts.');return;}
 var email=($('accountEmail')?$('accountEmail').value:'').trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){status('Enter the email address for your website account.');if($('accountEmail'))$('accountEmail').focus();return;}
 try{localStorage.setItem('aenural-account-email',email);}catch(ignore){}
 if(!config.apiBase){openAccountPage('/sign-in?email='+encodeURIComponent(email));return;}
 var attempt=++loginEpoch; $('accountSignIn').disabled=true;status('Verifying '+email+' with website…');
 runtime.api('POST','/auth/device/start',{hub_id:config.hubId,email:email}).then(function(flow){
  if(attempt!==loginEpoch)return;
  if(!flow.device_code||!flow.verification_uri||!/^[A-F0-9]{10}$/.test(flow.user_code||'')||flow.expires_in<1||flow.expires_in>900)throw Error('Invalid sign-in response.');
  var verifyUrl=new URL(flow.verification_uri);
  if(!verifyUrl.searchParams.has('email'))verifyUrl.searchParams.set('email',email);
  runtime.open(verifyUrl.href);var end=Date.now()+flow.expires_in*1000;
  status('Confirm '+email+' on the website (code '+flow.user_code+') to unlock AE Nural.');
  function poll(){
   if(attempt!==loginEpoch)return;
   if(Date.now()>end){$('accountSignIn').disabled=false;status('Sign-in expired. Please try again.');return;}
   runtime.api('POST','/auth/device/poll',{device_code:flow.device_code}).then(function(result){
    if(attempt!==loginEpoch)return;
    if(result.status==='pending'){setTimeout(poll,5000);return;}
    if(result.status!=='approved')throw Error('Connection was declined or expired.');
    epoch++;return runtime.accept(result).then(function(){$('accountSignIn').disabled=false;return refresh(false);});
   }).catch(function(error){$('accountSignIn').disabled=false;status(error.message);});
  }
  setTimeout(poll,5000);
 }).catch(function(error){
  $('accountSignIn').disabled=false;
  if(error.status===404){
   status('Sign-in is temporarily unavailable in Premiere. Please try again later.');
   return;
  }
  status(error.message);
 });
}
function usage(action,job){return api('POST','/captions/usage',{action:action,job_id:job}).then(function(result){if(account&&result.usage){account.caption_usage=result.usage;draw();}return result;});}
function settle(){
 if(!pending)return Promise.resolve();
 var old=pending;
 return usage(old.outcome,old.id).then(function(){if(pending===old)pending=null;}).catch(function(error){if(error.code==="JOB_EXPIRED"&&pending===old)pending=null;throw error;});
}
function reserve(){
 return ensure().then(settle).then(function(){
  var req=typeof require==='function'?require:window.cep_node&&window.cep_node.require;
  if(!req)throw Error('Open the extension in Premiere to generate captions.');
  var id=req('crypto').randomBytes(32).toString('hex');
  return usage('reserve',id).then(function(result){if(result.state!=='reserved')throw Error('Generation reservation is unavailable.');return id;});
 });
}
function complete(id){pending={id:id,outcome:'complete'};return settle();}
function fail(id){if(!id)return Promise.resolve();pending={id:id,outcome:'fail'};return settle();}
function authorizeCreate(job){return ensure().then(settle).then(function(){return api('POST','/captions/authorize',{job_id:job||''});});}
// Website plans are public and do not require the billing API.
function plans(){
 var url='https://aenural.com/pricing';
 try{
  if(config)runtime.open(url);
  else if(window.cep&&window.cep.util)window.cep.util.openURLInDefaultBrowser(url);
  else window.open(url,'_blank','noopener,noreferrer');
 }catch(error){$('pricingStatus').textContent='Could not open plans. Visit '+url;status('Could not open plans. Visit '+url);}
}
var updateBusy=false,updateFile=null;
function showUpdateResult(){
 var result=runtime.updateResult();
 if(!result||typeof result.message!=='string')return false;
 $('accountUpdateStatus').textContent=result.message;
 return true;
}
function checkUpdate(){
 if(!config||updateBusy)return;
 var pendingUpdate=runtime.updateResult();
 if(pendingUpdate&&(pendingUpdate.phase==='waiting'||pendingUpdate.phase==='installing')){showUpdateResult();return;}
 updateBusy=true;$('accountUpdateStatus').textContent='Checking for updates…';
 var base=config.updateManifestUrl||config.apiBase;
 if(!base){$('accountUpdateStatus').textContent='Updates are temporarily unavailable.';updateBusy=false;return;}
 var latest=config.updateManifestUrl?runtime.publicManifest(config.updateManifestUrl):runtime.api('GET','/hub/releases/latest?hub_id='+encodeURIComponent(config.hubId)+'&version='+config.version);
 latest.then(function(data){
  var release=HubPolicy.release(data.release,config.version,base);
  if(!release){$('accountUpdateStatus').textContent='Version '+config.version+' is current.';return;}
  if(!config.publisherSubject){$('accountUpdateStatus').textContent='Version '+release.version+' is available. Get the latest version from the AE Nural website.';return;}
  return runtime.download(release,function(percent){$('accountUpdateStatus').textContent='Downloading update: '+percent+'%';}).then(function(file){updateFile=file;$('accountInstall').hidden=false;$('accountUpdateStatus').textContent='Update downloaded. Select Install update, then save your work and close Premiere.';});
 }).catch(function(error){$('accountUpdateStatus').textContent=error.message;}).then(function(){updateBusy=false;});
}
$('accountUpdate').onclick=checkUpdate;
setInterval(checkUpdate,1800000);
$('accountInstall').onclick=function(){
 if(!updateFile||updateBusy)return;
 updateBusy=true;
 runtime.install(updateFile).then(function(){
  updateFile=null;
  $('accountInstall').hidden=true;
  $('accountUpdateStatus').textContent='Update queued. Save your work and close Premiere. Allow the update to finish before reopening.';
 },function(error){$('accountUpdateStatus').textContent=error.message;}).then(function(){updateBusy=false;});
};
$('accountSignIn').onclick=signIn;
if($('accountEmail')){
 try{$('accountEmail').value=localStorage.getItem('aenural-account-email')||'';}catch(ignore){}
 $('accountEmail').onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();signIn();}};
}
$('accountSignUp').onclick=function(){openAccountPage('/sign-up');};
$('accountSignOut').onclick=function(){loginEpoch++;epoch++;pending=null;invalidate(true);runtime.logout().then(function(revoked){status(revoked?'Signed out.':'Signed out on this PC. Server sign-out could not be confirmed.');}).catch(function(){status('Could not clear your saved sign-in. Try again.');});};
$('accountRefresh').onclick=function(){refresh(true).catch(function(){});};
$('pricingRefresh').onclick=function(){refresh(true).then(function(){$('pricingStatus').textContent=paid()?'Premium captions are unlocked.':'Account refreshed.';}).catch(function(error){$('pricingStatus').textContent=error.message;});};
window.addEventListener('focus',function(){if(account)refresh(false).catch(function(){});});
setInterval(function(){if(account)refresh(false).catch(function(){});},60000);
var xhr=new XMLHttpRequest();xhr.open('GET','hub.config.json');xhr.onload=function(){try{
 config=JSON.parse(xhr.responseText);runtime.init(config);draw();
 if(!config.apiBase){status('Sign in or create an account on the website. Account connection is currently unavailable.');if(window.__adobe_cep__)checkUpdate();return;}
 if(!window.__adobe_cep__){status('Interface preview. Open in Premiere for secure account connection.');return;}
 if(!showUpdateResult())checkUpdate();
 runtime.restore().then(function(ok){if(ok)return refresh(false);status('Sign in to connect your account.');}).catch(function(error){status(error.message);});
}catch(error){console.error(error);status('AE Nural could not start. Reopen the panel and try again.');}};xhr.onerror=function(){status('AE Nural could not start. Reopen the panel and try again.');};xhr.send();
function toolUsage(action,job,tool){tool=tool||'silence_remover';
 return api('POST','/tools/usage',{tool_id:tool,action:action,job_id:job}).then(function(r){
  if(account&&r.usage){account.tool_usage=account.tool_usage||{};account.tool_usage[tool]=r.usage;draw();}
  return r;
 });}
function reserveTool(tool){return ensure().then(function(){var req=typeof require==='function'?require:window.cep_node&&window.cep_node.require;if(!req)throw Error('Open the panel in Premiere.');var id=req('crypto').randomBytes(32).toString('hex');return toolUsage('reserve',id,tool).then(function(r){if(r.state!=='reserved')throw Error('This operation is already finalized.');return id;});});}
window.AENuralAccount={hasAccount:hasAccount,reserveSilence:function(){return reserveTool("silence_remover");},reserveConverter:function(){return reserveTool("format_converter");},settleConverter:function(action,id){return toolUsage(action,id,"format_converter");},settleSilence:toolUsage,reserve:reserve,complete:complete,fail:fail,authorizeCreate:authorizeCreate,plans:plans,refresh:refresh};
}());
