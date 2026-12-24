package app.crystalfy.player;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://" + WebViewAssetLoader.DEFAULT_DOMAIN;
    private static final String SOUNDCLOUD = "https://w.soundcloud.com";
    private static final int PICK = 1;

    private final ExecutorService work = Executors.newFixedThreadPool(8);
    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> picking;
    private boolean asked;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.night));
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            pad(insets);
            return insets;
        });
        setContentView(root);
        PlayerService.remote = (name, value) -> runOnUiThread(() -> emit(name, value));
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, () -> emit("back", null));
        }
        build();
    }

    private void pad(WindowInsets insets) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets edge = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            root.setPadding(edge.left, edge.top, edge.right, edge.bottom);
        } else {
            root.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
        }
    }

    private void build() {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web = new SteadyWebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setTextZoom(100);

        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assets.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() || request.getUrl().toString().startsWith(ORIGIN + "/")) return false;
                browse(request.getUrl());
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                root.removeView(view);
                view.destroy();
                build();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
                if (picking != null) picking.onReceiveValue(null);
                picking = done;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(typeOf(params.getAcceptTypes()));
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(pick, PICK);
                } catch (ActivityNotFoundException e) {
                    picking = null;
                    return false;
                }
                return true;
            }
        });
        WebViewCompat.addWebMessageListener(web, "CrystalAndroid", Set.of(ORIGIN), (view, message, source, isMain, reply) -> {
            if (isMain && message.getData() != null) receive(message.getData(), reply);
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, asset("app/js/soundcloud-frame.js"), Set.of(SOUNDCLOUD));
        }
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(ORIGIN + "/app/index.html");
    }

    private String asset(String path) {
        try {
            return new String(Net.read(getAssets().open(path)), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String typeOf(String[] accepted) {
        String first = accepted.length == 0 || accepted[0] == null ? "" : accepted[0].split(",")[0].trim();
        if (!first.contains("/")) return "*/*";
        for (String type : accepted) if (!type.startsWith(first.substring(0, first.indexOf('/')))) return "*/*";
        return first.substring(0, first.indexOf('/')) + "/*";
    }

    private void receive(String text, JavaScriptReplyProxy reply) {
        try {
            JSONObject message = new JSONObject(text);
            int id = message.getInt("id");
            String command = message.getString("cmd");
            JSONObject args = message.getJSONObject("args");
            switch (command) {
                case "fetch" -> later(id, reply, () -> Net.fetch(args));
                case "save" -> later(id, reply, () -> save(args.getString("name"), Base64.decode(args.getString("data"), Base64.DEFAULT)));
                case "device" -> answer(id, reply, Build.MANUFACTURER + " " + Build.MODEL, null);
                case "open" -> {
                    browse(Uri.parse(args.getString("url")));
                    answer(id, reply, null, null);
                }
                case "playing" -> {
                    if (args.optBoolean("playing")) askForNotes();
                    PlayerService.show(this, args);
                    answer(id, reply, null, null);
                }
                case "bars" -> {
                    paintBars(Color.parseColor(args.getString("color")), args.optBoolean("light"));
                    answer(id, reply, null, null);
                }
                case "leave" -> {
                    moveTaskToBack(true);
                    answer(id, reply, null, null);
                }
                default -> answer(id, reply, null, "unknown command " + command);
            }
        } catch (JSONException | IllegalArgumentException e) {
            android.util.Log.w("Crystalfy", "message", e);
        }
    }

    private interface Job {
        Object run() throws Exception;
    }

    private void later(int id, JavaScriptReplyProxy reply, Job job) {
        work.execute(() -> {
            Object value = null;
            String error = null;
            try {
                value = job.run();
            } catch (Exception e) {
                error = String.valueOf(e.getMessage());
            }
            Object result = value;
            String problem = error;
            runOnUiThread(() -> answer(id, reply, result, problem));
        });
    }

    private void answer(int id, JavaScriptReplyProxy reply, Object value, String error) {
        try {
            reply.postMessage(new JSONObject().put("id", id).put("value", value).put("error", error).toString());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void emit(String name, Object value) {
        if (web == null) return;
        String number = value instanceof Number ? value.toString() : "undefined";
        web.evaluateJavascript("window.CrystalShell?.emit(" + JSONObject.quote(name) + "," + number + ")", null);
    }

    private String save(String name, byte[] data) throws IOException {
        if (!name.matches("[A-Za-z0-9_-][A-Za-z0-9._-]{0,75}\\.(png|json)")) throw new IOException("имя файла");
        if (Build.VERSION.SDK_INT < 29) {
            File file = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), name);
            try (OutputStream out = new FileOutputStream(file)) {
                out.write(data);
            }
            return file.getPath();
        }
        ContentValues about = new ContentValues();
        about.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        about.put(MediaStore.MediaColumns.MIME_TYPE, name.endsWith(".png") ? "image/png" : "application/json");
        Uri file = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about);
        if (file == null) throw new IOException("нет места для файла");
        try (OutputStream out = getContentResolver().openOutputStream(file)) {
            if (out == null) throw new IOException("файл не открылся");
            out.write(data);
        }
        return name;
    }

    private void browse(Uri url) {
        if (!"https".equals(url.getScheme()) && !"http".equals(url.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            android.util.Log.w("Crystalfy", "browser", e);
        }
    }

    private void askForNotes() {
        if (asked || Build.VERSION.SDK_INT < 33) return;
        asked = true;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 0);
        }
    }

    private void paintBars(int color, boolean light) {
        root.setBackgroundColor(color);
        if (Build.VERSION.SDK_INT >= 30) {
            int bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(light ? bars : 0, bars);
        } else {
            int bars = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            int now = root.getSystemUiVisibility();
            root.setSystemUiVisibility(light ? now | bars : now & ~bars);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK || picking == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                files = new Uri[] {data.getData()};
            }
        }
        picking.onReceiveValue(files);
        picking = null;
    }

    @SuppressLint("GestureBackNavigation")
    @Override
    public void onBackPressed() {
        emit("back", null);
    }

    @Override
    protected void onStart() {
        super.onStart();
        emit("shown", null);
    }

    @Override
    protected void onStop() {
        emit("hidden", null);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        PlayerService.remote = null;
        stopService(new Intent(this, PlayerService.class));
        work.shutdownNow();
        root.removeAllViews();
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
