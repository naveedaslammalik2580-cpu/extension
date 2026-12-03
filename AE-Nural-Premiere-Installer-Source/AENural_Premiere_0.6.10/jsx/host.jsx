/* global app, File, Folder, ProjectItemType, Sequence, Time, decodeURIComponent, encodeURIComponent */
/* Self-contained JSON for ExtendScript hosts without native JSON. */
if (!$.global.JSON) {
  $.global.JSON = (function () {
    function quote(s) { return '"' + String(s).replace(/["\\\x00-\x1f]/g, function (c) { var n = c.charCodeAt(0).toString(16); return c === '"' ? '\\"' : c === '\\' ? '\\\\' : '\\u' + ('0000' + n).slice(-4); }) + '"'; }
    function stringify(v) {
      if (v === null) { return 'null'; }
      var kind = typeof v, i, parts = [];
      if (kind === 'string') { return quote(v); }
      if (kind === 'boolean') { return String(v); }
      if (kind === 'number') { return isFinite(v) ? String(v) : 'null'; }
      if (v instanceof Array) { for (i = 0; i < v.length; i++) { parts.push(stringify(v[i]) || 'null'); } return '[' + parts.join(',') + ']'; }
      if (kind === 'object') { for (i in v) { if (Object.prototype.hasOwnProperty.call(v, i)) { var item = stringify(v[i]); if (item !== undefined) { parts.push(quote(i) + ':' + item); } } } return '{' + parts.join(',') + '}'; }
    }
    function parse(text) {
      text = String(text); var at = 0;
      function fail() { throw Error('Invalid JSON at ' + at); }
      function ws() { while (at < text.length && /\s/.test(text.charAt(at))) { at++; } }
      function str() { var out = ''; at++; while (at < text.length) { var c = text.charAt(at++); if (c === '"') { return out; } if (c === '\\') { var e = text.charAt(at++), map = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }; if (e === 'u') { var hex = text.substr(at, 4); if (!/^[0-9a-fA-F]{4}$/.test(hex)) { fail(); } out += String.fromCharCode(parseInt(hex, 16)); at += 4; } else if (Object.prototype.hasOwnProperty.call(map, e)) { out += map[e]; } else { fail(); } } else { if (c.charCodeAt(0) < 32) { fail(); } out += c; } } fail(); }
      function value() { ws(); var c = text.charAt(at), out, key, m; if (c === '"') { return str(); } if (c === '[') { at++; out = []; ws(); if (text.charAt(at) === ']') { at++; return out; } while (true) { out.push(value()); ws(); c = text.charAt(at++); if (c === ']') { return out; } if (c !== ',') { fail(); } } }
        if (c === '{') { at++; out = {}; ws(); if (text.charAt(at) === '}') { at++; return out; } while (true) { ws(); if (text.charAt(at) !== '"') { fail(); } key = str(); ws(); if (text.charAt(at++) !== ':') { fail(); } out[key] = value(); ws(); c = text.charAt(at++); if (c === '}') { return out; } if (c !== ',') { fail(); } } }
        for (var i = 0; i < 3; i++) { var token = ['true', 'false', 'null'][i]; if (text.substr(at, token.length) === token) { at += token.length; return [true, false, null][i]; } }
        m = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(text.slice(at)); if (!m) { fail(); } at += m[0].length; return Number(m[0]); }
      var result = value(); ws(); if (at !== text.length) { fail(); } return result;
    }
    return { parse: parse, stringify: stringify };
  }());
}
var JSON = $.global.JSON;
var AENuralPremiere = AENuralPremiere || (function () {
  var TICKS_PER_SECOND = 254016000000;

  function ok(message, fields) {
    var parts = ["OK", encodeURIComponent(message || "")];
    var key;
    if (fields) {
      for (key in fields) {
        if (fields.hasOwnProperty(key)) {
          parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(fields[key])));
        }
      }
    }
    return parts.join("|");
  }

  function fail(message) {
    return "ERR|" + encodeURIComponent(message || "Unknown Premiere error.");
  }

  function payload(value) {
    return JSON.parse(decodeURIComponent(String(value || "")));
  }

  function activeSequence(expectedId) {
    var sequence = app.project ? app.project.activeSequence : null;
    if (!sequence) {
      throw new Error("Open a Premiere sequence, then select it again.");
    }
    if (expectedId && String(sequence.sequenceID) !== String(expectedId)) {
      throw new Error("The active sequence changed. Press the sequence button to select it again.");
    }
    return sequence;
  }

  function getActiveSequenceInfo() {
    var sequence;
    try {
      sequence = activeSequence("");
      return ok("Sequence ready.", {
        id: sequence.sequenceID,
        name: sequence.name,
        width: sequence.frameSizeHorizontal,
        height: sequence.frameSizeVertical
      });
    } catch (error) {
      return fail(error.message || error.toString());
    }
  }

  function fileName(path) {
    return String(path || "").replace(/\\/g, "/").split("/").pop();
  }

  function findChildByName(parent, name) {
    var i;
    var child;
    if (!parent || !parent.children) { return null; }
    for (i = 0; i < parent.children.numItems; i++) {
      child = parent.children[i];
      if (String(child.name).toLowerCase() === String(name).toLowerCase()) {
        return child;
      }
    }
    return null;
  }

  function getCaptionBin() {
    var root = app.project.rootItem;
    var bin = findChildByName(root, "AE Nural Captions");
    if (!bin) {
      bin = root.createBin("AE Nural Captions");
    }
    return bin || root;
  }

  function findImportedItem(parent, path, name) {
    var i;
    var child;
    var mediaPath;
    var nested;
    if (!parent || !parent.children) { return null; }
    for (i = 0; i < parent.children.numItems; i++) {
      child = parent.children[i];
      mediaPath = "";
      try { mediaPath = child.getMediaPath ? child.getMediaPath() : ""; } catch (ignore) {}
      if ((mediaPath && String(mediaPath).toLowerCase() === String(path).toLowerCase()) ||
          String(child.name).toLowerCase() === String(name).toLowerCase()) {
        return child;
      }
      if (child.children && child.children.numItems) {
        nested = findImportedItem(child, path, name);
        if (nested) { return nested; }
      }
    }
    return null;
  }

  function createNativeCaptions(encodedPayload) {
    var data;
    var sequence;
    var source;
    var targetBin;
    var imported;
    var projectItem;
    var created;
    try {
      data = payload(encodedPayload);
      sequence = activeSequence(data.sequenceId);
      source = new File(data.srtPath);
      if (!source.exists) {
        throw new Error("The generated SRT file is missing.");
      }
      targetBin = getCaptionBin();
      imported = app.project.importFiles([source.fsName], true, targetBin, false);
      if (!imported) {
        throw new Error("Premiere could not import the generated SRT file.");
      }
      projectItem = findImportedItem(targetBin, source.fsName, fileName(source.fsName));
      if (!projectItem) {
        projectItem = findImportedItem(app.project.rootItem, source.fsName, fileName(source.fsName));
      }
      if (!projectItem) {
        throw new Error("The SRT imported, but its Premiere project item could not be located.");
      }
      if (typeof Sequence !== "undefined" && Sequence.CAPTION_FORMAT_SUBTITLE !== undefined) {
        created = sequence.createCaptionTrack(projectItem, Math.max(0, Number(data.offset) || 0), Sequence.CAPTION_FORMAT_SUBTITLE);
      } else {
        created = sequence.createCaptionTrack(projectItem, Math.max(0, Number(data.offset) || 0));
      }
      if (!created) {
        throw new Error("Premiere did not create the caption track.");
      }
      return ok("Native caption track created. Apply a Premiere Track Style whenever you need a different clean look.", { count: 1 });
    } catch (error) {
      return fail(error.message || error.toString());
    }
  }

  function collectionLength(collection) {
    if (!collection) { return 0; }
    if (collection.numItems !== undefined) { return Number(collection.numItems) || 0; }
    if (collection.length !== undefined) { return Number(collection.length) || 0; }
    return 0;
  }

  function lower(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  }

  function matches(name, aliases) {
    var normalized = lower(name);
    var i;
    for (i = 0; i < aliases.length; i++) {
      if (normalized.indexOf(aliases[i]) >= 0) { return true; }
    }
    return false;
  }

  function setTextValue(property, text) {
    var current;
    var parsed;
    try {
      current = property.getValue();
      if (typeof current === "string" && current.charAt(0) === "{") {
        try {
          parsed = JSON.parse(current);
          if (parsed.textEditValue !== undefined) {
            parsed.textEditValue = text;
            property.setValue(JSON.stringify(parsed), 0);
            return true;
          }
        } catch (ignore) {}
      }
      property.setValue(text, 0);
      return true;
    } catch (error) {
      return false;
    }
  }

  function setColor(property, color) {
    try {
      property.setColorValue(255, color[0], color[1], color[2], 0);
      return true;
    } catch (error) {
      return false;
    }
  }

  function setMogrtControls(trackItem, caption, data) {
    var component = trackItem.getMGTComponent();
    var properties;
    var length;
    var i;
    var property;
    var name;
    var textSet = false;
    if (!component || !component.properties) {
      return { textSet: false, timingSet: false };
    }
    properties = component.properties;
    length = collectionLength(properties);
    var timingSet = false;
    for (i = 0; i < length; i++) {
      property = properties[i];
      name = property.displayName || "";
      if (matches(name, ["word timing", "timing json", "timing data"])) {
        timingSet = setTextValue(property, caption.wordTiming || "[]") || timingSet;
      } else if (matches(name, ["highlight mode", "highlight style"])) {
        try { if (!data.preserveTemplate) property.setValue(Number(data.highlightMode) || 0, 0); } catch (ignoreMode) {}
      } else if (matches(name, ["accent color", "highlight color", "active color"])) {
        if (!data.preserveTemplate) setColor(property, data.accentColor || [244, 122, 29]);
      } else if (matches(name, ["box color", "background color"])) {
        if (!data.preserveTemplate) setColor(property, data.accentColor || [244, 122, 29]);
      } else if (!textSet && matches(name, ["caption text", "source text", "headline", "text"])) {
        textSet = setTextValue(property, caption.text);
      }
    }
    return { textSet: textSet, timingSet: timingSet };
  }

  function createDynamicCaptions(encodedPayload) {
    var data;
    var sequence;
    var template;
    var captions;
    var i;
    var caption;
    var trackItem;
    var endTime;
    var controls;
    var missingText = 0;
    var missingTiming = 0;
    try {
      data = payload(encodedPayload);
      sequence = activeSequence(data.sequenceId);
      template = new File(data.mogrtPath);
      if (!template.exists || !/\.mogrt$/i.test(template.fsName)) {
        throw new Error("Choose a valid .mogrt file first.");
      }
      captions = data.captions || [];
      if (!captions.length) {
        throw new Error("There are no captions to create.");
      }
      for (i = 0; i < captions.length; i++) {
        caption = captions[i];
        trackItem = sequence.importMGT(
          template.fsName,
          String(Math.round(Math.max(0, Number(caption.start) || 0) * TICKS_PER_SECOND)),
          Math.max(0, Number(data.videoTrack) || 0),
          0
        );
        if (!trackItem) {
          throw new Error("MOGRT insertion stopped at caption " + (i + 1) + ".");
        }
        endTime = new Time();
        endTime.seconds = Math.max(Number(caption.start) + 0.1, Number(caption.end) || 0);
        trackItem.end = endTime;
        trackItem.name = "AE Nural " + (i + 1);
        controls = setMogrtControls(trackItem, caption, data);
        if (!controls.textSet) { missingText++; }
        if (caption.wordTiming && caption.wordTiming !== "[]" && !controls.timingSet) { missingTiming++; }
      }
      if (missingText) {
        return ok(captions.length + " MOGRT clips created, but the template has no exposed Caption Text control.", {
          count: captions.length,
          warning: "missingText"
        });
      }
      if (missingTiming) {
        return ok(captions.length + " MOGRT clips created. Text is set; this template does not expose Word Timing JSON, so karaoke timing stays template-defined.", {
          count: captions.length,
          warning: "missingTiming"
        });
      }
      return ok(captions.length + " dynamic caption clips created with no per-word timeline duplicates.", { count: captions.length });
    } catch (error) {
      return fail(error.message || error.toString());
    }
  }

  return {
    getActiveSequenceInfo: getActiveSequenceInfo,
    createNativeCaptions: createNativeCaptions,
    createDynamicCaptions: createDynamicCaptions
  };
}());
/* Independent transparent-overlay integration. */
AENuralPremiere.overlayInfo = function () {
 try {var s=app.project.activeSequence;if(!s)throw Error('Open a sequence.');var settings=s.getSettings();return 'OK|'+encodeURIComponent(JSON.stringify({id:String(s.sequenceID),width:s.frameSizeHorizontal,height:s.frameSizeVertical,fps:1/settings.videoFrameRate.seconds,projectPath:app.project.path}));}catch(e){return 'ERR|'+encodeURIComponent(String(e));}
};
AENuralPremiere.importOverlay = function (encoded) {
 try {
 var d=JSON.parse(decodeURIComponent(encoded)),s=app.project.activeSequence;
 if(!s||String(s.sequenceID)!==d.sequenceId)throw Error('Sequence changed. Select it again.');
 var f=new File(d.path);if(!f.exists)throw Error('Rendered overlay is missing.');
 var start=Number(d.offset)||0,end=start+Number(d.duration),track=null;
 if(!(end>start))throw Error('Invalid caption range.');
 for(var i=1;i<s.videoTracks.numTracks;i++){var t=s.videoTracks[i],free=true;if(typeof t.isLocked!=='function'||t.isLocked())continue;for(var j=0;j<t.clips.numItems;j++){var c=t.clips[j];if(c.start.seconds<end&&c.end.seconds>start){free=false;break;}}if(free){track=t;break;}}
 if(!track)throw Error('Add an empty, unlocked video track above V1, then retry.');
 if(!app.project.importFiles([f.fsName],true,app.project.rootItem,false))throw Error('Media import failed.');
 function find(bin){for(var k=0;k<bin.children.numItems;k++){var item=bin.children[k];if(item.type===ProjectItemType.BIN){var nested=find(item);if(nested)return nested;}else{try{if(new File(item.getMediaPath()).fsName===f.fsName)return item;}catch(ignore){}}}return null;}
 var imported=find(app.project.rootItem);if(!imported)throw Error('Could not locate imported media.');
 var at=new Time();at.seconds=start;track.overwriteClip(imported,at.ticks);
 return 'OK|'+encodeURIComponent('Transparent caption overlay added to the sequence.');
 }catch(e){return 'ERR|'+encodeURIComponent(String(e));}
};

