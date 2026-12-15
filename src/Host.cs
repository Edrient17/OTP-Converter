using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("OTP Converter")]
[assembly: AssemblyProduct("OTP Converter")]
[assembly: AssemblyDescription("Offline QR converter for authenticator apps")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyInformationalVersion("1.0")]

internal sealed class ConverterWindow : Form
{
    private readonly string themeFile = Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.LocalApplicationData), "OTP-Converter", "theme.txt");
    private const string Home = "https://otp.localhost/";
    private readonly WebView2 view = new WebView2();
    private readonly PrivateClipboard clipboard;
    private readonly Timer timer = new Timer();
    private bool cameraApproved;
    private bool closing;
    private CoreWebView2 core;

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int data, int size);

    // Windows 11 supports caption colors. Earlier versions can ignore these hints.
    private void ApplyAppearance(bool dark)
    {
        if (SystemInformation.HighContrast) return;
        int useDarkFrame = dark ? 1 : 0;
        int title = dark ? 0x2B2B2B : 0xFFFFFF;
        int text = dark ? 0xF7F7F7 : 0x1A1A1A;
        DwmSetWindowAttribute(Handle, 20, ref useDarkFrame, sizeof(int)); // DWMWA_USE_IMMERSIVE_DARK_MODE
        DwmSetWindowAttribute(Handle, 35, ref title, sizeof(int)); // DWMWA_CAPTION_COLOR
        DwmSetWindowAttribute(Handle, 36, ref text, sizeof(int)); // DWMWA_TEXT_COLOR
        BackColor = dark ? Color.FromArgb(32, 32, 32) : Color.FromArgb(243, 243, 243);
        view.DefaultBackgroundColor = BackColor;
    }

    [STAThread]
    private static void Main()
    {
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            using (var app = new ConverterWindow()) Application.Run(app);
        }
        catch (Exception)
        {
            MessageBox.Show("Make sure the application and its WebView2 DLLs are in the same folder.",
                "OTP Converter", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    public ConverterWindow()
    {
        Text = "OTP Converter";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.None;
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        float scale;
        using (Graphics graphics = Graphics.FromHwnd(IntPtr.Zero))
            scale = graphics.DpiX / 96f;
        MinimumSize = new Size(Math.Min((int)(640 * scale), area.Width),
                               Math.Min((int)(550 * scale), area.Height));
        Size = new Size(Math.Min((int)(1080 * scale), area.Width),
                        Math.Min((int)(795 * scale), area.Height));
        view.Dock = DockStyle.Fill;
        Controls.Add(view);
        ApplyAppearance(ReadTheme() == "dark");
        clipboard = new PrivateClipboard(Handle);
        timer.Tick += (s, e) => RequestClear();
        Shown += InitializeView;
    }

    private async void InitializeView(object sender, EventArgs e)
    {
        try
        {
            string data = Path.Combine(Environment.GetFolderPath(
                Environment.SpecialFolder.LocalApplicationData), "OTP-Converter", "WebView2");
            var options = new CoreWebView2EnvironmentOptions
            {
                IsCustomCrashReportingEnabled = true,
                AreBrowserExtensionsEnabled = false,
                AllowSingleSignOnUsingOSPrimaryAccount = false,
                AdditionalBrowserArguments = "--disable-background-networking --disable-sync --disable-component-update"
            };
            var env = await CoreWebView2Environment.CreateAsync(null, data, options);
            if (closing) return;
            var controller = env.CreateCoreWebView2ControllerOptions();
            controller.IsInPrivateModeEnabled = true;
            await view.EnsureCoreWebView2Async(env, controller);
            if (closing) return;
            view.AllowExternalDrop = true;
            core = view.CoreWebView2;
            var settings = core.Settings;
            settings.AreHostObjectsAllowed = false;
            settings.IsGeneralAutofillEnabled = false;
            settings.IsPasswordAutosaveEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.AreDevToolsEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsSwipeNavigationEnabled = false;
            settings.AreDefaultContextMenusEnabled = false;
            settings.IsWebMessageEnabled = true;

            // This origin is served from the embedded assembly only. There is no HTTP server.
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (s, args) =>
            {
                if (args.Request.Uri == Home && args.Request.Method == "GET" &&
                    args.ResourceContext == CoreWebView2WebResourceContext.Document)
                {
                    Stream body = typeof(ConverterWindow).Assembly.GetManifestResourceStream("app.html");
                    args.Response = env.CreateWebResourceResponse(body, 200, "OK",
                        "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\n" +
                        "Permissions-Policy: camera=(self), microphone=(), geolocation=()\r\n" +
                        "Referrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n" +
                        "Content-Security-Policy: connect-src 'none'; frame-ancestors 'none'; " +
                        "object-src 'none'; form-action 'none'; base-uri 'none'");
                    return;
                }
                if (args.ResourceContext == CoreWebView2WebResourceContext.Image &&
                    (args.Request.Uri.StartsWith("blob:" + Home, StringComparison.Ordinal) ||
                     args.Request.Uri.StartsWith("data:image/", StringComparison.Ordinal))) return;
                args.Response = env.CreateWebResourceResponse(null, 403, "Forbidden", "Cache-Control: no-store");
            };
            core.NavigationStarting += (s, a) => a.Cancel = a.Uri != Home;
            core.FrameNavigationStarting += (s, a) => a.Cancel = true;
            core.DownloadStarting += (s, a) => { a.Cancel = true; a.Handled = true; };
            core.NewWindowRequested += (s, a) => a.Handled = true;
            core.LaunchingExternalUriScheme += (s, a) => a.Cancel = true;
            core.WebMessageReceived += OnMessage;
            core.PermissionRequested += CameraPermission;
            // Only inject a fixed script for one of the two supported preferences.
            string theme = ReadTheme();
            if (theme != null)
                await core.AddScriptToExecuteOnDocumentCreatedAsync(theme == "dark"
                    ? "window.otpConverterTheme='dark';" : "window.otpConverterTheme='light';");
            if (!closing) core.Navigate(Home);
        }
        catch (Exception)
        {
            if (closing) return;
            MessageBox.Show(this,
                "OTP Converter could not start. Check that Microsoft Edge WebView2 Runtime is installed and the DLLs are in the application folder.",
                "OTP Converter", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private void CameraPermission(object sender, CoreWebView2PermissionRequestedEventArgs e)
    {
        e.SavesInProfile = false;
        e.State = CoreWebView2PermissionState.Deny;
        if (closing || e.PermissionKind != CoreWebView2PermissionKind.Camera ||
            (e.Uri != Home && e.Uri != Home.TrimEnd('/')) || core.Source != Home) return;
        if (cameraApproved)
        {
            e.State = CoreWebView2PermissionState.Allow;
            return;
        }
        // Defer so the modal prompt does not run a nested loop inside a WebView2 event.
        var pending = e.GetDeferral();
        BeginInvoke(new Action(() =>
        {
            try
            {
                if (closing) return;
                cameraApproved = MessageBox.Show(this,
                    "Allow OTP Converter to use your camera to scan QR codes?\n" +
                    "Permission lasts until you close this window. The app does not save video.",
                    "OTP Converter - Camera access", MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
                if (cameraApproved) e.State = CoreWebView2PermissionState.Allow;
            }
            finally { pending.Complete(); }
        }));
    }

    private void Reply(string message)
    {
        if (!closing && core != null && core.Source == Home)
            core.PostWebMessageAsString(message);
    }

    private static bool IsKey(string value)
    {
        return Regex.IsMatch(value, @"\A[A-Z2-7]{2,1640}\z");
    }

    private static bool IsEncodedLabel(string value)
    {
        // Accept URI components from encodeURIComponent and a literal issuer separator.
        // Reject both raw and percent-encoded ASCII control characters.
        return Regex.IsMatch(value, @"\A(?:[A-Za-z0-9_.!~*'():+-]|%(?![01]|7[Ff])[A-Fa-f0-9]{2})+\z");
    }

    private static bool IsOtpUri(string value)
    {
        const string totp = "otpauth://totp/";
        const string hotp = "otpauth://hotp/";
        bool byCounter = value.StartsWith(hotp, StringComparison.Ordinal);
        if (!byCounter && !value.StartsWith(totp, StringComparison.Ordinal)) return false;
        int separator = value.IndexOf('?');
        int start = byCounter ? hotp.Length : totp.Length;
        if (separator <= start || !IsEncodedLabel(value.Substring(start, separator - start))) return false;

        var fields = new System.Collections.Generic.HashSet<string>(StringComparer.Ordinal);
        foreach (string pair in value.Substring(separator + 1).Split('&'))
        {
            int split = pair.IndexOf('=');
            if (split <= 0) return false;
            string name = pair.Substring(0, split);
            string data = pair.Substring(split + 1);
            if (!fields.Add(name)) return false;
            switch (name)
            {
                case "secret":
                    if (!IsKey(data)) return false;
                    break;
                case "issuer":
                    if (!IsEncodedLabel(data)) return false;
                    break;
                case "algorithm":
                    if (data != "SHA1" && data != "SHA256" && data != "SHA512") return false;
                    break;
                case "digits":
                    if (data != "6" && data != "8") return false;
                    break;
                case "period":
                    if (byCounter || !Regex.IsMatch(data, @"\A[1-9][0-9]{0,4}\z")) return false;
                    break;
                case "counter":
                    ulong counter;
                    if (!byCounter || !Regex.IsMatch(data, @"\A[0-9]{1,20}\z") ||
                        !UInt64.TryParse(data, out counter)) return false;
                    break;
                default:
                    return false;
            }
        }
        return fields.Contains("secret") && (!byCounter || fields.Contains("counter"));
    }

    // Never open a URI. Only copy a setup key or a validated OTP URI as plain text.
    private static string CopyPayload(string message)
    {
        if (message == null || message.Length > 32768 + 8) return null;
        if (message.StartsWith("copy:", StringComparison.Ordinal))
        {
            string key = message.Substring(5);
            return IsKey(key) ? key : null;
        }
        if (message.StartsWith("copyuri:", StringComparison.Ordinal))
        {
            string uri = message.Substring(8);
            return IsOtpUri(uri) ? uri : null;
        }
        return null;
    }

    private string ReadTheme()
    {
        try
        {
            var file = new FileInfo(themeFile);
            if (!file.Exists || file.Length > 5) return null;
            string value = File.ReadAllText(themeFile);
            return value == "dark" || value == "light" ? value : null;
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
    }

    private void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (closing || e.Source != Home || core.Source != Home) return;
        string value;
        try { value = e.TryGetWebMessageAsString(); }
        catch (Exception) { return; }
        if (value == "appearance:light" || value == "appearance:dark")
        {
            ApplyAppearance(value == "appearance:dark");
            return;
        }
        if (value == "theme:light" || value == "theme:dark")
        {
            try { File.WriteAllText(themeFile, value == "theme:light" ? "light" : "dark"); }
            catch (IOException) { } // The selection still works for this window.
            catch (UnauthorizedAccessException) { }
            return;
        }
        if (value == "clear")
        {
            RequestClear();
            return;
        }
        string payload = CopyPayload(value);
        if (payload == null || !clipboard.TryCopy(payload))
        {
            Reply("failed");
            return;
        }
        timer.Stop();
        timer.Interval = 30000;
        timer.Start();
        Reply("copied");
    }

    private void RequestClear()
    {
        timer.Stop();
        if (clipboard.TryClear()) Reply("cleared");
        else
        {
            // Another process may be holding the clipboard open during a paste.
            timer.Interval = 250;
            timer.Start();
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (e.Cancel) return;
        closing = true;
        timer.Dispose();
        for (int n = 0; n < 10 && !clipboard.TryClear(); n++)
            System.Threading.Thread.Sleep(20);
        view.Dispose();
    }
}

internal sealed class PrivateClipboard
{
    private readonly IntPtr window;
    private readonly uint exclude = RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing");
    private uint sequence;
    private bool owned;

    public PrivateClipboard(IntPtr handle) { window = handle; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern uint RegisterClipboardFormat(string name);
    [DllImport("user32.dll")] private static extern bool OpenClipboard(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool CloseClipboard();
    [DllImport("user32.dll")] private static extern bool EmptyClipboard();
    [DllImport("user32.dll")] private static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] private static extern IntPtr GetClipboardOwner();
    [DllImport("user32.dll")] private static extern IntPtr SetClipboardData(uint format, IntPtr data);
    [DllImport("kernel32.dll")] private static extern IntPtr GlobalAlloc(uint flags, UIntPtr bytes);
    [DllImport("kernel32.dll")] private static extern IntPtr GlobalLock(IntPtr data);
    [DllImport("kernel32.dll")] private static extern bool GlobalUnlock(IntPtr data);
    [DllImport("kernel32.dll")] private static extern IntPtr GlobalFree(IntPtr data);

    private static bool Put(uint format, string text)
    {
        // GMEM_MOVEABLE | GMEM_ZEROINIT. A zero DWORD suffices for the exclusion marker.
        var handle = GlobalAlloc(0x42, (UIntPtr)(text == null ? 4 : 2 * (text.Length + 1)));
        if (handle == IntPtr.Zero) return false;
        try
        {
            if (text != null)
            {
                IntPtr ptr = GlobalLock(handle);
                if (ptr == IntPtr.Zero) return false;
                try
                {
                    for (int i = 0; i < text.Length; ++i)
                        Marshal.WriteInt16(ptr, i * 2, (short)text[i]);
                }
                finally { GlobalUnlock(handle); }
            }
            if (SetClipboardData(format, handle) == IntPtr.Zero) return false;
            handle = IntPtr.Zero; // Windows now owns the memory.
            return true;
        }
        finally { if (handle != IntPtr.Zero) GlobalFree(handle); }
    }

    public bool TryCopy(string key)
    {
        if (exclude == 0 || !OpenClipboard(window)) return false;
        try
        {
            if (!EmptyClipboard()) return false;
            owned = false;
            if (!Put(exclude, null) || !Put(13, key)) return false; // CF_UNICODETEXT
            sequence = GetClipboardSequenceNumber();
            owned = true;
            return true;
        }
        finally { CloseClipboard(); }
    }

    public bool TryClear()
    {
        if (!owned) return true;
        if (!OpenClipboard(window)) return false;
        try
        {
            // Check under the clipboard lock so another app's data is never erased.
            if (GetClipboardOwner() == window && GetClipboardSequenceNumber() == sequence &&
                !EmptyClipboard()) return false;
            owned = false;
            return true;
        }
        finally { CloseClipboard(); }
    }
}
