using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Windows.Forms;

class TrialUpdater {
  static string Hash(string file) {
    using(var s=File.OpenRead(file))
    using(var h=SHA256.Create())
      return BitConverter.ToString(h.ComputeHash(s)).Replace("-","").ToLowerInvariant();
  }
  [STAThread]
  static int Main(string[] args) {
    try {
      if(args.Length!=3) return 2;
      string resources=Directory.GetParent(AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\')).FullName;
      string root=Directory.GetParent(resources).FullName;
      string target=Path.Combine(resources,"app.asar");
      string next=Path.Combine(resources,"pending-"+args[2]+".asar");
      string backup=Path.Combine(resources,"previous-trial.asar");
      if(args[2].Length!=64 || !System.Text.RegularExpressions.Regex.IsMatch(args[2],"^[0-9a-f]+$"))return 2;
      string exe=Path.Combine(root,"KeepTheFireLauncher-1.7.14-Test.exe");
      if(!File.Exists(exe))return 3;
      try {
        using(var parent=Process.GetProcessById(Int32.Parse(args[0]))) {
          try {
            if(!parent.HasExited && !String.Equals(parent.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase))return 4;
          } catch(InvalidOperationException) { if(!parent.HasExited)throw; }
            catch(System.ComponentModel.Win32Exception) { if(!parent.HasExited)throw; }
          if(!parent.WaitForExit(30000))throw new IOException("启动器没有正常退出");
        }
      } catch(ArgumentException) { /* parent already exited */ }
      if(Hash(target)!=args[1] || Hash(next)!=args[2])throw new IOException("文件已改变，停止替换");
      for(int tries=0;;tries++) {
        try { File.Replace(next,target,backup); break; }
        catch(IOException ex) {
          int error=System.Runtime.InteropServices.Marshal.GetHRForException(ex)&65535;
          if((error!=32 && error!=33) || tries>=15)throw;
          System.Threading.Thread.Sleep(200);
          if(Hash(target)!=args[1] || Hash(next)!=args[2])throw;
        }
      }
      try {
        if(Hash(target)!=args[2])throw new IOException("写入校验失败");
        Process.Start(new ProcessStartInfo(exe){WorkingDirectory=root,UseShellExecute=false});
      } catch {
        File.Replace(backup,target,null);
        throw;
      }
      return 0;
    }catch(Exception e){
      if(Environment.GetEnvironmentVariable("KTF_INSTALL_PROBE")=="1"){
        File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"report.txt"),e.ToString());
        return 1;
      }
      MessageBox.Show(e.Message,"续火测试版更新失败",MessageBoxButtons.OK,MessageBoxIcon.Error);
      return 1;
    }
  }
}
