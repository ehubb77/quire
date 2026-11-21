package app.quire.writer;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.view.View;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

/**
 * Quire for Android. The app itself is the Quire web app on your server; this shell adds what a
 * browser tab can't: voice notes and camera photos, saving exports to Downloads, printing to PDF,
 * sharing text into a quick note from other apps, the back button, and choosing the server.
 */
public class MainActivity extends Activity {
    static final String DEFAULT_SERVER = "https://quire.mediahubb.me";
    static final int REQ_FILE = 1, REQ_MIC = 2, REQ_CAM = 3;

    private WebView web;
    private boolean errorShown;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingMic;
    private WebChromeClient.FileChooserParams pendingChooser;
    private String sharedText;
    private String printedUrl;

    private String server() { return getSharedPreferences("quire", MODE_PRIVATE).getString("server", DEFAULT_SERVER); }
    private String host() { return Uri.parse(server()).getAuthority(); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        bars(false);
        web = new WebView(this);
        web.setBackgroundColor(0xffF6F0E4);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false);
        s.setUserAgentString(s.getUserAgentString() + " QuireApp/" + BuildInfo.VERSION);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.addJavascriptInterface(new Bridge(), "QuireNative");

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                Uri u = Uri.parse(url);
                String sc = u.getScheme();
                if ("about".equals(sc) || "data".equals(sc) || "blob".equals(sc)) return false;
                if (host() != null && host().equals(u.getAuthority())) return false;
                openOutside(u);   // research links open in the browser
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) {
                CookieManager.getInstance().flush();
                if (url.startsWith(server())) errorShown = false;
                if (url.contains("/export/print") && !url.equals(printedUrl)) { printedUrl = url; final WebView pv = v; ui.postDelayed(new Runnable() { public void run() { printPage(pv); } }, 900); }
                if (sharedText != null && !url.contains("/export/")) { deliverShare(); }
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) showOffline(err.getDescription() == null ? "" : err.getDescription().toString());
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest r) {
                for (String res : r.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) r.grant(new String[] { res });
                        else { pendingMic = r; requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_MIC); }
                        return;
                    }
                }
                r.deny();
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                boolean images = false;
                for (String a : p.getAcceptTypes()) if (a != null && a.startsWith("image")) images = true;
                if (images && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    pendingChooser = p; requestPermissions(new String[] { Manifest.permission.CAMERA }, REQ_CAM); return true;
                }
                openChooser(p, images);
                return true;
            }
        });

        web.setDownloadListener(new android.webkit.DownloadListener() { public void onDownloadStart(String url, String ua, String disposition, String mime, long length) {
            try {
                String name = URLUtil.guessFileName(url, disposition, mime);
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
                r.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url));
                r.addRequestHeader("User-Agent", ua);
                r.setMimeType(mime);
                r.setTitle(name);
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
                Toast.makeText(MainActivity.this, "Saving " + name + " to Downloads", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(MainActivity.this, "Couldn't save the file", Toast.LENGTH_SHORT).show();
            }
        } });

        takeShare(getIntent());
        if (b != null) web.restoreState(b);
        if (web.getUrl() == null) web.loadUrl(server() + "/");
    }

    private void openChooser(WebChromeClient.FileChooserParams p, boolean images) {
        Intent pick = p.createIntent();
        pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false);
        Intent chooser = Intent.createChooser(pick, images ? "Add a photo" : "Choose a file");
        if (images && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            PhotoProvider.file(this).delete();
            cam.putExtra(MediaStore.EXTRA_OUTPUT, PhotoProvider.uri());
            cam.setClipData(ClipData.newRawUri("", PhotoProvider.uri()));
            cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { cam });
        }
        try { startActivityForResult(chooser, REQ_FILE); }
        catch (Exception e) { fileCallback.onReceiveValue(null); fileCallback = null; }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req != REQ_FILE || fileCallback == null) { super.onActivityResult(req, res, data); return; }
        Uri[] out = null;
        if (res == RESULT_OK) {
            if (data != null && data.getData() != null) out = new Uri[] { data.getData() };
            else if (PhotoProvider.file(this).length() > 0) out = new Uri[] { PhotoProvider.uri() };   // the camera saved into our file
        }
        fileCallback.onReceiveValue(out);
        fileCallback = null;
    }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (req == REQ_MIC && pendingMic != null) {
            if (ok) pendingMic.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE }); else pendingMic.deny();
            pendingMic = null;
        }
        if (req == REQ_CAM && pendingChooser != null) { openChooser(pendingChooser, true); pendingChooser = null; }
    }

    // "Share" from another app (a line from an article, a web link) becomes a quick note
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); takeShare(i); if (sharedText != null && !errorShown) deliverShare(); }
    private void takeShare(Intent i) {
        if (i == null || !Intent.ACTION_SEND.equals(i.getAction())) return;
        String t = i.getStringExtra(Intent.EXTRA_TEXT), subj = i.getStringExtra(Intent.EXTRA_SUBJECT);
        if (t == null) return;
        sharedText = (subj != null && !t.contains(subj) ? subj + "\n" : "") + t;
    }
    private void deliverShare() {
        final String t = sharedText; sharedText = null;
        web.evaluateJavascript("window.quireShared && window.quireShared(" + JSONObject.quote(t) + ")", new ValueCallback<String>() { public void onReceiveValue(String r) {
            if (!"true".equals(r)) { sharedText = t; }   // the app isn't ready yet (signing in); try after the next page load
        } });
    }

    private void printPage(WebView v) {
        PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        String title = v.getTitle() == null ? "Quire" : v.getTitle();
        pm.print(title, v.createPrintDocumentAdapter(title), new PrintAttributes.Builder().build());
    }

    private void bars(boolean dark) {
        Window w = getWindow();
        int c = dark ? 0xff25201C : 0xffF6F0E4;
        w.setStatusBarColor(c);
        w.setNavigationBarColor(c);
        int f = 0;
        if (!dark) f = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | 0x10 /* LIGHT_NAVIGATION_BAR, API 26 */;
        w.getDecorView().setSystemUiVisibility(f);
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); if (errorShown) web.loadUrl(server() + "/"); }
    @Override protected void onPause() { web.evaluateJavascript("window.quireFlush && window.quireFlush()", null); web.onPause(); CookieManager.getInstance().flush(); super.onPause(); }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
    @Override public void onBackPressed() {
        if (errorShown) { moveTaskToBack(true); return; }
        String u = web.getUrl();
        if (u != null && u.contains("/export/") && web.canGoBack()) { web.goBack(); return; }
        // let the app close a menu, a panel or go back a screen first
        web.evaluateJavascript("window.quireBack ? window.quireBack() : false", new ValueCallback<String>() { public void onReceiveValue(String r) { if (!"true".equals(r)) moveTaskToBack(true); } });
    }

    private void openOutside(Uri u) {
        try { Intent i = new Intent(Intent.ACTION_VIEW, u); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(i); }
        catch (Exception e) { /* nothing on the phone can open it */ }
    }

    private void showOffline(String why) {
        errorShown = true;
        String html = "<html><head><meta name=viewport content='width=device-width,initial-scale=1'><style>"
            + "body{margin:0;min-height:100vh;display:flex;flex-direction:column;justify-content:center;gap:14px;padding:40px 28px;box-sizing:border-box;background:#F6F0E4;color:#2B2521;font-family:sans-serif}"
            + "h1{font:600 32px Georgia,serif;margin:0;color:#8A2E28}p{margin:0;color:#4A403A;font-size:15px;line-height:1.5}"
            + "button{align-self:stretch;border:0;border-radius:10px;background:#8A2E28;color:#FFF8F0;font-weight:600;font-size:15px;height:50px}"
            + "label{font-size:12px;font-weight:600;color:#4A403A;display:flex;flex-direction:column;gap:6px;margin-top:22px}"
            + "input{font-size:16px;color:#2B2521;background:#FFFCF5;border:1px solid #DDD2C0;border-radius:10px;height:48px;padding:0 14px}"
            + ".s{background:none;color:#2B2521;border:1px solid #CFC2AC}</style></head><body>"
            + "<h1>Quire</h1><p>Can’t reach your Quire right now. Check Wi‑Fi or mobile data, then try again.</p><p style='font-size:12px;color:#675C52'>" + esc(why) + "</p>"
            + "<button onclick=\"location.href=" + JSONObject.quote(server() + "/") + "\">Try again</button>"
            + "<label>Quire server<input id=sv value=" + JSONObject.quote(server()).replace("'", "&#39;") + " autocapitalize=none spellcheck=false></label>"
            + "<button class=s onclick=\"QuireNative.setServer(document.getElementById('sv').value)\">Use this server</button>"
            + "</body></html>";
        web.loadDataWithBaseURL("about:blank", html, "text/html", "utf-8", null);
    }
    private static String esc(String s) { return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"); }

    /** Called from the web app as window.QuireNative. */
    class Bridge {
        @JavascriptInterface public String version() { return BuildInfo.VERSION; }
        @JavascriptInterface public void setTheme(final boolean dark) { ui.post(new Runnable() { public void run() { bars(dark); } }); }
        @JavascriptInterface public void setServer(String s) {
            String v = s == null ? "" : s.trim().replaceAll("/+$", "");
            if (!v.matches("^https?://[^\\s/]+(:\\d+)?$")) v = DEFAULT_SERVER;
            getSharedPreferences("quire", MODE_PRIVATE).edit().putString("server", v).apply();
            final String go = v + "/";
            ui.post(new Runnable() { public void run() { errorShown = false; web.clearHistory(); web.loadUrl(go); } });
        }
    }
}
