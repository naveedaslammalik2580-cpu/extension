using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Web.Script.Serialization;
class ProgressState { public string message { get; set; } }
sealed class SetupProgressBar : Control {
 int value;
 ProgressBarStyle style;
 public int Value {
  get { return value; }
  set { this.value=value; Invalidate(); }
 }
 public ProgressBarStyle Style {
  get { return style; }
  set { style=value; Invalidate(); }
 }

 public SetupProgressBar() { DoubleBuffered=true; }

 protected override void OnPaint(PaintEventArgs e) {
  using(var track=new SolidBrush(Color.FromArgb(55,59,62)))
   e.Graphics.FillRectangle(track,ClientRectangle);
  using(var fill=new SolidBrush(Color.FromArgb(163,255,89))) {
   if(style==ProgressBarStyle.Marquee) {
    int width=Math.Max(1,Width/4);
    int position=(int)((Environment.TickCount & int.MaxValue)/8 % (Width+width))-width;
    e.Graphics.FillRectangle(fill,position,0,width,Height);
   } else {
    e.Graphics.FillRectangle(fill,0,0,Width*value/100,Height);
   }
  }
 }
}
class Setup : Form {
 Label status,phase,consent; Button install; SetupProgressBar progress; Timer timer; Process worker;
 bool existingInstallation,needsPermission;
 static readonly Color Surface=Color.FromArgb(25,27,29);
 static readonly Color Muted=Color.FromArgb(177,182,186);
 static readonly Color Accent=Color.FromArgb(163,255,89);

 Label AddLabel(string text,int x,int y,int width,int height,Color color,Font font=null) {
  var label=new Label {Text=text,Left=x,Top=y,Width=width,Height=height,ForeColor=color,Font=font??Font};
  Controls.Add(label);
  return label;
 }

 Setup(bool preview=false) {
  using(var iconStream=Assembly.GetExecutingAssembly().GetManifestResourceStream("captions.ico")) {
   Icon=new Icon(iconStream);
  }
  Text="AE Nural Premiere 0.6.10 Setup";
  ClientSize=new Size(592,386);
  StartPosition=FormStartPosition.CenterScreen;
  FormBorderStyle=FormBorderStyle.FixedDialog;
  MaximizeBox=false;
  BackColor=Surface;
  ForeColor=Color.White;
  Font=new Font("Segoe UI",10);
  AutoScaleMode=AutoScaleMode.Dpi;

  using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("brand-logo.png"))
  using(var logo=Image.FromStream(stream)) {
   Controls.Add(new PictureBox {Image=new Bitmap(logo),Left=28,Top=21,Width=168,Height=46,SizeMode=PictureBoxSizeMode.Zoom});
  }
  AddLabel("v0.6.10",470,32,94,22,Muted).TextAlign=ContentAlignment.MiddleRight;
  AddLabel("Install AE Nural for Premiere Pro",30,82,532,36,Color.White,new Font("Segoe UI Semibold",19));
  AddLabel("Close Premiere Pro and keep your internet connection on during setup.",30,124,532,42,Muted);

  needsPermission=RequiresExtensionPermission();
  consent=AddLabel("Allow Premiere Pro to load unsigned extensions for this Windows user.",
   30,180,532,34,Muted);
  consent.Visible=needsPermission;
  Controls.Add(new Panel{Left=30,Top=230,Width=532,Height=1,BackColor=Color.FromArgb(66,70,73)});

