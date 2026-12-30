[assembly:System.Reflection.AssemblyVersion(BuildInfo.FileVersion)]
[assembly:System.Reflection.AssemblyFileVersion(BuildInfo.FileVersion)]
[assembly:System.Reflection.AssemblyProduct(BuildInfo.Name)]
#if REMOVE
[assembly:System.Reflection.AssemblyTitle(BuildInfo.Name+" 卸载程序")]
#elif INSTALLER
[assembly:System.Reflection.AssemblyTitle(BuildInfo.Name+" 安装程序")]
#else
[assembly:System.Reflection.AssemblyTitle(BuildInfo.Name)]
#endif
internal static class BuildInfo {
    public const string Name="知伴-AI私教";
    public const string Version="1.0.0-preview.4";
    public const string FileVersion="1.0.0.4";
}
