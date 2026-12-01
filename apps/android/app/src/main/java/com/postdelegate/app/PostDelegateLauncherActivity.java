package com.postdelegate.app;

import android.content.Intent;
import android.net.Uri;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

public final class PostDelegateLauncherActivity extends LauncherActivity {
    @Override
    protected Uri getUrlForIntent(Intent intent) {
        Uri uri = intent.getData();
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || uri == null
                || !"https".equalsIgnoreCase(uri.getScheme())) {
            return null;
        }

        String authority = uri.getEncodedAuthority();
        if (!"app.postdelegate.com".equalsIgnoreCase(authority)
                && !"app.postdelegate.com:443".equalsIgnoreCase(authority)) {
            return null;
        }

        if ("android-twa".equals(uri.getQueryParameter("source"))) {
            return uri;
        }

        // An App Link can be the first launch, before the Android tab has opened.
        String query = uri.getEncodedQuery();
        String sourceQuery = "source=android-twa";
        if (query != null && !query.isEmpty()) {
            sourceQuery += "&" + query;
        }
        return uri.buildUpon().encodedQuery(sourceQuery).build();
    }
}
