(function(){'use strict';
var $=function(id){return document.getElementById(id);},bridge=new AENuralPremiereBridge(),file='',output='',busy=false;
function status(s){$('converterStatus').textContent=s;}
function ready(){['converterHome','converterChoose','converterSave'].forEach(function(id){$(id).disabled=busy;});$('converterRun').disabled=busy||!file||!output;}
$('openConverter').onclick=function(){if(!AENuralAccount.hasAccount())return;['setup','home','studio','silence','pricing'].forEach(function(id){$(id).hidden=true;});$('converter').hidden=false;AENuralAccount.refresh(false).catch(function(){});};
$('converterHome').onclick=function(){$('converter').hidden=true;$('home').hidden=false;};
$('converterChoose').onclick=function(){var chosen=bridge.chooseFile('Choose MKV file',['mkv']);if(!chosen)return;if(!/\.mkv$/i.test(chosen)){status('Choose an MKV file.');return;}file=chosen;output='';$('converterSource').textContent=file;$('converterOutput').textContent='Choose where to save your MP4';status('');ready();};
$('converterSave').onclick=function(){if(!window.cep||!window.cep.fs){status('Open inside Premiere to choose an output file.');return;}var r=window.cep.fs.showSaveDialogEx('Save converted MP4',file?file.replace(/\.mkv$/i,'.mp4'):'converted.mp4',['mp4']);if(!r||r.err!==0||!r.data)return;output=r.data;if(!/\.mp4$/i.test(output))output+='.mp4';$('converterOutput').textContent=output;status('');ready();};
$('converterRun').onclick=function(){if(busy||!file||!output)return;var token;try{var req=typeof require==='function'?require:window.cep_node&&window.cep_node.require;token=JSON.parse(req('fs').readFileSync(bridge.getExtensionPath()+'/runtime/converter-token.json','utf8')).token;}catch(e){status('Local converter is not ready. Run the latest setup and reopen the panel.');return;}busy=true;ready();
AENuralAccount.reserveConverter().then(function(job){
var started=Date.now(),timer=setInterval(function(){status('Converting locally… '+Math.floor((Date.now()-started)/1000)+' seconds elapsed. Keep this panel open.');},1000);status('Converting locally…');var x=new XMLHttpRequest();x.open('POST','http://127.0.0.1:17843/convert/mkv-mp4');x.timeout=14410000;x.setRequestHeader('Content-Type','application/json');function done(s,completed){
 clearInterval(timer);
 AENuralAccount.settleConverter(completed?'complete':'fail',job).then(function(){status(s);},function(e){status(s+' Usage confirmation failed. '+e.message);}).then(function(){busy=false;ready();});
}x.onload=function(){try{var r=JSON.parse(x.responseText);if(x.status!==200||!r.ok)throw Error(r.error||'Conversion failed.');done('Converted successfully. Saved to '+r.output,true);}catch(e){done(e.message);}};x.onerror=function(){done('Local service connection lost. Check the output folder before retrying.');};x.ontimeout=function(){done('Conversion timed out. Check the output folder before retrying.');};x.send(JSON.stringify({file:file,output:output,token:token}));
}).catch(function(e){busy=false;ready();status(e.message);});};
}());
