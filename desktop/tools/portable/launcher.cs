// 单文件版的启动器。程序本体是接在这个 exe 后面的 zip，第一次打开解到本机，以后直接启动。
// 用系统自带的 csc 编译，只能写 C# 5。@BUILD@ 由 build.py 换成内容摘要，内容变了就解到新目录。
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Threading;
using System.Windows.Forms;

static class Launcher {
  const string Build = "@BUILD@", Exe = "Aquarium.exe", Title = "水族箱";
  static readonly string Self = Application.ExecutablePath;
  static long done; static long total = 1; static int next = -1; static volatile bool stop; static Exception fault;

  static string Home(){
    string root = Environment.GetEnvironmentVariable("AQ_PORTABLE_DIR");
    if(string.IsNullOrEmpty(root)) root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AquariumPortable");
    return Path.GetFullPath(Path.Combine(root, Build));
  }

  [STAThread]
  static int Main(string[] args){
    Application.EnableVisualStyles();
    string home = Home(), ready = Path.Combine(home, ".ready");
    try {
      // 连点两下时，后一个等前一个解完
      using(var gate = new Mutex(false, "AquariumPortable-"+Build)){
        try { gate.WaitOne(); } catch(AbandonedMutexException){ }
        try {
          if(!File.Exists(ready) || !File.Exists(Path.Combine(home, Exe))){
            if(!Unpack(home)) return 2;
            File.WriteAllText(ready, Build);
          }
        } finally { gate.ReleaseMutex(); }
      }
      var info = new ProcessStartInfo(Path.Combine(home, Exe), Tail()){ UseShellExecute = false, WorkingDirectory = home };
      info.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
      using(var app = Process.Start(info)){
        if(args.Length==0) return 0;
        app.WaitForExit(); return app.ExitCode;      // 带参数启动是调试用的，把结果传回去
      }
    } catch(Exception e){
      MessageBox.Show("没能打开水族箱。\n\n"+e.Message+"\n\n解压位置："+home, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
      return 1;
    }
  }

  /// 原样取出自己后面的参数，不重新加引号
  static string Tail(){
    string s = Environment.CommandLine; int i = s.StartsWith("\"") ? s.IndexOf('"', 1)+1 : s.IndexOf(' ');
    return i<=0 ? "" : s.Substring(i).Trim();
  }

  static ZipArchive Open(){ return new ZipArchive(new FileStream(Self, FileMode.Open, FileAccess.Read, FileShare.Read, 1<<16), ZipArchiveMode.Read); }

  static bool Unpack(string home){
    List<string> names;
    using(var zip = Open()){
      total = Math.Max(1, zip.Entries.Sum(e=>e.Length));
      names = zip.Entries.OrderByDescending(e=>e.Length).Select(e=>e.FullName).ToList();
    }
    long free = new DriveInfo(Path.GetPathRoot(home)).AvailableFreeSpace;
    if(free<total+(200L<<20)) throw new IOException(string.Format("磁盘空间不够：需要 {0:0.0} GB，只剩 {1:0.0} GB。", (total+(200L<<20))/1073741824.0, free/1073741824.0));
    Directory.CreateDirectory(home);
    var crew = Enumerable.Range(0, Math.Max(2, Math.Min(6, Environment.ProcessorCount/2))).Select(i=>new Thread(()=>Work(home, names)){ IsBackground = true }).ToList();
    using(var form = Window()){
      var bar = (ProgressBar)form.Controls["bar"]; var timer = new System.Windows.Forms.Timer { Interval = 100 };
      timer.Tick += (s, e) => { bar.Value = (int)Math.Min(1000, Interlocked.Read(ref done)*1000/total); if(crew.All(t=>!t.IsAlive)){ timer.Stop(); form.Close(); } };
      form.FormClosing += (s, e) => { if(crew.Any(t=>t.IsAlive)) stop = true; };
      form.Shown += (s, e) => { foreach(var t in crew) t.Start(); timer.Start(); };
      Application.Run(form);
    }
    foreach(var t in crew) t.Join();
    if(fault!=null) throw fault;
    return !stop;                                    // 中途关窗口：不写 .ready，下次重新解
  }

  static void Work(string home, List<string> names){
    try {
      var buf = new byte[1<<18]; string root = home.TrimEnd('\\')+"\\";
      using(var zip = Open()) for(int i; !stop && (i = Interlocked.Increment(ref next))<names.Count;){
        string to = Path.GetFullPath(Path.Combine(home, names[i].Replace('/', '\\')));
        if(!to.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new IOException("压缩内容不对："+names[i]);
        Directory.CreateDirectory(Path.GetDirectoryName(to));
        using(var src = zip.GetEntry(names[i]).Open()) using(var dst = new FileStream(to, FileMode.Create, FileAccess.Write, FileShare.None, 1<<16))
          for(int n; !stop && (n = src.Read(buf, 0, buf.Length))>0;){ dst.Write(buf, 0, n); Interlocked.Add(ref done, n); }
      }
    } catch(Exception e){ Interlocked.CompareExchange(ref fault, e, null); stop = true; }
  }

  static Form Window(){
    float k; using(var g = Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX/96;      // 字号随系统缩放，尺寸要自己跟上
    Func<int, int> px = n => (int)(n*k);
    var f = new Form { Text = Title, AutoScaleMode = AutoScaleMode.None, FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, StartPosition = FormStartPosition.CenterScreen, Font = new Font("Microsoft YaHei UI", 10f), ClientSize = new Size(px(420), px(110)), Icon = Icon.ExtractAssociatedIcon(Self) };
    f.Controls.Add(new Label { Text = "第一次打开，正在准备，以后会直接进。", AutoSize = true, Location = new Point(px(21), px(22)) });
    f.Controls.Add(new ProgressBar { Name = "bar", Maximum = 1000, Location = new Point(px(24), px(60)), Size = new Size(px(372), px(18)) });
    return f;
  }
}