AENuralPremiere.timelineSource = function(){
 try{var s=app.project.activeSequence;if(!s)throw Error('Open a Premiere sequence first.');var tracks=[],parts=[String(s.sequenceID)];
 for(var i=0;i<s.audioTracks.numTracks;i++){var t=s.audioTracks[i];if(t.clips.numItems)tracks.push({index:i,name:t.name||('Audio '+(i+1)),clips:t.clips.numItems});for(var j=0;j<t.clips.numItems;j++){var c=t.clips[j];parts.push([i,c.nodeId,c.start.ticks,c.end.ticks,c.inPoint.ticks,c.disabled].join(':'));}}
 var overlayRaw=AENuralPremiere.overlayInfo();if(overlayRaw.indexOf('OK|')!==0)throw Error(overlayRaw.indexOf('ERR|')===0?decodeURIComponent(overlayRaw.slice(4)):'Could not read sequence info.');
 var info=JSON.parse(decodeURIComponent(overlayRaw.slice(3)));info.tracks=tracks;info.signature=parts.join('|');return 'OK|'+encodeURIComponent(JSON.stringify(info));
 }catch(e){return 'ERR|'+encodeURIComponent(e.message||String(e));}
};
AENuralPremiere.exportTrack = function(encoded){
 var saved=[];
 try{var d=JSON.parse(decodeURIComponent(encoded)),s=app.project.activeSequence;
 if(!s||String(s.sequenceID)!==d.sequenceId)throw Error('The sequence changed. Refresh audio tracks.');
 var sourceRaw=AENuralPremiere.timelineSource();if(sourceRaw.indexOf('OK|')!==0)throw Error(sourceRaw.indexOf('ERR|')===0?decodeURIComponent(sourceRaw.slice(4)):'Could not read the active timeline.');
 if(d.signature!==JSON.parse(decodeURIComponent(sourceRaw.slice(3))).signature)throw Error('The timeline changed. Refresh audio tracks.');
 var idx=Number(d.track);if(idx<0||idx>=s.audioTracks.numTracks||!s.audioTracks[idx].clips.numItems)throw Error('The selected track has no audio.');
 var preset=new File(d.preset);if(!preset.exists)throw Error('Audio export component is missing. Reinstall the extension.');
 var file=new File(Folder.temp.fsName+'/aenural-audio-'+new Date().getTime()+'.wav');
 for(var i=0;i<s.audioTracks.numTracks;i++){var t=s.audioTracks[i];for(var j=0;j<t.clips.numItems;j++){var c=t.clips[j];saved.push({clip:c,disabled:c.disabled});if(i!==idx)c.disabled=true;}}
 var result=s.exportAsMediaDirect(file.fsName,preset.fsName,0);
 if(!file.exists||file.length<44)throw Error('Premiere could not export this audio track. Check that it is audible.');
 return 'OK|'+encodeURIComponent(JSON.stringify({file:file.fsName,offset:0}));
 }catch(e){return 'ERR|'+encodeURIComponent(String(e));}finally{for(var k=0;k<saved.length;k++){try{saved[k].clip.disabled=saved[k].disabled;}catch(ignore){}}}
};


// User-owned MOGRTs reuse the existing importer, with an empty-track safety check.
AENuralPremiere.createCustomMogrt = function(encoded) {
 try {
  var d=JSON.parse(decodeURIComponent(encoded)),seq=app.project.activeSequence;
  if(!seq||String(seq.sequenceID)!==d.sequenceId)throw Error('Sequence changed. Generate captions again.');
  var current=AENuralPremiere.timelineSource();
  if(current.indexOf('OK|')!==0||JSON.parse(decodeURIComponent(current.split('|')[1])).signature!==d.signature)throw Error('Timeline changed. Generate captions again.');
  var track=-1;
  for(var i=1;i<seq.videoTracks.numTracks;i++){var t=seq.videoTracks[i];if(typeof t.isLocked==='function'&&!t.isLocked()&&t.clips.numItems===0){track=i;break;}}
  if(track<0)throw Error('Add an empty, unlocked video track above V1 for your MOGRT captions.');
  d.videoTrack=track;d.preserveTemplate=true;
  return AENuralPremiere.createDynamicCaptions(encodeURIComponent(JSON.stringify(d)));
 } catch(e){return 'ERR|'+encodeURIComponent(e.message||String(e));}
};
