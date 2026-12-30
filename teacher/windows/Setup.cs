using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Collections.Generic;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Windows.Forms;
using System.Threading;
using Microsoft.Win32;

static class Installer {
    const string Title=BuildInfo.Name, Client=Title+".exe";
    const string Reg=@"Software\Microsoft\Windows\CurrentVersion\Uninstall\AITeacherPreview-"+BuildInfo.Version;
    static readonly string Prefix=Path.GetFullPath(Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.LocalApplicationData),"Programs","AITeacherPreview"));
    static readonly string Target=Path.Combine(Prefix,BuildInfo.Version);
    static readonly string Remove=Path.Combine(Prefix,"Remove-"+BuildInfo.Version+".exe");
    static readonly string Exe=Path.Combine(Target,Client);
    static readonly string[] Links={
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),Title+".lnk"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),Title+".lnk")
    };
    static string Under(string folder,string relative) {
        var path=Path.GetFullPath(Path.Combine(folder,relative));
        if(!path.StartsWith(folder+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)
           || relative.Contains(":") || Path.IsPathRooted(relative)) throw new InvalidDataException();
        return path;
    }
    static void Plain(string folder) {
        if ((File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0) throw new IOException();
    }
    static void Shortcuts(bool install) {
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        foreach(string path in Links) {
            if(!install && !File.Exists(path))continue;
            dynamic link=shell.CreateShortcut(path);
            if(File.Exists(path) && !String.Equals((string)link.TargetPath,Exe,StringComparison.OrdinalIgnoreCase)) {
                // Upgrade only the unmodified shortcut from the previous desktop shell.
                if(!install || (File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0 ||
                   !String.IsNullOrEmpty((string)link.Arguments) ||
                   !String.Equals((string)link.TargetPath,Path.Combine(Prefix,"1.0.0-preview.3",Client),StringComparison.OrdinalIgnoreCase))continue;
            }
            if(install){
                link.TargetPath=Exe;link.WorkingDirectory=Target;
                link.IconLocation=Exe+",0";link.Description=Title;link.Save();
                if(!File.Exists(path) || !String.Equals((string)shell.CreateShortcut(path).TargetPath,Exe,StringComparison.OrdinalIgnoreCase))
                    throw new IOException();
                // Only retire a shortcut made by our two prior installers. Keep the old installations.
                var oldPath=Path.Combine(Path.GetDirectoryName(path),"AI Teacher 测试版.lnk");
                if(File.Exists(oldPath) && (File.GetAttributes(oldPath)&FileAttributes.ReparsePoint)==0) {
                    dynamic old=shell.CreateShortcut(oldPath);
                    string oldTarget=old.TargetPath;
                    foreach(string previous in new[]{"1.0.0-preview.1","1.0.0-preview.2"}) {
                        if(String.IsNullOrEmpty((string)old.Arguments) &&
                           String.Equals(oldTarget,Path.Combine(Prefix,previous,"AI-Teacher.exe"),StringComparison.OrdinalIgnoreCase)){
                            File.Delete(oldPath);
                            break;
                        }
                    }
                }
            }else File.Delete(path);
        }
    }
    static void DeleteContents(string dir,List<string> paths) {
        Plain(dir);
        var parents=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach(string rel in paths) {
            string file=Under(dir,rel);
            string parent=Path.GetDirectoryName(file);
            while(parent!=dir && parents.Add(parent)){
                if(Directory.Exists(parent))Plain(parent);
                parent=Path.GetDirectoryName(parent);
            }
            if(File.Exists(file)){Plain(file);File.Delete(file);}
        }
        var dirs=new List<string>(parents);
        dirs.Sort((a,b)=>b.Length.CompareTo(a.Length));
        dirs.Add(dir);
        foreach(var d in dirs)
            if(Directory.Exists(d) && Directory.GetFileSystemEntries(d).Length==0)Directory.Delete(d);
    }
#if REMOVE
    static int Run(string[] args) {
        if(args.Length!=1||args[0]!="--remove"||!String.Equals(Application.ExecutablePath,Remove,StringComparison.OrdinalIgnoreCase))return 2;
        using(var k=Registry.CurrentUser.OpenSubKey(Reg))
            if(k==null || (string)k.GetValue("InstallLocation")!=Target)return 2;
        if(MessageBox.Show("卸载 "+Title+" 和它的快捷方式？账号数据库和学习资料将保留。",Title,
            MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return 0;
        Plain(Prefix);
        var names=new List<string>();
        using(var reader=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("files.txt"))) {
            string line;
            while((line=reader.ReadLine())!=null)names.Add(line);
        }
        DeleteContents(Target,names);Shortcuts(false);
        Registry.CurrentUser.DeleteSubKey(Reg,false);
        return 0;
    }
#else
    static void Unpack(string dir,Form window,ProgressBar progress) {
        using(var blob=Assembly.GetExecutingAssembly().GetManifestResourceStream("bundle.zip")) {
            using(var sha=SHA256.Create()) {
                var digest=BitConverter.ToString(sha.ComputeHash(blob)).Replace("-","");
                if(!String.Equals(digest,Payload.Hash,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
            }
            blob.Position=0;
            using(var zip=new ZipArchive(blob,ZipArchiveMode.Read)) {
                if(zip.GetEntry(Client)==null || zip.GetEntry("teacher/start.py")==null ||
                   zip.GetEntry("python/python.exe")==null || zip.GetEntry("node/node.exe")==null)throw new InvalidDataException();
                var created=new List<string>();
                int count=0;
                progress.Maximum=zip.Entries.Count;
                if(Directory.Exists(dir))throw new IOException();
                Directory.CreateDirectory(dir);
                Plain(dir);
                try{
                    foreach(var file in zip.Entries){
                        string path=Under(dir,file.FullName);
                        Directory.CreateDirectory(Path.GetDirectoryName(path));
                        using(var src=file.Open())
                        using(var dst=new FileStream(path,FileMode.CreateNew,FileAccess.Write)){
                            created.Add(file.FullName);
                            src.CopyTo(dst);
                            if(dst.Length!=file.Length)throw new InvalidDataException();
                        }
                        if(++count%150==0){
                            progress.Value=count;
                            window.Text=Title+"   ·   正在安装  "+(100*count/progress.Maximum)+"%";
                            Application.DoEvents();
                        }
                    }
                    if(FileVersionInfo.GetVersionInfo(Path.Combine(dir,Client)).FileVersion!=BuildInfo.Version)throw new InvalidDataException();
                }catch{DeleteContents(dir,created);throw;}
            }
        }
    }
    static int Run(string[] args) {
        bool test=args.Length==1 && args[0]=="--test";
        bool quiet=args.Length==1 && args[0]=="--install";
        string baseDir=test?Environment.GetEnvironmentVariable("AI_TEACHER_EXTRACT_TEST"):Prefix;
        if(String.IsNullOrWhiteSpace(baseDir))return 3;
        if(test) {
            baseDir=Path.GetFullPath(baseDir);
            if(Directory.Exists(baseDir))return 4;
        }
        string product=Path.Combine(baseDir,BuildInfo.Version);
        if(Directory.Exists(product)){
            if(!test && !quiet && File.Exists(Exe) && MessageBox.Show("这个版本已经安装。现在打开？",Title,MessageBoxButtons.YesNo)==DialogResult.Yes)Process.Start(Exe);
            return 0;
        }
        if(!test && !quiet && MessageBox.Show("为当前 Windows 用户安装 "+Title+" "+BuildInfo.Version+
           "，创建开始菜单和桌面快捷方式。\n\n包含本机服务，需要约 1.3 GB 可用空间和 Microsoft Edge WebView2。\n保留原版客户端和已有数据。\n\n"+
           Target+"\n\n继续安装？",Title,MessageBoxButtons.OKCancel,MessageBoxIcon.Information)!=DialogResult.OK)return 0;
        Directory.CreateDirectory(baseDir);Plain(baseDir);
        string stage=Under(baseDir,"stage-"+Guid.NewGuid().ToString("N").Substring(0,10));
        using(var window=new Form{Width=510,Height=112,Text=Title+"   ·   正在校验文件…",
            StartPosition=FormStartPosition.CenterScreen,FormBorderStyle=FormBorderStyle.FixedDialog,
            ControlBox=false,Padding=new Padding(20)}) {
            var progress=new ProgressBar{Dock=DockStyle.Fill};
            window.Controls.Add(progress);
            if(!test && !quiet){window.Show();Application.DoEvents();}
            Unpack(stage,window,progress);
            Directory.Move(stage,product);
        }
        if(test)return 0;
        if(File.Exists(Remove))Plain(Remove);
        using(var src=Assembly.GetExecutingAssembly().GetManifestResourceStream("remove.exe"))
        using(var dst=new FileStream(Remove,FileMode.Create,FileAccess.Write))src.CopyTo(dst);
        using(var k=Registry.CurrentUser.CreateSubKey(Reg)) {
            k.SetValue("DisplayName",Title);k.SetValue("DisplayVersion",BuildInfo.Version);
            k.SetValue("InstallLocation",Target);k.SetValue("DisplayIcon",Exe);
            k.SetValue("UninstallString","\""+Remove+"\" --remove");
            k.SetValue("NoModify",1);k.SetValue("NoRepair",1);
        }
        Shortcuts(true);
        if(!quiet && MessageBox.Show("安装完成。现在打开 "+Title+"？",Title,MessageBoxButtons.YesNo)==DialogResult.Yes)Process.Start(Exe);
        return 0;
    }
#endif
    [STAThread] static int Main(string[] args) {
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
        Application.EnableVisualStyles();
        try{
            using(var guard=new Mutex(false,"Local\\AITeacherPreview.Setup")){
                if(!guard.WaitOne(0))return 8;
                return Run(args);
            }
        }catch(Exception error){
            if(args.Length==1 && (args[0]=="--test" || args[0]=="--install"))return error is InvalidDataException?6:5;
            MessageBox.Show("操作未完成。请关闭测试版，检查磁盘空间和目录权限后重试。",Title);
            return 1;
        }
    }
}
