package io.github.chriscoderlab.musiclooktv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;

/**
 * Rahmen fuer die Jellyfin-Weboberflaeche auf dem Fire TV. Das Music-Look-Plugin schaltet beim User-Agent-Zusatz
 * "MusicLookTV" den TV-Modus ein (Steuerkreuz, Fokus, Medientasten). Die App speichert nur die Serveradresse auf dem Geraet.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "musiclook";
    private static final String KEY_URL = "url";

    private FrameLayout root;
    private WebView web;
    private boolean errorShown;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#121212"));
        setContentView(root);
        String url = prefs().getString(KEY_URL, "");
        if (url.isEmpty()) {
            askUrl("");
        } else {
            open(url);
        }
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    private void askUrl(String current) {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint(R.string.ask_hint);
        input.setText(current);
        new AlertDialog.Builder(this)
                .setTitle(R.string.ask_title)
                .setMessage(R.string.ask_message)
                .setView(input)
                .setCancelable(false)
                .setPositiveButton(R.string.ok, (d, w) -> {
                    String url = ServerUrl.normalize(input.getText().toString());
                    if (url == null) {
                        android.widget.Toast.makeText(this, R.string.bad_url, android.widget.Toast.LENGTH_LONG).show();
                        askUrl(input.getText().toString());
                        return;
                    }
                    prefs().edit().putString(KEY_URL, url).apply();
                    open(url);
                })
                .setNegativeButton(R.string.cancel, (d, w) -> {
                    if (prefs().getString(KEY_URL, "").isEmpty()) finish();
                })
                .show();
    }

    private void open(String server) {
        errorShown = false;
        if (web == null) {
            web = new WebView(this);
            web.setBackgroundColor(Color.parseColor("#121212"));
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false);   // Musik darf ohne Antippen starten (es gibt keinen Touchscreen)
            s.setUserAgentString(s.getUserAgentString() + " MusicLookTV/" + BuildConfig.VERSION_NAME);
            web.setWebChromeClient(new WebChromeClient());
            web.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    return false;   // alles bleibt im Rahmen
                }

                @Override
                public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                    if (r.isForMainFrame()) showError();
                }
            });
            root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.requestFocus();
        }
        web.loadUrl(server + "/web/index.html");
    }

    private void showError() {
        if (errorShown) return;
        errorShown = true;
        new AlertDialog.Builder(this)
                .setTitle(R.string.error_title)
                .setMessage(prefs().getString(KEY_URL, ""))
                .setCancelable(false)
                .setPositiveButton(R.string.retry, (d, w) -> open(prefs().getString(KEY_URL, "")))
                .setNeutralButton(R.string.change, (d, w) -> askUrl(prefs().getString(KEY_URL, "")))
                .setNegativeButton(R.string.quit, (d, w) -> finish())
                .show();
    }

    private static String mediaCommand(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return "playpause";
            case KeyEvent.KEYCODE_MEDIA_PLAY: return "play";
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return "pause";
            case KeyEvent.KEYCODE_MEDIA_NEXT: return "next";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: return "prev";
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return "fwd";
            case KeyEvent.KEYCODE_MEDIA_REWIND: return "rew";
            default: return null;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        String cmd = mediaCommand(e.getKeyCode());
        if (cmd != null && web != null) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
                web.evaluateJavascript("window.MusicLookTV&&window.MusicLookTV.media('" + cmd + "')", null);
            }
            return true;   // die Seite bekommt Medientasten nur ueber diesen Aufruf (sonst doppelt)
        }
        if (e.getKeyCode() == KeyEvent.KEYCODE_MENU && e.getAction() == KeyEvent.ACTION_UP && web != null) {
            askUrl(prefs().getString(KEY_URL, ""));
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        // Erst schliesst Music Look, was offen ist (Dialog, Menue, grosse Wiedergabe); sonst eine Seite zurueck, zuletzt beenden.
        web.evaluateJavascript("(window.MusicLookTV&&window.MusicLookTV.back())===true", value -> {
            if ("true".equals(value)) return;
            if (web.canGoBack()) web.goBack(); else finish();
        });
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
