package com.plcfactory.game;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Runs the same PLC Factory web game as the PC version, from files inside the app (works offline). */
public class MainActivity extends Activity {
  private WebView web;
  private ValueCallback<Uri[]> pickCb;
  private static final int PICK = 7;

  /** Lets the game save an exported save file to Downloads (blob downloads don't work in a WebView). */
  public class SaveBridge {
    @JavascriptInterface public boolean save(String name, String text) {
      try {
        ContentValues v = new ContentValues();
        v.put(MediaStore.Downloads.DISPLAY_NAME, name);
        v.put(MediaStore.Downloads.MIME_TYPE, "application/json");
        Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (u == null) return false;
        try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(text.getBytes(StandardCharsets.UTF_8)); }
        return true;
      } catch (Exception e) { return false; }
    }
  }

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);          // saves (localStorage)
    s.setAllowFileAccess(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setTextZoom(100);                     // ignore the phone's font size setting so the layout fits
    web.setWebViewClient(new WebViewClient());
    web.addJavascriptInterface(new SaveBridge(), "AndroidSave");
    // "Import save file" opens the phone's file picker.
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (pickCb != null) pickCb.onReceiveValue(null);
        pickCb = cb;
        Intent i = new Intent(Intent.ACTION_GET_CONTENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("*/*");
        try { startActivityForResult(i, PICK); } catch (Exception e) { pickCb = null; return false; }
        return true;
      }
    });
    web.setBackgroundColor(0xFF12181D);
    setContentView(web);
    if (b != null) web.restoreState(b); else web.loadUrl("file:///android_asset/www/index.html");
    hideBars();
  }

  private void hideBars() {
    WindowInsetsController c = getWindow().getInsetsController();
    if (c != null) {
      c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
      c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
  }

  @Override protected void onActivityResult(int req, int res, Intent data) {
    super.onActivityResult(req, res, data);
    if (req == PICK && pickCb != null) {
      pickCb.onReceiveValue(res == RESULT_OK && data != null && data.getData() != null ? new Uri[]{ data.getData() } : null);
      pickCb = null;
    }
  }

  @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f) hideBars(); }
  @Override protected void onSaveInstanceState(Bundle o) { super.onSaveInstanceState(o); web.saveState(o); }
  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); }

  // Back button: close the programming terminal if it is open, otherwise leave the game.
  @Override public void onBackPressed() {
    web.evaluateJavascript("(function(){var g=window.PLCF&&PLCF.game;if(g&&document.body.classList.contains('term')){g.closeTerm();return 'closed';}var m=window.PLCF&&PLCF.menu;if(m&&!PLCF.menuOpen){m.pause();return 'closed';}return 'exit';})()",
      r -> { if (r == null || !r.contains("closed")) finish(); });
  }
}
