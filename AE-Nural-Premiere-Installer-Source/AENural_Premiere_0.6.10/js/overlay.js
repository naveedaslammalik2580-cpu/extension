(function(){
'use strict';
function draw(canvas,captions,time,style){
 var c=canvas.getContext('2d'),w=canvas.width,h=canvas.height,cap=null;
 c.clearRect(0,0,w,h);for(var n=0;n<captions.length;n++){if(time>=captions[n].start&&time<captions[n].end){cap=captions[n];break;}}if(!cap)return;
 if(window.AENuralCreatorRenderer&&AENuralCreatorRenderer.draw(c,w,h,cap,time,style))return;
 var size=Math.max(8,Math.min(200,Number(style.size)||64)),font=style.font||'Arial',text=String(cap.text),words=AENuralText.tokens(cap),sep=AENuralText.separator(cap),rtl=AENuralText.rtl(text),lines=[],line='',offset=0;
 function setFont(){c.font=(style.italic?'italic ':'')+(style.weight||700)+' '+size+'px '+AENuralText.font(font,text);}setFont();
 words.forEach(function(word){if(c.measureText(word).width>w*.84){size*=w*.84/c.measureText(word).width;setFont();}});
 words.forEach(function(word){var test=line?line+sep+word:word;if(line&&c.measureText(test).width>w*.84){lines.push({text:line,offset:offset});offset+=line.length+sep.length;line=word;}else line=test;});if(line)lines.push({text:line,offset:offset});
 var active=-1,activeStart=cap.start,tokens=words,index=0;
 if(cap.words&&cap.words.length){for(var k=0;k<cap.words.length;k++){if(time>=cap.words[k].start&&time<cap.words[k].end){active=k;activeStart=cap.words[k].start;break;}}}else{active=Math.min(tokens.length-1,Math.floor((time-cap.start)/(cap.end-cap.start)*tokens.length));activeStart=cap.start+(cap.end-cap.start)*active/tokens.length;}
 var activeOffset=active<0?-1:tokens.slice(0,active).join(sep).length+(active?sep.length:0),y=h*(Number(style.position)||.8),lh=size*1.35;y=Math.max(h*.04+lines.length*lh/2,Math.min(h*.96-lines.length*lh/2,y));
 c.save();c.direction=rtl?'rtl':'ltr';c.textAlign='left';c.textBaseline='middle';c.lineJoin='round';
 var elapsed=time-(style.kind==='wordpop'?activeStart:cap.start),amount=Math.min(1,Math.max(0,elapsed/.16));
 if(style.pop){var scale=.88+.12*amount;c.translate(w/2,y);c.scale(scale,scale);c.translate(-w/2,-y);}if(style.blur&&amount<1)c.filter='blur('+((1-amount)*size*.08)+'px)';
 function box(x,y,bw,bh,r){r=Math.min(r,bw/2,bh/2);c.beginPath();c.moveTo(x+r,y);c.arcTo(x+bw,y,x+bw,y+bh,r);c.arcTo(x+bw,y+bh,x,y+bh,r);c.arcTo(x,y+bh,x,y,r);c.arcTo(x,y,x+bw,y,r);c.closePath();c.fill();}
 function paint(x,width){if(!style.accent2)return style.accent;var g=c.createLinearGradient(x,0,x+Math.max(1,width),0);g.addColorStop(0,style.accent);g.addColorStop(1,style.accent2);return g;}
 lines.forEach(function(l,j){var tw=c.measureText(l.text).width,x=(w-tw)/2,cy=y+(j-(lines.length-1)/2)*lh;c.fillStyle=paint(x,tw);
 if(style.kind==='box')box(x-size*.2,cy-size*.62,tw+size*.4,size*1.24,size*.05);
 var local=activeOffset-l.offset,needle=active>=0?tokens[active]:null,ax=local>=0?x+c.measureText(l.text.slice(0,local)).width:0;
 if(rtl&&needle&&local>=0)ax=x+tw-c.measureText(l.text.slice(0,local)).width-c.measureText(needle).width;
 if(style.kind==='wordpop'&&needle&&local>=0&&local<l.text.length)box(ax-size*.1,cy-size*.6,c.measureText(needle).width+size*.2,size*1.2,size*(Number(style.corners)||0)/200);
 c.lineWidth=size*(style.kind==='outline'?.12:.065);c.strokeStyle='#000';if(style.stroke!==false)c.strokeText(l.text,x,cy);c.fillStyle=style.textColor||(style.kind==='clean'||style.kind==='outline'?paint(x,tw):'#fff');c.fillText(l.text,x,cy);
 if(style.kind==='fill'&&needle&&local>=0&&local<l.text.length){c.fillStyle=paint(ax,c.measureText(needle).width);c.fillText(needle,ax,cy);}
 });c.restore();
}
function render(config,progress){return new Promise(function(resolve,reject){
 if(typeof require!=='function'){reject(new Error('Open the installed extension to render.'));return;}
 var fs=require('fs'),path=require('path'),cp=require('child_process');
 var ff=process.env.AENURAL_FFMPEG||'ffmpeg';if(fs.existsSync('C:/ffmpeg/bin/ffmpeg.exe'))ff='C:/ffmpeg/bin/ffmpeg.exe';
 try{var settingsPath=path.join(new window.AENuralPremiereBridge().getExtensionPath(),'runtime','ffmpeg-path.json');if(fs.existsSync(settingsPath))ff=JSON.parse(fs.readFileSync(settingsPath,'utf8')).path;}catch(ignore){}
 var probe=cp.spawnSync(ff,['-version'],{windowsHide:true});if(probe.error||probe.status!==0){reject(new Error('Caption export is unavailable. Run AE Nural Setup again, then reopen Premiere.'));return;}
 var caps=config.captions;if(!caps.length){reject(new Error('No captions to render.'));return;}
 var duration=0,last=-1;for(var i=0;i<caps.length;i++){var a=caps[i];if(!isFinite(a.start)||!isFinite(a.end)||a.start<0||a.end<=a.start||a.start<last){reject(new Error('Fix invalid or overlapping caption times before rendering.'));return;}last=a.end;duration=Math.max(duration,a.end);}
 var fps=Number(config.fps),width=Number(config.width),height=Number(config.height);
 if(!(fps>0&&fps<=120&&width>0&&height>0&&width<=7680&&height<=4320)){reject(new Error('Unsupported sequence dimensions or frame rate.'));return;}
 if(!config.projectPath){reject(new Error('Save the Premiere project before rendering.'));return;}
 var dir=path.join(path.dirname(config.projectPath),'AE_Nural_Media');if(!fs.existsSync(dir))fs.mkdirSync(dir);
 var target=path.join(dir,'captions-'+Date.now()+'.mov'),partial=target+'.partial.mov';
 var canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 var proc=cp.spawn(ff,['-y','-f','image2pipe','-vcodec','png','-framerate',String(fps),'-i','pipe:0','-an','-c:v','prores_ks','-profile:v','4','-pix_fmt','yuva444p10le',partial],{windowsHide:true});
 var errorText='',done=false,frame=0,total=Math.ceil(duration*fps);
 function fail(e){if(done)return;done=true;try{proc.kill();}catch(ignore){}reject(e);}
 proc.stderr.on('data',function(b){errorText=(errorText+b.toString()).slice(-4000);});proc.on('error',fail);proc.stdin.on('error',fail);
 proc.on('close',function(code){if(done){try{if(fs.existsSync(partial))fs.unlinkSync(partial);}catch(ignore){}return;}if(code!==0){fail(new Error('Render failed: '+errorText));return;}try{fs.renameSync(partial,target);fs.writeFileSync(target+'.json',JSON.stringify(config,null,2));done=true;resolve(target);}catch(e){fail(e);}});
 function next(){if(done)return;try{if(frame>=total){proc.stdin.end();return;}draw(canvas,caps,frame/fps,config.style);var buf=Buffer.from(canvas.toDataURL('image/png').split(',')[1],'base64');frame++;if(frame%15===0)progress(Math.round(frame/total*100));if(proc.stdin.write(buf))setTimeout(next,0);else proc.stdin.once('drain',next);}catch(e){fail(e);}}
 next();
 });}
 window.AENuralOverlay={draw:draw,render:render};
}());
