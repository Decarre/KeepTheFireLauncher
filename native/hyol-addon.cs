using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

class HyolAddon {
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hwnd,int cmd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    const string Product="hyolhelper-desktop";
    static string VersionOf(string file) {
        if(!File.Exists(file)) return "";
        var v=FileVersionInfo.GetVersionInfo(file);
        if(v.ProductName!=Product || v.CompanyName!="星空（XK）" ||
           !System.Text.RegularExpressions.Regex.IsMatch(v.ProductVersion??"", @"^\d+\.\d+\.\d+(\.\d+)?$")) throw new Exception();
        return v.ProductVersion;
    }
    static object Act(string[] args) {
        string file=args[1];
        var processes=Process.GetProcessesByName(Product);
        if(args[0]=="info") return new {version=VersionOf(file),running=processes.Length!=0};
        if(args[0]!="open" || VersionOf(file)=="") throw new Exception();
        if(processes.Length==0) {
            Process.Start(new ProcessStartInfo(file){WorkingDirectory=Path.GetDirectoryName(file),UseShellExecute=true});
        } else {
            var p=processes.Single();
            if(!String.Equals(p.MainModule.FileName,file,StringComparison.OrdinalIgnoreCase)) return new {error="other"};
            var hwnd=p.MainWindowHandle;
            if(hwnd==IntPtr.Zero) return new {error="tray"};
            if(IsIconic(hwnd)) ShowWindowAsync(hwnd,9);
            SetForegroundWindow(hwnd);
        }
        return new {opened=true};
    }
    static void Main(string[] args) {
        Console.OutputEncoding=new UTF8Encoding(false);
        try {Console.Write(new JavaScriptSerializer().Serialize(Act(args)));}
        catch {Console.Write("{\"error\":\"invalid\"}");}
    }
}
