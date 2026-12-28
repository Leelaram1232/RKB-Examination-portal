package online.rkbexamination.admin;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;

import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

/** Shows the admin pages of the exam portal. The pages come from the website, so they are always up to date. */
public class MainActivity extends BridgeActivity {

    static final String SITE = "https://rkb-examination-portal.vercel.app";
    private static final String SHARED_PAGE = "/admin/questions/ai-assistant?shared=1";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PortalAppPlugin.class);
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        keepClearOfBars();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                goBack();
            }
        });

        // Opened again from the list of recent apps: the old link is not followed a second time.
        boolean again = savedInstanceState != null
            || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        String page = again ? null : pageFor(getIntent());
        if (page != null) getBridge().getWebView().loadUrl(SITE + page);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String page = pageFor(intent);
        if (page == null) return;
        String to = JSONObject.quote(page);
        // Without the page being loaded again, if the portal is already on the screen.
        getBridge().getWebView().evaluateJavascript(
            "window.rkbOpen ? (window.rkbOpen(" + to + "), 1) : 0",
            done -> {
                if (!"1".equals(done)) getBridge().getWebView().loadUrl(SITE + page);
            });
    }

    /** The admin page a link or a shared file is for. Any app can send a link, so only admin pages are accepted. */
    private String pageFor(Intent intent) {
        if (intent == null) return null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            PortalAppPlugin.shared = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            return PortalAppPlugin.shared == null ? null : SHARED_PAGE;
        }
        Uri link = intent.getData();
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || link == null) return null;
        String path = link.getEncodedPath();
        if (path == null || !(path.equals("/admin") || path.startsWith("/admin/"))) return null;
        return link.getEncodedQuery() == null ? path : path + "?" + link.getEncodedQuery();
    }

    /** The page decides: it closes an open window, goes back, or says that this is the first page. */
    private void goBack() {
        WebView page = getBridge().getWebView();
        page.evaluateJavascript("window.rkbBack ? window.rkbBack() : 'leave'", answer -> {
            if ("\"leave\"".equals(answer)) moveTaskToBack(true);
        });
    }

    /** Android draws apps behind the clock, the navigation buttons and the keyboard. */
    private void keepClearOfBars() {
        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }
}
