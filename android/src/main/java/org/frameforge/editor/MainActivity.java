package org.frameforge.editor;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.*;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/** Offline WebView runtime. Only files packaged with this APK are served. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net", ORIGIN = "https://" + HOST;
    private static final int PICK = 42, MIC = 43;
    private WebView web;
    private FrameLayout content;
    private ValueCallback<Uri[]> chooser;
    private PermissionRequest mic;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private final SaveBridge save = new SaveBridge();

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if(android.os.Build.VERSION.SDK_INT>=30)getWindow().setDecorFitsSystemWindows(false);
        content = new FrameLayout(this);
        content.setBackgroundColor(Color.rgb(16, 17, 24));
        content.setOnApplyWindowInsetsListener((v, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left,bars.top,bars.right,Math.max(bars.bottom,ime.bottom));
            }
            return insets;
        });
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(16, 17, 24));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // Required for the system picker.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setUserAgentString(settings.getUserAgentString() + " FrameforgeAndroid/0.3.1");
        WebView.setWebContentsDebuggingEnabled(false);
        web.addJavascriptInterface(save, "FrameforgeAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !isLocal(r.getUrl()); }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri uri = r.getUrl();
                String scheme = uri.getScheme();
                if ("blob".equals(scheme) || "data".equals(scheme) || "content".equals(scheme)) return null;
                if (!isLocal(uri) || !"GET".equals(r.getMethod())) return missing(403, "Forbidden");
                String path = uri.getPath();
                if (path == null || path.contains("..") || path.contains("\\")) return missing(404, "Not Found");
                if (path.equals("/")) path = "/index.html";
                try {
                    String type = mime(path);
                    Map<String,String> headers = new HashMap<>();
                    headers.put("X-Content-Type-Options", "nosniff");
                    headers.put("Cache-Control", "no-store");
                    headers.put("Content-Security-Policy", "default-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob: data:; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'");
                    return new WebResourceResponse(type, type.startsWith("text/") || type.equals("application/javascript") ? "UTF-8" : null, 200, "OK", headers, getAssets().open("web" + path));
                } catch (IOException e) { return missing(404, "Not Found"); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                ArrayList<String> types = new ArrayList<>();
                for (String item : params.getAcceptTypes()) for (String raw : item.split(",")) {
                    String t=raw.trim(); if(t.contains("/")) types.add(t); else if(t.equals(".json")) types.add("application/json");
                }
                if(!types.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(i,PICK); } catch (Exception e) { chooser.onReceiveValue(null); chooser=null; }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!isLocal(request.getOrigin())) { request.deny(); return; }
                    boolean audio=false;
                    for(String r:request.getResources()) if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) audio=true;
                    if(!audio) {request.deny();return;}
                    if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED) request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    else { if(mic!=null) mic.deny();mic=request; requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MIC); }
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) { if(mic==request) mic=null; }
            @Override public void onShowCustomView(View view, CustomViewCallback callback) {
                if(fullscreen!=null){callback.onCustomViewHidden();return;} fullscreen=view; fullscreenCallback=callback;web.setVisibility(View.GONE);content.addView(view,new FrameLayout.LayoutParams(-1,-1));
            }
            @Override public void onHideCustomView() { hideFullscreen(); }
        });
        web.setDownloadListener((url,userAgent,disposition,mime,length) -> Toast.makeText(this,"Use the editor’s Export or Save file button",Toast.LENGTH_SHORT).show());
        content.addView(web, new FrameLayout.LayoutParams(-1,-1));setContentView(content);
        web.loadUrl(ORIGIN + "/index.html");
    }
    private static boolean isLocal(Uri u) {return u!=null && "https".equals(u.getScheme()) && HOST.equals(u.getHost()) && (u.getPort()==-1||u.getPort()==443);}
    private static String mime(String path) {
        if(path.endsWith(".html"))return "text/html";if(path.endsWith(".js")||path.endsWith(".mjs"))return "application/javascript";if(path.endsWith(".css"))return "text/css";if(path.endsWith(".json"))return "application/json";if(path.endsWith(".wasm"))return "application/wasm";if(path.endsWith(".svg"))return "image/svg+xml";return "application/octet-stream";
    }
    private static WebResourceResponse missing(int code,String msg) {return new WebResourceResponse("text/plain","UTF-8",code,msg,java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if(request!=PICK||chooser==null)return; ArrayList<Uri> uris=new ArrayList<>();
        if(result==RESULT_OK&&data!=null){ClipData list=data.getClipData();if(list!=null)for(int n=0;n<list.getItemCount();n++)uris.add(list.getItemAt(n).getUri());else if(data.getData()!=null)uris.add(data.getData());}
        ValueCallback<Uri[]> callback=chooser;chooser=null;callback.onReceiveValue(uris.isEmpty()?null:uris.toArray(new Uri[0]));
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(request==MIC&&mic!=null){PermissionRequest p=mic;mic=null;if(results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)p.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});else p.deny();}}
    private void hideFullscreen(){if(fullscreen==null)return;content.removeView(fullscreen);fullscreen=null;web.setVisibility(View.VISIBLE);if(fullscreenCallback!=null)fullscreenCallback.onCustomViewHidden();fullscreenCallback=null;}
    @Override public void onBackPressed(){if(fullscreen!=null){hideFullscreen();return;} super.onBackPressed();}
    @Override protected void onDestroy(){save.abortAll();if(chooser!=null)chooser.onReceiveValue(null);if(mic!=null)mic.deny();if(web!=null){web.removeJavascriptInterface("FrameforgeAndroid");web.destroy();}super.onDestroy();}

    private static final class Job { Uri uri; OutputStream stream; long expected,written; Job(Uri u,OutputStream s,long size){uri=u;stream=s;expected=size;} }
    /** Streaming JS-to-MediaStore bridge; no storage permission or arbitrary file access. */
    final class SaveBridge {
        private final HashMap<String,Job> jobs=new HashMap<>();
        @JavascriptInterface public String begin(String name,String mime,long size) {
            synchronized(jobs) {
                if(size<=0||size>1024L*1024L*1024L||jobs.size()>=2)return "ERROR:Invalid export size or another export is running";
                String safe=name.replaceAll("[\\\\/\\p{Cntrl}:*?\"<>|]","_").trim();if(safe.length()>150)safe=safe.substring(0,150);if(safe.isEmpty()||safe.startsWith("."))safe="Frameforge-"+safe;
                String type=mime.split(";",2)[0].toLowerCase(Locale.ROOT);if(!(type.startsWith("video/")||type.startsWith("audio/")||type.equals("application/json")||type.equals("text/plain")||type.equals("application/octet-stream")))return "ERROR:Unsupported export type";
                Uri uri=null;
                try{ContentValues values=new ContentValues();values.put(MediaStore.Downloads.DISPLAY_NAME,safe);values.put(MediaStore.Downloads.MIME_TYPE,type);values.put(MediaStore.Downloads.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/Frameforge");values.put(MediaStore.Downloads.IS_PENDING,1);uri=getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);if(uri==null)throw new IOException("Cannot create download");OutputStream stream=getContentResolver().openOutputStream(uri,"w");if(stream==null)throw new IOException("Cannot open download");String id=UUID.randomUUID().toString();jobs.put(id,new Job(uri,stream,size));return id;}catch(Exception e){if(uri!=null)try{getContentResolver().delete(uri,null,null);}catch(Exception ignored){}return "ERROR:Could not create download";}
            }
        }
        @JavascriptInterface public String append(String id,String data){synchronized(jobs){Job j=jobs.get(id);if(j==null)return "ERROR:Download is closed";try{if(data.length()>400000)throw new IOException("Chunk too large");byte[] bytes=Base64.decode(data,Base64.DEFAULT);if(j.written+bytes.length>j.expected)throw new IOException("Invalid byte count");j.stream.write(bytes);j.written+=bytes.length;return "OK";}catch(Exception e){abort(id);return "ERROR:Could not write download";}}}
        @JavascriptInterface public String finish(String id){synchronized(jobs){Job j=jobs.get(id);if(j==null)return "ERROR:Download is closed";try{if(j.written!=j.expected)throw new IOException("Incomplete file");j.stream.close();ContentValues v=new ContentValues();v.put(MediaStore.Downloads.IS_PENDING,0);if(getContentResolver().update(j.uri,v,null,null)<1)throw new IOException("Could not publish download");jobs.remove(id);return "OK";}catch(Exception e){abort(id);return "ERROR:Could not finalize download";}}}
        @JavascriptInterface public void abort(String id){synchronized(jobs){Job j=jobs.remove(id);if(j==null)return;try{j.stream.close();}catch(Exception ignored){}try{getContentResolver().delete(j.uri,null,null);}catch(Exception ignored){}}}
        void abortAll(){synchronized(jobs){for(String id:new ArrayList<>(jobs.keySet()))abort(id);}}
    }
}
