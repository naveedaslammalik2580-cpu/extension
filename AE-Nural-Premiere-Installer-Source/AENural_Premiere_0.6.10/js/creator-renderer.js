/* Original AE Nural word-timed renderer. Shared by card previews and MOV export. */
(function(){'use strict';
var kinds=['beast','editorial','mentor','podcast','neon','marker','typewriter','watermark','midnight','tiles'];
function draw(c,w,h,cap,time,s){
 if(kinds.indexOf(s.kind)<0)return false;
 var text=String(cap.text).trim();if(s.upper)text=text.toUpperCase();var tokens=AENuralText.tokens(cap).map(function(t){return s.upper?t.toUpperCase():t;}),count=tokens.length,sep=AENuralText.separator(cap),rtl=AENuralText.rtl(text);
 var spans=tokens.map(function(t,i){var source=cap.words&&cap.words.length===count?cap.words[i]:null;return {text:t,start:source?source.start:cap.start+(cap.end-cap.start)*i/count,end:source?source.end:cap.start+(cap.end-cap.start)*(i+1)/count,index:i};});
 var active=-1,spoken=-1;spans.forEach(function(t,i){if(time>=t.start)spoken=i;if(time>=t.start&&time<t.end)active=i;});
 // In pauses retain the last word, but do not animate the next word early.
 var focus=active>=0?active:spoken,at=focus>=0?spans[focus].start:cap.start;
 var size=Math.max(8,Math.min(200,Number(s.size)||64)),y=h*(Number(s.position)||.8),font=s.font||'Arial';
 c.save();c.textBaseline='middle';c.lineJoin='round';c.direction=rtl?'rtl':'ltr';c.textAlign='left';
 function setFont(){c.font=(s.fontStyle==='italic'?'italic ':'')+(s.weight||700)+' '+size+'px '+AENuralText.font(font,text);}setFont();
 var shown=s.kind==='beast'?(focus>=0?[spans[focus]]:[]):spans;
 var maxWidth=w*.80,lines=[],leading=s.lineHeight||1.35;var splitAt=-1;if(s.twoLines&&shown.length>1){var best=Infinity;for(var cut=1;cut<shown.length;cut++){var leftWidth=c.measureText(shown.slice(0,cut).map(function(t){return t.text;}).join(sep)).width,rightWidth=c.measureText(shown.slice(cut).map(function(t){return t.text;}).join(sep)).width,score=Math.max(leftWidth,rightWidth);if(score<best){best=score;splitAt=cut;}}}
 function layout(){lines=[];var row=[],width=0,space=c.measureText(sep).width;shown.forEach(function(t,i){var tw=c.measureText(t.text).width;if(row.length&&(i===splitAt||(!s.twoLines&&width+space+tw>maxWidth))){lines.push({items:row,width:width});row=[];width=0;}row.push({token:t,width:tw,x:width+(row.length?space:0)});width+=(row.length>1?space:0)+tw;});if(row.length)lines.push({items:row,width:width});}
 shown.forEach(function(t){var tw=c.measureText(t.text).width;if(tw>maxWidth){size*=maxWidth/tw;setFont();}});layout();var widest=Math.max.apply(Math,lines.map(function(l){return l.width;}));if(widest>maxWidth){size*=maxWidth/widest;setFont();layout();}
 var available=Math.max(20,2*Math.min(y,h-y)-size*.4);
 for(var tries=0;tries<10&&lines.length*size*leading>available;tries++){size*=.85;setFont();layout();}
 var elapsed=Math.max(0,time-at),p=Math.min(1,elapsed/.24),motion=s.pop!==false;
 var bounce=motion?1-Math.exp(-8*p)*Math.cos(11*p):1;
 var enter=Math.min(1,Math.max(0,(time-cap.start)/.28));
 if(s.kind==='editorial'&&motion){c.globalAlpha=.35+.65*enter;c.translate(0,(1-enter)*size*.2);}
 if(s.blur&&enter<1)c.filter='blur('+((1-enter)*size*.08)+'px)';
 function colour(x,width){if(!s.accent2)return s.accent||'#ffffff';var g=c.createLinearGradient(x,0,x+Math.max(width,1),0);g.addColorStop(0,s.accent);g.addColorStop(1,s.accent2);return g;}
 lines.forEach(function(line,j){var cy=y+(j-(lines.length-1)/2)*size*leading,left=(w-line.width)/2;
 if(s.kind==='tiles'){var visible=line.items.filter(function(item){return item.token.index<=spoken;});if(visible.length){var last=visible[visible.length-1],extent=last.x+last.width,pad=size*.25,bx=rtl?left+line.width-extent-pad:left-pad,by=cy-size*.62,bw=extent+pad*2,bh=size*1.24,round=Math.min(size*(Number(s.corners)||0)/250,bh/2);c.fillStyle=colour(bx,bw);c.beginPath();c.moveTo(bx+round,by);c.arcTo(bx+bw,by,bx+bw,by+bh,round);c.arcTo(bx+bw,by+bh,bx,by+bh,round);c.arcTo(bx,by+bh,bx,by,round);c.arcTo(bx,by,bx+bw,by,round);c.closePath();c.fill();}}
 line.items.forEach(function(item){var t=item.token,x=rtl?left+line.width-item.x-item.width:left+item.x,isActive=t.index===active,finished=t.index<=spoken,paint=colour(x,item.width),word=t.text;
 if(s.kind==='tiles'&&!finished)return;
 if(s.kind==='typewriter'){
  if(t.index>spoken)return;
  if(isActive){var fraction=Math.min(1,Math.max(0,(time-t.start)/Math.max(.04,t.end-t.start)));if(!/[^\u0000-\u024f]/.test(word))word=word.slice(0,Math.max(1,Math.ceil(word.length*fraction)));}
 }
 c.save();
 if(s.kind==='midnight'){c.shadowColor=s.accent||'#e7f5ff';c.shadowBlur=size*.22;if(motion&&enter<1)c.globalAlpha*=([1,.25,.85,.4,1][Math.min(4,Math.floor(enter*5))]);}
 if(s.kind==='tiles'&&isActive&&motion){var rise=Math.min(1,Math.max(0,elapsed/.12));c.globalAlpha*=.7+.3*rise;c.translate(0,size*.2*(1-rise));}
 if(s.kind==='beast'&&motion){c.translate(x+item.width/2,cy);c.scale(.72+.28*bounce,.72+.28*bounce);c.rotate((1-p)*-.055);c.translate(-x-item.width/2,-cy);}
 if(s.kind==='podcast'&&isActive&&motion)c.translate(0,-Math.sin(p*Math.PI)*size*.12);
 if(s.kind==='watermark'&&!finished)c.globalAlpha*=.22;
 if(s.kind==='marker'&&isActive){c.fillStyle=paint;c.fillRect(x,cy+size*.43,item.width*(motion?Math.min(1,elapsed/.13):1),size*.12);}
 if(s.kind==='podcast'){c.fillStyle='#301139';for(var d=5;d>0;d--)c.fillText(word,x+d*size*.014,cy+d*size*.016);}
 if(s.kind==='neon'||(s.kind==='editorial'&&isActive)){c.shadowColor=s.accent;c.shadowBlur=size*(s.kind==='neon'?(isActive?.42:.12):.16);}
 c.lineWidth=size*(s.kind==='beast'?.11:.055);c.strokeStyle='#090b12';if(s.stroke!==false)c.strokeText(word,x,cy);
 c.fillStyle=(s.kind==='mentor'||s.kind==='editorial')?(isActive?paint:(s.textColor||(s.kind==='editorial'?'#fff6e8':'#ffffff'))):(s.kind==='marker'||s.kind==='tiles')?(s.textColor||'#fff'):s.kind==='typewriter'?(isActive?paint:(s.textColor||'#fff')):(s.textColor||paint);
 c.fillText(word,x,cy);
 if(s.kind==='typewriter'&&t.index===focus&&(!motion||Math.floor(time*6)%2===0)){c.fillStyle=paint;c.fillRect(x+c.measureText(word).width+size*.07,cy-size*.43,size*.045,size*.86);}
 c.restore();
 });
 });c.restore();return true;
}
window.AENuralCreatorRenderer={draw:draw};
}());

