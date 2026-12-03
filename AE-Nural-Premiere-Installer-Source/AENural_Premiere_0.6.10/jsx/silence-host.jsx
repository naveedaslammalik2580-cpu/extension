/* Self-contained JSON for ExtendScript hosts without native JSON. */
if (!$.global.JSON) {
    $.global.JSON = (function () {
        function quote(s) { return '"'+String(s).replace(/["\\\x00-\x1f]/g,function(c){var n=c.charCodeAt(0).toString(16);return c==='"'?'\\"':c==='\\'?'\\\\':'\\u'+('0000'+n).slice(-4);})+'"'; }
        function stringify(v) {
            if(v===null)return 'null';
            var kind=typeof v,i,parts=[];
            if(kind==='string')return quote(v);
            if(kind==='boolean')return String(v);
            if(kind==='number')return isFinite(v)?String(v):'null';
            if(v instanceof Array){for(i=0;i<v.length;i++)parts.push(stringify(v[i])||'null');return '['+parts.join(',')+']';}
            if(kind==='object'){for(i in v)if(Object.prototype.hasOwnProperty.call(v,i)){var item=stringify(v[i]);if(item!==undefined)parts.push(quote(i)+':'+item);}return '{'+parts.join(',')+'}';}
        }
        function parse(text) {
            text=String(text);var at=0;
            function fail(){throw Error('Invalid JSON at '+at);}
            function ws(){while(at<text.length&&/\s/.test(text.charAt(at)))at++;}
            function str(){var out='';at++;while(at<text.length){var c=text.charAt(at++);if(c==='"')return out;if(c==='\\'){var e=text.charAt(at++),map={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};if(e==='u'){var hex=text.substr(at,4);if(!/^[0-9a-fA-F]{4}$/.test(hex))fail();out+=String.fromCharCode(parseInt(hex,16));at+=4;}else if(Object.prototype.hasOwnProperty.call(map,e))out+=map[e];else fail();}else{if(c.charCodeAt(0)<32)fail();out+=c;}}fail();}
            function value(){ws();var c=text.charAt(at),out,key,m;if(c==='"')return str();if(c==='['){at++;out=[];ws();if(text.charAt(at)===']'){at++;return out;}while(true){out.push(value());ws();c=text.charAt(at++);if(c===']')return out;if(c!==',')fail();}}
                if(c==='{'){at++;out={};ws();if(text.charAt(at)==='}'){at++;return out;}while(true){ws();if(text.charAt(at)!=='"')fail();key=str();ws();if(text.charAt(at++)!==':')fail();out[key]=value();ws();c=text.charAt(at++);if(c==='}')return out;if(c!==',')fail();}}
                for(var i=0;i<3;i++){var token=['true','false','null'][i];if(text.substr(at,token.length)===token){at+=token.length;return [true,false,null][i];}}
                m=/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(text.slice(at));if(!m)fail();at+=m[0].length;return Number(m[0]);}
            var result=value();ws();if(at!==text.length)fail();return result;
        }
        return {parse:parse,stringify:stringify};
    }());
}
var JSON = $.global.JSON;
/* Silence removal always edits a duplicate; no destructive action on the source. */
var AENuralSilence = (function () {
    var TPS = 254016000000;
    function response(value) { return 'OK|' + encodeURIComponent(JSON.stringify(value)); }
    function error(e) { return 'ERR|' + encodeURIComponent(String(e.message || e)); }
    function active() { var s = app.project.activeSequence; if (!s) throw Error('Open a Premiere sequence first.'); return s; }
    function tracks(s) {
        var list = [], i;
        for (i = 0; i < s.videoTracks.numTracks; i++) list.push({kind:'video', index:i, track:s.videoTracks[i]});
        for (i = 0; i < s.audioTracks.numTracks; i++) list.push({kind:'audio', index:i, track:s.audioTracks[i]});
        return list;
    }
    function snapshot(s) {
        var all = tracks(s), parts = [String(s.sequenceID), String(s.timebase), String(s.zeroPoint)], audio = [], i, j, c, t;
        for (i = 0; i < all.length; i++) {
            t = all[i].track;
            parts.push([all[i].kind, all[i].index, t.isLocked ? t.isLocked() : 'unknown', t.isMuted ? t.isMuted() : false].join(':'));
            var start = Infinity, end = 0, enabled = 0;
            for (j = 0; j < t.clips.numItems; j++) {
                c = t.clips[j];
                parts.push([c.nodeId,c.start.ticks,c.end.ticks,c.inPoint.ticks,c.outPoint.ticks,c.disabled,
                    c.getSpeed ? c.getSpeed() : 1,c.isSpeedReversed ? c.isSpeedReversed() : false].join(':'));
                if (!c.disabled) { start = Math.min(start,c.start.seconds); end = Math.max(end,c.end.seconds); enabled++; }
            }
            if (all[i].kind === 'audio' && enabled) audio.push({index:all[i].index,name:t.name || ('Audio '+(all[i].index+1)),clips:enabled,start:start,end:end,muted:t.isMuted ? !!t.isMuted() : false});
        }
        return {id:String(s.sequenceID),name:s.name,fps:TPS/Number(s.timebase),frameTicks:Number(s.timebase),signature:parts.join('|'),tracks:audio};
    }
    function info() { try { return response(snapshot(active())); } catch (e) { return error(e); } }
    function checked(d) {
        var s = active(), current = snapshot(s);
        if (current.id !== d.sequenceId || current.signature !== d.signature) throw Error('The timeline changed. Analyze the selected track again.');
        return s;
    }
    function exportAudio(encoded) {
        try {
            var d = JSON.parse(decodeURIComponent(encoded)), s = checked(d), t = s.audioTracks[d.track];
            if (!t || (t.isMuted && t.isMuted())) throw Error('Unmute the dialogue track, then analyze again.');
            var raw = AENuralPremiere.timelineSource();
            if(raw.indexOf('OK|')!==0) throw Error('Could not read the active timeline.');
            var base = JSON.parse(decodeURIComponent(raw.slice(3)));
            return AENuralPremiere.exportTrack(encodeURIComponent(JSON.stringify({sequenceId:d.sequenceId,signature:base.signature,track:d.track,preset:d.preset})));
        } catch (e) { return error(e); }
    }
    function time(seconds) { var t = new Time(); t.seconds = seconds; return t; }
    function shifted(value, cuts, fps) {
        var result = value;
        for (var i = 0; i < cuts.length; i++) {
            var a = cuts[i].startFrame/fps, b = cuts[i].endFrame/fps;
            if (value >= b) result -= b-a;
            else if (value > a) result -= value-a;
        }
        return Math.max(0,result);
    }
    function apply(encoded) {
        var source = null, copy = null, direct = false, editing = false;
        try {
            var d = JSON.parse(decodeURIComponent(encoded)); source = checked(d);
            var meta = snapshot(source), fps = meta.fps, cuts = d.cuts, all = tracks(source), i,j,k,t,c;
            var selected = null;
            for (i=0;i<meta.tracks.length;i++) if(meta.tracks[i].index===d.track) selected=meta.tracks[i];
            if(!selected || selected.muted) throw Error('Select an audible dialogue track and analyze again.');
            if (!cuts || !cuts.length || cuts.length > 2000) throw Error('Select between 1 and 2000 silence ranges.');
            var last = -1;
            for(i=0;i<cuts.length;i++) {
                var a=cuts[i].startFrame,b=cuts[i].endFrame;
                if(!isFinite(a)||!isFinite(b)||a!==Math.floor(a)||b!==Math.floor(b)||a<0||a<last||b<=a || a/fps<selected.start-1/fps || b/fps>selected.end+1/fps) throw Error('Invalid silence ranges. Analyze again.');
                last=b;
            }
            if(Number(source.zeroPoint)!==0) throw Error('This build requires a sequence starting at 00:00:00:00. Set its start time to zero before analyzing.');
            if(source.captionTracks && source.captionTracks.numTracks) throw Error('Remove native caption tracks from a working copy first; generate captions after silence removal.');
            for(i=0;i<all.length;i++) {
                t=all[i].track;
                if(t.clips.numItems && !t.isLocked) throw Error('Premiere cannot report track locks. This version needs a compatible track-lock API.');
                if(t.clips.numItems && t.isLocked()) throw Error('Unlock all populated audio and video tracks so they stay in sync.');
                if(t.transitions && t.transitions.numItems) throw Error('Remove transitions from a working copy before cutting silence.');
            }
            app.enableQE();
            direct=d.direct===true;
            if(direct){copy=source;}else{
            var before = {}, seqs=app.project.sequences;
            for(i=0;i<seqs.numSequences;i++) before[String(seqs[i].sequenceID)]=true;
            if(!source.clone()) throw Error('Premiere could not duplicate the sequence. Nothing was cut.');
            for(i=0;i<seqs.numSequences;i++) if(!before[String(seqs[i].sequenceID)]) { if(copy) throw Error('Could not identify the duplicate sequence.'); copy=seqs[i]; }
            if(!copy) throw Error('Premiere did not return the duplicate sequence.');
            copy.name=source.name+' - Silence Removed';
            app.project.openSequence(copy.sequenceID);
            }
            if(String(active().sequenceID)!==String(copy.sequenceID)) throw Error('The active sequence changed.');
            var qs=qe.project.getActiveSequence(); all=tracks(copy);
            var settings=copy.getSettings(), rate=settings.videoFrameRate, format=settings.videoDisplayFormat;
            var epsilon=.1/fps;
            editing=true;
            // Split every populated track. Fail closed if Premiere leaves a boundary unsplit.
            for(i=0;i<all.length;i++) {
                t=all[i].track;
                var qt=all[i].kind==='video'?qs.getVideoTrackAt(all[i].index):qs.getAudioTrackAt(all[i].index);
                for(j=0;j<cuts.length;j++) {
                    var points=[cuts[j].startFrame/fps,cuts[j].endFrame/fps];
                    for(k=0;k<points.length;k++) {
                        var needs=false;
                        for(var x=0;x<t.clips.numItems;x++) if(t.clips[x].start.seconds<points[k]-epsilon && t.clips[x].end.seconds>points[k]+epsilon) {needs=true;break;}
                        if(needs) qt.razor(time(points[k]).getFormatted(rate,format));
                    }
                }
            }
            var retained=[], removed=[];
            for(i=0;i<all.length;i++) {
                t=all[i].track;
                for(j=0;j<t.clips.numItems;j++) {
                    c=t.clips[j];var start=c.start.seconds,end=c.end.seconds,drop=false;
                    for(k=0;k<cuts.length;k++) {
                        var ca=cuts[k].startFrame/fps,cb=cuts[k].endFrame/fps;
                        if(start<cb-epsilon && end>ca+epsilon) {
                            if(start<ca-epsilon||end>cb+epsilon) throw Error('Premiere did not split a cut boundary. The source sequence is unchanged.');
                            drop=true;break;
                        }
                    }
                    if(drop) removed.push(c); else retained.push({clip:c,start:start,end:end,target:shifted(start,cuts,fps)});
                }
            }
            for(i=removed.length-1;i>=0;i--) removed[i].remove(false,true);
            // Verify lifts before any timing changes.
            for(i=0;i<all.length;i++) for(j=0;j<all[i].track.clips.numItems;j++) {
                c=all[i].track.clips[j];
                for(k=0;k<cuts.length;k++) if(c.start.seconds<cuts[k].endFrame/fps-epsilon && c.end.seconds>cuts[k].startFrame/fps+epsilon) throw Error('Premiere could not lift a silent segment.');
            }
            retained.sort(function(a,b){return a.start-b.start;});
            for(i=0;i<retained.length;i++) {
                var r=retained[i];c=r.clip;
                if(Math.abs(c.start.seconds-r.target)>epsilon) {
                    if(Math.abs(c.start.seconds-r.start)>epsilon) throw Error('An unexpected linked-clip move occurred.');
                    c.move(time(r.target-c.start.seconds));
                }
            }
            for(i=0;i<retained.length;i++) {
                var v=retained[i];
                if(Math.abs(v.clip.start.seconds-v.target)>epsilon || Math.abs((v.clip.end.seconds-v.clip.start.seconds)-(v.end-v.start))>epsilon) throw Error('Premiere did not preserve clip timing.');
            }
            if(copy.markers) {
                var marker=copy.markers.getFirstMarker();
                while(marker) {var next=copy.markers.getNextMarker(marker),ms=marker.start.seconds,me=marker.end.seconds;marker.start=time(shifted(ms,cuts,fps));marker.end=time(shifted(me,cuts,fps));marker=next;}
            }
            copy.setInPoint(0); copy.setOutPoint(Number(copy.end)/TPS);
            copy.setPlayerPosition('0');
            if(!direct && snapshot(source).signature!==meta.signature) throw Error('Source sequence verification failed.');
            var removedSeconds=0;for(i=0;i<cuts.length;i++) removedSeconds+=(cuts[i].endFrame-cuts[i].startFrame)/fps;
            return response({name:copy.name,count:cuts.length,removedSeconds:removedSeconds});
        } catch(e) {
            if(direct && editing) return error(Error(String(e.message||e)+' Editing stopped. Some cuts may already be applied. Undo the changes in Premiere before analyzing again.'));
            if(copy && !direct) {try{copy.name+=' - INCOMPLETE';app.project.openSequence(source.sequenceID);}catch(ignore){}return error(Error(String(e.message||e)+' Original sequence preserved. Discard the INCOMPLETE copy and retry.'));}
            return error(e);
        }
    }
    return {info:info,exportAudio:exportAudio,apply:apply};
}());

// evalFile may run inside a bridge function; publish the API explicitly.
$.global.AENuralSilence = AENuralSilence;
