# Fixed local helper. JSON stdin is data; only listed top-level windows can attach.
$ErrorActionPreference='Stop'
[Console]::InputEncoding=New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
Add-Type -ReferencedAssemblies System.dll,System.Core.dll,System.Web.Extensions.dll -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

public static class MoyuNativeHost {
  delegate bool EnumProc(IntPtr h, IntPtr data);
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int L,T,R,B; }
  [StructLayout(LayoutKind.Sequential)] struct Point { public int X,Y; }
  [StructLayout(LayoutKind.Sequential)] struct Placement { public uint length,flags,showCmd; public Point min,max; public Rect normal; }
  [StructLayout(LayoutKind.Sequential)] struct Msg { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public Point pt; public uint lPrivate; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb,IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint cmd);
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int max);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder text,int max);
  [DllImport("user32.dll",EntryPoint="GetWindowLongW",ExactSpelling=true)] static extern int GetLong(IntPtr h,int index);
  [DllImport("user32.dll",EntryPoint="SetWindowLongW",ExactSpelling=true,SetLastError=true)] static extern int SetLong(IntPtr h,int index,int value);
  [DllImport("user32.dll",SetLastError=true)] static extern IntPtr SetParent(IntPtr child,IntPtr parent);
  [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateWindowEx(uint ex,string cls,string title,uint style,int x,int y,int w,int h,IntPtr parent,IntPtr menu,IntPtr instance,IntPtr param);
  [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect r);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Rect r);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h,ref Placement p);
  [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr h,ref Placement p);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int mode);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int mode);
  [DllImport("user32.dll",SetLastError=true)] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
  [DllImport("user32.dll")] static extern bool PeekMessage(out Msg msg,IntPtr h,uint min,uint max,uint remove);
  [DllImport("user32.dll")] static extern bool TranslateMessage(ref Msg msg);
  [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref Msg msg);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string module);
  const int WS_CHILD=0x40000000, WS_POPUP=unchecked((int)0x80000000), WS_CAPTION=0x00C00000, WS_THICKFRAME=0x00040000, WS_SYSMENU=0x00080000, WS_MINMAX=0x00030000;
  const int WS_EX_APPWINDOW=0x40000, WS_EX_TOPMOST=8;
  const uint NOACTIVATE=0x10, NOZORDER=4, FRAMECHANGED=0x20, ASYNC=0x4000;
  static readonly JavaScriptSerializer json=new JavaScriptSerializer();
  static IntPtr owner,host,child;
  static uint ownerPid,childPid;
  static int oldStyle,oldEx;
  static Rect oldRect;
  static Placement oldPlacement;
  static bool shown;
  static int stageX,stageY,stageW,stageH,dipW,dipH;
  static Dictionary<string,object> current;
  static Dictionary<string,uint> listed=new Dictionary<string,uint>();
  static object Get(Dictionary<string,object> d,string k){return d.ContainsKey(k)?d[k]:null;}
  static int Num(Dictionary<string,object> d,string k){return Convert.ToInt32(Get(d,k));}
  static void Output(object value){Console.WriteLine(json.Serialize(value));Console.Out.Flush();}
  static void State(string error=null){Output(new {type="state",attached=child!=IntPtr.Zero,window=current,error=error});}
  static uint Pid(IntPtr h){uint p;GetWindowThreadProcessId(h,out p);return p;}
  static string StringOf(IntPtr h,bool cls){var s=new StringBuilder(512);if(cls)GetClassName(h,s,s.Capacity);else GetWindowText(h,s,s.Capacity);return s.ToString();}
  static Dictionary<string,object> Describe(IntPtr h) {
    if(h==IntPtr.Zero||h==owner||h==host||!IsWindow(h)||!IsWindowVisible(h)||GetParent(h)!=IntPtr.Zero||GetWindow(h,4)!=IntPtr.Zero||h==GetShellWindow())return null;
    var title=StringOf(h,false);var cls=StringOf(h,true);uint pid=Pid(h);
    if(title.Length==0||pid==ownerPid||pid==(uint)Process.GetCurrentProcess().Id||
      cls=="Shell_TrayWnd"||cls=="Progman"||cls=="WorkerW"||cls=="ApplicationFrameWindow"||cls=="Windows.UI.Core.CoreWindow"||
      (GetLong(h,-16)&WS_CHILD)!=0||(GetLong(h,-20)&0x80)!=0)return null;
    try {
      using(var p=Process.GetProcessById((int)pid)){
        if(p.SessionId!=Process.GetCurrentProcess().SessionId)return null;
        string file=p.MainModule.FileName;
        if(String.IsNullOrEmpty(file))return null;
        return new Dictionary<string,object>{{"handle",h.ToInt64().ToString()},{"pid",pid},{"title",title},{"name",p.ProcessName},{"path",file}};
      }
    }catch{return null;}
  }
  static object List(){
    var rows=new List<Dictionary<string,object>>();listed.Clear();
    EnumWindows(delegate(IntPtr h,IntPtr ignored){
      try{var d=Describe(h);if(d!=null&&rows.Count<150){rows.Add(d);listed[(string)d["handle"]]=(uint)d["pid"];}}catch{}
      return true;
    },IntPtr.Zero);
    return rows;
  }
  static void DestroyHost(){if(host!=IntPtr.Zero){DestroyWindow(host);host=IntPtr.Zero;}shown=false;}
  static bool SameChild(){return child!=IntPtr.Zero&&IsWindow(child)&&Pid(child)==childPid;}
  static void Restore() {
    if(SameChild()){
      IntPtr parent=GetParent(child);
      if(parent==host){
        SetParent(child,IntPtr.Zero);
        if(GetParent(child)==host)throw new InvalidOperationException("Windows refused to release the window; retry release.");
      }
      if(GetParent(child)==IntPtr.Zero){
      SetLong(child,-16,oldStyle);SetLong(child,-20,oldEx);
      SetWindowPos(child,(oldEx&WS_EX_TOPMOST)!=0?new IntPtr(-1):new IntPtr(-2),oldRect.L,oldRect.T,oldRect.R-oldRect.L,oldRect.B-oldRect.T,NOACTIVATE|FRAMECHANGED|ASYNC);
      SetWindowPlacement(child,ref oldPlacement);
      }
    }
    child=IntPtr.Zero;childPid=0;current=null;DestroyHost();State();
  }
  static object Attach(Dictionary<string,object> d){
    if(child!=IntPtr.Zero)throw new InvalidOperationException("Release the current application first.");
    string key=Convert.ToString(Get(d,"handle"));uint pid=Convert.ToUInt32(Get(d,"pid"));uint allowed;
    if(!listed.TryGetValue(key,out allowed)||allowed!=pid)throw new InvalidOperationException("Refresh and select a listed window.");
    IntPtr h=new IntPtr(Int64.Parse(key));var info=Describe(h);
    if(info==null||Pid(h)!=pid)throw new InvalidOperationException("Window no longer available.");
    if(!GetWindowRect(h,out oldRect))throw new InvalidOperationException("Unable to read window bounds.");
    oldPlacement=new Placement();oldPlacement.length=(uint)Marshal.SizeOf(typeof(Placement));
    if(!GetWindowPlacement(h,ref oldPlacement))throw new InvalidOperationException("Unable to read window placement.");
    oldStyle=GetLong(h,-16);oldEx=GetLong(h,-20);
    host=CreateWindowEx(0,"STATIC","Moyu native app host",0x40000000|0x02000000|0x04000000,0,0,1,1,owner,IntPtr.Zero,GetModuleHandle(null),IntPtr.Zero);
    if(host==IntPtr.Zero)throw new InvalidOperationException("Unable to create native child container.");
    child=h;childPid=pid;current=info;
    try {
      if(IsIconic(h)||IsZoomed(h))ShowWindowAsync(h,9);
      int desired=(oldStyle&~(WS_POPUP|WS_CAPTION|WS_THICKFRAME|WS_SYSMENU|WS_MINMAX|0x01000000|0x20000000))|WS_CHILD;
      SetLong(h,-16,desired);
      if((GetLong(h,-16)&(WS_CHILD|WS_POPUP))!=WS_CHILD)throw new InvalidOperationException("Window is protected or incompatible.");
      SetLong(h,-20,oldEx&~(WS_EX_APPWINDOW|WS_EX_TOPMOST));
      SetParent(h,host);
      if(GetParent(h)!=host)throw new InvalidOperationException("Window cannot be embedded.");
      SetWindowPos(h,IntPtr.Zero,0,0,1,1,NOACTIVATE|NOZORDER|FRAMECHANGED|ASYNC);
      ShowWindowAsync(h,5);
      ApplyBounds();State();return info;
    }catch{Restore();throw;}
  }
  static void ApplyBounds(){
    if(!SameChild())return;
    if(GetParent(child)!=host){Restore();return;}
    Rect client;
    if(!shown||dipW<=0||dipH<=0||!GetClientRect(owner,out client)||IsIconic(owner)||!IsWindowVisible(owner)){
      ShowWindow(host,0);return;
    }
    int w=client.R-client.L,h=client.B-client.T;
    int x=(int)Math.Round((double)stageX*w/dipW), y=(int)Math.Round((double)stageY*h/dipH);
    int r=(int)Math.Round((double)(stageX+stageW)*w/dipW), b=(int)Math.Round((double)(stageY+stageH)*h/dipH);
    if(x<0||y<0||r>w||b>h||r<=x||b<=y){ShowWindow(host,0);return;}
    if(!SetWindowPos(host,IntPtr.Zero,x,y,r-x,b-y,NOACTIVATE)||!SetWindowPos(child,IntPtr.Zero,0,0,r-x,b-y,NOACTIVATE|NOZORDER|ASYNC)){ShowWindow(host,0);throw new InvalidOperationException("Unable to resize the embedded window.");}
    ShowWindow(host,8);
  }
  public static void Run(string hwnd,string pidText){
    owner=new IntPtr(Int64.Parse(hwnd));ownerPid=UInt32.Parse(pidText);
    if(!IsWindow(owner)||Pid(owner)!=ownerPid)throw new InvalidOperationException("Invalid desktop window.");
    try{SetThreadDpiAwarenessContext(new IntPtr(-4));}catch{}
    var queue=new BlockingCollection<string>();
    var reader=new Thread(delegate(){try{string line;while((line=Console.ReadLine())!=null)queue.Add(line);}finally{queue.CompleteAdding();}});
    reader.IsBackground=true;reader.Start();
    Output(new {type="ready"});
    bool quit=false;
    try{
      while(!quit&&!queue.IsCompleted&&IsWindow(owner)&&Pid(owner)==ownerPid){
        Msg msg;while(PeekMessage(out msg,IntPtr.Zero,0,0,1)){TranslateMessage(ref msg);DispatchMessage(ref msg);}
        if(child!=IntPtr.Zero&&!SameChild()){child=IntPtr.Zero;current=null;DestroyHost();State();}
        else if(SameChild()&&(GetParent(child)!=host||(GetLong(child,-16)&(WS_CHILD|WS_POPUP))!=WS_CHILD)){try{Restore();}catch{}}
        string line;
        if(!queue.TryTake(out line,25))continue;
        int id=0;
        try{
          var d=json.Deserialize<Dictionary<string,object>>(line);id=Num(d,"id");string cmd=Convert.ToString(Get(d,"cmd"));object data=null;
          switch(cmd){
            case "list":data=List();break;
            case "attach":data=Attach(d);break;
            case "bounds":shown=Get(d,"visible") is bool&&(bool)Get(d,"visible");stageX=Num(d,"x");stageY=Num(d,"y");stageW=Num(d,"width");stageH=Num(d,"height");dipW=Num(d,"clientWidth");dipH=Num(d,"clientHeight");ApplyBounds();break;
            case "detach":Restore();break;
            case "quit":Restore();quit=true;break;
            default:throw new InvalidOperationException("Unknown command.");
          }
          Output(new {type="response",id=id,ok=true,data=data});
        }catch(Exception e){Output(new {type="response",id=id,ok=false,error=e.Message});}
      }
    }finally{
      try{Restore();}catch{ // Never destroy the host with a live attached application.
        while(SameChild()&&GetParent(child)==host){try{Restore();}catch{Thread.Sleep(250);}}
      }
    }
  }
}
'@
[MoyuNativeHost]::Run($env:MOYU_OWNER_HWND,$env:MOYU_OWNER_PID)
