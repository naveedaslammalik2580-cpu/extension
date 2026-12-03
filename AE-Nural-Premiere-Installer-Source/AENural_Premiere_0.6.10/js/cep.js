(function () {
  "use strict";

  function normalizePath(value) {
    var path = String(value || "");
    try { path = decodeURI(path); } catch (error) {}
    return path.replace(/^file:\/+/, "");
  }

  function Bridge() {
    this.isCep = typeof window.__adobe_cep__ !== "undefined";
  }

  Bridge.prototype.evalScript = function (script, callback) {
    if (!this.isCep) {
      if (callback) {
        callback("ERR|Open%20the%20panel%20inside%20Premiere%20Pro%20for%20this%20action.");
      }
      return;
    }
    window.__adobe_cep__.evalScript(script, callback || function () {});
  };

  Bridge.prototype.getExtensionPath = function () {
    return this.isCep ? normalizePath(window.__adobe_cep__.getSystemPath("extension")) : "";
  };

  Bridge.prototype.chooseFile = function (title, extensions) {
    var result;
    if (!window.cep || !window.cep.fs) { return null; }
    result = window.cep.fs.showOpenDialogEx(false, false, title, "", extensions);
    return result && result.err === 0 && result.data && result.data.length ? result.data[0] : null;
  };

  Bridge.prototype.chooseMedia = function () {
    return this.chooseFile("Choose audio or video", [
      "wav", "mp3", "m4a", "aac", "flac", "ogg", "wma",
      "mp4", "mov", "m4v", "avi", "mxf", "webm", "mkv", "mts", "m2ts"
    ]);
  };

  Bridge.prototype.chooseCaptionFile = function () {
    return this.chooseFile("Import captions", ["srt", "vtt", "aencap", "json"]);
  };

  Bridge.prototype.chooseMogrt = function () {
    return this.chooseFile("Choose AE Nural Motion Graphics Template", ["mogrt"]);
  };

  Bridge.prototype.readFile = function (path) {
    var result = window.cep && window.cep.fs ? window.cep.fs.readFile(path) : null;
    return result && result.err === 0 ? result.data : null;
  };

  Bridge.prototype.writeDialogFile = function (content, ext) {
    ext = ext || "srt";
    var result;
    var path;
    if (!window.cep || !window.cep.fs) { return null; }
    result = window.cep.fs.showSaveDialogEx("Export captions", "captions." + ext, [ext]);
    path = result && result.err === 0 ? result.data : null;
    if (!path) { return null; }
    if (path.toLowerCase().slice(-(ext.length + 1)) !== "." + ext) { path += "." + ext; }
    result = window.cep.fs.writeFile(path, content);
    return result && result.err === 0 ? path : null;
  };

  Bridge.prototype.writeTempSrt = function (content) {
    var fs;
    var path;
    var target;
    if (typeof require !== "function") { return null; }
    try {
      fs = require("fs");
      path = require("path");
      target = path.join(require("os").tmpdir(), "AE-Nural-Captions-" + Date.now() + ".srt");
      fs.writeFileSync(target, content, "utf8");
      return target;
    } catch (error) {
      return null;
    }
  };

  Bridge.prototype.startEngine = function () {
    var childProcess;
    var path;
    var fs;
    var candidates;
    var launcher;
    var i;
    if (typeof require !== "function") {
      return { ok: false, message: "Engine launcher is available in the installed panel." };
    }
    try {
      childProcess = require("child_process");
      path = require("path");
      fs = require("fs");
      candidates = [
        path.join(this.getExtensionPath(), "runtime", "start-server.bat")
      ];
      for (i = 0; i < candidates.length; i++) {
        if (fs.existsSync(candidates[i])) { launcher = candidates[i]; break; }
      }
      if (!launcher) {
        return { ok: false, message: "Install the AE Nural Captions engine package first." };
      }
      var python = path.join(path.dirname(launcher), ".venv", "Scripts", "pythonw.exe");
      if (!fs.existsSync(python)) return {ok:false,message:"Run AE Nural Setup again, then reopen Premiere."};
      var child = childProcess.spawn(python, [path.join(path.dirname(launcher), "server.py")], {
        cwd: path.dirname(launcher),
        detached: true,
        windowsHide: true,
        stdio: "ignore"
      });
      child.on("error", function () {});
      child.unref();
      return { ok: true, message: "Starting Premiere engine..." };
    } catch (error) {
      return { ok: false, message: "Could not start engine: " + error.message };
    }
  };

  Bridge.prototype.loadHostScript = function (callback) {
    var extensionPath = this.getExtensionPath();
    var scriptPath;
    if (!extensionPath) { if (callback) { callback(false); } return; }
    scriptPath = (extensionPath.replace(/\\/g, "/") + "/jsx/host.jsx").replace(/"/g, '\\"');
    this.evalScript(
      '(function(){try{$.evalFile("' + scriptPath + '");return "OK";}catch(e){return "ERR|"+encodeURIComponent(e.toString());}}())',
      function (value) { if (callback) { callback(value === "OK", value); } }
    );
  };

  window.AENuralPremiereBridge = Bridge;
})();
