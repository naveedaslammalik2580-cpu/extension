/* Native I/O stays local. Only configured HTTPS origins receive session tokens. */
(function(){'use strict';
var req=typeof require==='function'?require:window.cep_node&&window.cep_node.require;
var config=null,token='',generation=0,vaultQueue=Promise.resolve(),restorePromise=null;
function native(){if(!req)throw new Error('Open AENural inside After Effects on Windows.');return req;}
function api(method,route,body,manifestUrl){return new Promise(function(resolve,reject){
 if(!config||(!config.apiBase&&!manifestUrl)){reject(new Error('Website sign-in is being connected. Please try again after setup is complete.'));return;}
 var r=native(),url=new URL(manifestUrl||config.apiBase.replace(/\/$/,'')+route);HubPolicy.trusted(url.href,manifestUrl?config.websiteOrigin:config.apiBase);
 var data=body?JSON.stringify(body):null,headers={'Accept':'application/json'};if(data){headers['Content-Type']='application/json';headers['Content-Length']=r('buffer').Buffer.byteLength(data);}if(token&&!manifestUrl)headers.Authorization='Bearer '+token;
 var request=r('https').request(url.href,{method:method,headers:headers},function(res){var raw='',bytes=0;res.setEncoding('utf8');res.on('data',function(c){bytes+=r('buffer').Buffer.byteLength(c);if(bytes>1048576){request.destroy(new Error('Response is too large.'));return;}raw+=c;});res.on('error',reject);res.on('end',function(){if(res.statusCode<200||res.statusCode>=300){var detail='',code;try{var failure=JSON.parse(raw);detail=failure.message||'';code=failure.code;}catch(ignore){}var error=new Error(detail||(res.statusCode===401?'Please sign in again.':'The website could not complete this request ('+res.statusCode+').'));error.status=res.statusCode;error.code=code;reject(error);return;}try{resolve(raw?JSON.parse(raw):{});}catch(e){reject(new Error('Invalid website response.'));}});});request.setTimeout(20000,function(){request.destroy(new Error('Connection timed out. Check your internet connection.'));});request.on('error',reject);if(data)request.write(data);request.end();
 });}
function vaultRaw(action,value){return new Promise(function(resolve,reject){try{var r=native(),path=r('path'),base=decodeURI(window.__adobe_cep__.getSystemPath('extension')).replace(/^file:\/+/,''),ps=path.join(r('process').env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');var child=r('child_process').execFile(ps,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(base,'tools','session-vault.ps1'),'-Action',action],{windowsHide:true,timeout:15000,maxBuffer:32768},function(err,out){if(err){reject(new Error('Windows could not access your saved sign-in.'));return;}resolve(out.trim());});child.stdin.end(value||'');}catch(e){reject(e);}});}
function vault(action,value){var operation=vaultQueue.catch(function(){}).then(function(){return vaultRaw(action,value);});vaultQueue=operation;return operation;}
function open(url){HubPolicy.trusted(url,config.websiteOrigin);if(window.cep&&window.cep.util)window.cep.util.openURLInDefaultBrowser(url);else window.open(url,'_blank','noopener,noreferrer');}
function saveSession(s){if(!s||typeof s.access_token!=='string'||!s.access_token||typeof s.refresh_token!=='string'||!s.refresh_token)throw new Error('Incomplete sign-in response.');token=s.access_token;return vault('save',s.refresh_token);}
function restoreRaw(){var g=generation;return vault('load').then(function(refresh){if(!refresh)return false;return api('POST','/auth/refresh',{refresh_token:refresh}).then(function(s){if(g!==generation)return false;return saveSession(s).then(function(){return true;});});}).catch(function(e){token='';if(e.status===401)return vault('clear').then(function(){return false;});throw e;});}
function restore(){if(restorePromise)return restorePromise;restorePromise=restoreRaw().then(function(result){restorePromise=null;return result;},function(error){restorePromise=null;throw error;});return restorePromise;}
function logout(){
 generation++;
 // Clear the in-memory token immediately. Revoke by the saved credential in case the access token has expired.
 var existing=token;
 token='';
 return vault('load').then(function(refresh){
  if(refresh)return api('POST','/auth/logout',{refresh_token:refresh});
  if(existing)return api('POST','/auth/logout',{access_token:existing});
 }).then(function(){
  return vault('clear').then(function(){return true;});
 },function(){
  return vault('clear').then(function(){return false;});
 });
}
function download(release,onProgress){return new Promise(function(resolve,reject){try{
 var r=native(),fs=r('fs'),path=r('path'),crypto=r('crypto');HubPolicy.release(release,config.version,config.updateManifestUrl||config.apiBase);
 var dir=path.join(r('process').env.LOCALAPPDATA,'AENural','PremiereCaptions','updates');fs.mkdirSync(dir,{recursive:true});var final=path.join(dir,'AENural-Captions-'+release.version+'.exe'),part=final+'.'+crypto.randomBytes(8).toString('hex')+'.partial',out=fs.createWriteStream(part,{flags:'wx'}),hash=crypto.createHash('sha256'),size=0,settled=false;
 function fail(err){if(settled)return;settled=true;out.destroy();fs.unlink(part,function(){});reject(err);}
 out.on('error',fail);
 var request=r('https').get(release.download_url,{headers:token&&!config.updateManifestUrl?{Authorization:'Bearer '+token}:{}},function(res){if(res.statusCode!==200){res.resume();fail(new Error('Update download failed. Try again.'));return;}res.on('data',function(chunk){size+=chunk.length;if(size>release.size){request.destroy();fail(new Error('Update size mismatch.'));return;}hash.update(chunk);onProgress(Math.floor(size/release.size*100));});res.on('aborted',function(){fail(new Error('Update download interrupted.'));});res.on('error',fail);res.pipe(out);out.on('finish',function(){if(settled)return;if(size!==release.size||hash.digest('hex').toLowerCase()!==release.sha256.toLowerCase()){fail(new Error('Update verification failed.'));return;}out.close(function(){try{fs.renameSync(part,final);settled=true;resolve(final);}catch(e){fail(e);}});});});request.setTimeout(30000,function(){request.destroy(new Error('Update download timed out.'));});request.on('error',fail);
 }catch(e){reject(e);}});}
function install(file){return new Promise(function(resolve,reject){if(!config.publisherSubject){reject(new Error('Update signing has not been configured.'));return;}var r=native(),path=r('path'),base=decodeURI(window.__adobe_cep__.getSystemPath('extension')).replace(/^file:\/+/,'');r('child_process').execFile(path.join(r('process').env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(base,'tools','launch-update.ps1'),'-Installer',file,'-Publisher',config.publisherSubject],{windowsHide:true,timeout:20000},function(error){if(error)reject(new Error('The installer signature could not be verified.'));else resolve();});});}
function updateResult(){
 try{
  var r=native(),path=r('path'),fs=r('fs');
  var file=path.join(r('process').env.LOCALAPPDATA,'AENural','PremiereCaptions','updates','update-result.json');
  return JSON.parse(fs.readFileSync(file,'utf8'));
 }catch(error){return null;}
}
window.HubRuntime={init:function(c){config=c;if(c.apiBase)HubPolicy.origin(c.apiBase);HubPolicy.origin(c.websiteOrigin);},api:api,publicManifest:function(url){return api("GET","",null,url);},open:open,restore:restore,accept:saveSession,logout:logout,download:download,install:install,updateResult:updateResult};
}());
