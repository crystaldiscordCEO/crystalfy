package app.crystalfy.player;

import android.content.Context;
import android.view.View;
import android.webkit.WebView;

final class SteadyWebView extends WebView {
    SteadyWebView(Context context) {
        super(context);
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        super.onWindowVisibilityChanged(View.VISIBLE);
    }
}