  phase=AddLabel("Ready to install",30,247,532,25,Accent,new Font("Segoe UI Semibold",11));
  status=AddLabel("AE Nural will be ready to open in Premiere after setup finishes.",30,278,532,43,Color.White);
  progress=new SetupProgressBar {Left=30,Top=319,Width=532,Height=12,Style=ProgressBarStyle.Continuous};
  Controls.Add(progress);
  install=new Button {
   Text="Install",Left=410,Top=347,Width=152,Height=36,
   BackColor=Accent,ForeColor=Color.Black,FlatStyle=FlatStyle.Flat,Font=new Font("Segoe UI Semibold",10)
  };
  install.FlatAppearance.BorderSize=0;
  Controls.Add(install);
  install.Click+=Begin;
  AcceptButton=install;
  ShowInstalledVersion();
  if(install.Enabled&&needsPermission)install.Text="Allow and install";
  if(!preview&&!existingInstallation&&!needsPermission)Shown+=(sender,args)=>Begin(sender,args);
  FormClosing+=(sender,args)=>{
   if(worker!=null&&!worker.HasExited) {
    args.Cancel=true;
    MessageBox.Show(this,"Please keep setup open until installation finishes.", "AE Nural Setup");
   }
  };
 }
 static bool RequiresExtensionPermission() {
  try {
   for(int version=9;version<=14;version++){
    using(var key=Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Adobe\CSXS."+version)) {
     if(key==null||!String.Equals(Convert.ToString(key.GetValue("PlayerDebugMode")),"1"))return true;
    }
   }
   return false;
  } catch(System.Security.SecurityException) { return true; }
  catch(UnauthorizedAccessException) { return true; }
 }
 void ShowInstalledVersion() {
  string path=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
   "Adobe","CEP","extensions","com.aenural.captions.premiere");
  if(!Directory.Exists(path))return;
  existingInstallation=true;
  try {
   if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0) {
    phase.Text="AE Nural is already linked";
    status.Text="Reopen the AE Nural panel in Premiere to load the latest changes.";
    install.Enabled=false;
    return;
   }
   string manifest=Path.Combine(path,"CSXS","manifest.xml");
   Version installed=null;
   if(File.Exists(manifest)) {
    var match=System.Text.RegularExpressions.Regex.Match(File.ReadAllText(manifest),
     "ExtensionBundleVersion=\"([0-9]+\\.[0-9]+\\.[0-9]+)\"");
    if(match.Success)Version.TryParse(match.Groups[1].Value,out installed);
   }
   var release=Version.Parse(ReleaseVersion);
   if(installed!=null&&installed>release) {
    phase.Text="AE Nural "+installed+" is already installed";
    status.Text="That version is newer than this setup.";
    install.Enabled=false;
    return;
   }
   phase.Text=installed==null?"Existing installation found":"AE Nural "+installed+" is installed";
   install.Text=installed!=null&&installed<release?"Update":"Repair";
   status.Text="Setup will back up the existing extension and reuse available components.";
  } catch(IOException error) {
   SaveDiagnostics(error.ToString());
  } catch(UnauthorizedAccessException error) {
   SaveDiagnostics(error.ToString());
  }
 }
 static void Extract(string name, string target) {
  using(var source=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
  using(var output=File.Create(target))source.CopyTo(output);
 }

 static void SaveDiagnostics(string message) {
  try {
   string logs=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"AENural","Logs");
   Directory.CreateDirectory(logs);
   File.AppendAllText(Path.Combine(logs,"setup-diagnostics.log"),message+Environment.NewLine);
  } catch(IOException) {} catch(UnauthorizedAccessException) {}
 }

 void ShowFailure(string message) {
  phase.Text="Installation stopped";
  status.Text=message;
  progress.Visible=false;
  install.Text=needsPermission?"Allow and retry":"Retry";
  install.Enabled=true;
 }

 void Begin(object sender, EventArgs args) {
  if(Process.GetProcessesByName("Adobe Premiere Pro").Length>0) {
   ShowFailure("Close Premiere Pro, then try again.");
   return;
  }
  install.Enabled=false;
  install.Text="Installing";
  phase.Text="Installing AE Nural";
  status.Text="Keep this window open until setup is complete.";
  progress.Style=ProgressBarStyle.Marquee;
  progress.Visible=true;
  Refresh();
  try {
   string stage=Path.Combine(Path.GetTempPath(),"AENural-"+Guid.NewGuid().ToString("N"));
   Directory.CreateDirectory(stage);
   string payload=Path.Combine(stage,"payload.zip"),script=Path.Combine(stage,"install.ps1"),report=Path.Combine(stage,"status.json");
   Extract("payload.zip",payload);
   Extract("install.ps1",script);
   string powershell=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
   string argsLine="-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \""+script+"\" -Payload \""+payload+"\" -StatusFile \""+report+"\"";
   worker=Process.Start(new ProcessStartInfo(powershell,argsLine) {
    UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true
   });
   worker.ErrorDataReceived+=(process,line)=>{if(line.Data!=null)SaveDiagnostics(line.Data);};
   worker.BeginErrorReadLine();
   timer=new Timer{Interval=100};
   timer.Tick+=(tick,eventArgs)=>{
    progress.Invalidate();
    if(!worker.HasExited)return;
    worker.WaitForExit();
    timer.Stop();
    if(worker.ExitCode==0) {
     phase.Text="Installation complete";
     status.Text="Open Premiere Pro, then choose Window > Extensions > AE Nural.";
     progress.Style=ProgressBarStyle.Continuous;
     progress.Value=100;
     install.Text="Finish";
     install.Enabled=true;
     install.Click-=Begin;
     install.Click+=(button,click)=>Close();
    } else {
     SaveDiagnostics("Setup exited with code "+worker.ExitCode+".");
     ShowFailure(worker.ExitCode==11
      ?"Setup stopped. Your previous AE Nural installation was restored."
      :"Check your connection, close Premiere Pro, and try again.");
    }
   };
   timer.Start();
  } catch(Exception error) {
   SaveDiagnostics(error.ToString());
   ShowFailure("Setup could not start. Close Premiere Pro and try again.");
  }
 }
 static void WriteUpdateState(string file, string phase, string message) {
  var json=new JavaScriptSerializer().Serialize(new {phase=phase,message=message});
  var temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
  File.WriteAllText(temp,json);
  if(File.Exists(file))File.Replace(temp,file,null);
  else File.Move(temp,file);
 }

 static int RunBackgroundUpdate() {
  string directory=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"AENural","PremiereCaptions","updates");
  Directory.CreateDirectory(directory);
  string result=Path.Combine(directory,"update-result.json");
  using(var gate=new System.Threading.Mutex(false,@"Local\AENuralPremiereBackgroundUpdate")) {
   bool acquired;
   try { acquired=gate.WaitOne(0); }
   catch(System.Threading.AbandonedMutexException) { acquired=true; }
   if(!acquired)return 2;
   try {
    WriteUpdateState(result,"waiting","Update queued. Close Premiere to apply it.");
    var deadline=DateTime.UtcNow.AddMinutes(15);
    while(Process.GetProcessesByName("Adobe Premiere Pro").Length>0) {
     if(DateTime.UtcNow>=deadline)throw new TimeoutException("Update expired while waiting for Premiere to close. Try again.");
     System.Threading.Thread.Sleep(1000);
    }
    WriteUpdateState(result,"installing","Installing the update. Wait before reopening Premiere.");
    string stage=Path.Combine(Path.GetTempPath(),"AENural-Update-"+Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(stage);
    string payload=Path.Combine(stage,"payload.zip"),script=Path.Combine(stage,"install.ps1"),statusFile=Path.Combine(stage,"status.json");
    Extract("payload.zip",payload);
    Extract("install.ps1",script);
    string powershell=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
    string arguments="-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \""+script+"\" -Payload \""+payload+"\" -StatusFile \""+statusFile+"\"";
    using(var process=Process.Start(new ProcessStartInfo(powershell,arguments){UseShellExecute=false,CreateNoWindow=true})) {
     process.WaitForExit();
     if(process.ExitCode!=0) {
      string detail="Update failed. See the setup logs in %LOCALAPPDATA%\\AENural\\Logs.";
      if(File.Exists(statusFile)) {
       var state=new JavaScriptSerializer().Deserialize<ProgressState>(File.ReadAllText(statusFile));
       if(state!=null&&!String.IsNullOrEmpty(state.message))detail=state.message;
      }
      throw new InvalidOperationException(detail);
     }
    }
    WriteUpdateState(result,"complete","Update installed. Version "+ReleaseVersion+".");
    return 0;
   } catch(Exception error) {
    SaveDiagnostics(error.ToString());
    WriteUpdateState(result,"failed","AE Nural could not finish updating. Close Premiere Pro and try again.");
    return 1;
   } finally { gate.ReleaseMutex(); }
  }
 }

 const string ReleaseVersion="0.6.10";
 [STAThread]static int Main(string[] args){if(args.Length==1&&args[0]=="--background-update")return RunBackgroundUpdate();Application.EnableVisualStyles();if(args.Length>0&&args[0]=="--verify"){using(var source=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))using(var zip=new ZipArchive(source,ZipArchiveMode.Read)){return zip.GetEntry("AENural_Premiere_0.6.10/index.html")==null || zip.GetEntry("AENural_Premiere_0.6.10/presets/audio.wav.epr")==null?2:0;}}
#if SETUP_PREVIEW
 if(args.Length==2&&args[0]=="--preview") {
  using(var form=new Setup(true)) {
   form.phase.Text="Installing AE Nural";
   form.status.Text="Keep this window open until setup is complete.";
   form.progress.Style=ProgressBarStyle.Marquee;
   form.install.Text="Installing";
   form.install.Enabled=false;
   form.ShowInTaskbar=false;
   form.StartPosition=FormStartPosition.Manual;
   form.Location=new Point(-20000,-20000);
   form.Show();
   Application.DoEvents();
   using(var bmp=new Bitmap(form.Width,form.Height)) {
    form.DrawToBitmap(bmp,new Rectangle(0,0,bmp.Width,bmp.Height));
    bmp.Save(args[1]);
   }
  }
  return 0;
 }
#endif
 Application.Run(new Setup());return 0;}
}


