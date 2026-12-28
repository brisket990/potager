package fr.xothiques.potager;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/** Ouvre la page d'un bac quand son étiquette est scannée (monpotager://bac/CODE). */
public class MainActivity extends BridgeActivity {

    private String codeEnAttente;
    private boolean pagePrete = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Une recréation de l'écran (rotation, retour) garde l'ancien lien : ne le suivre qu'au vrai démarrage.
        codeEnAttente = savedInstanceState == null ? codeDe(getIntent()) : null;
        if (getBridge() == null) return;
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView webView) {
                pagePrete = true;
                ouvrirBac();
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String code = codeDe(intent);
        if (code == null) return;
        codeEnAttente = code;
        if (pagePrete) ouvrirBac();
    }

    private void ouvrirBac() {
        if (codeEnAttente == null || getBridge() == null) return;
        String code = codeEnAttente;
        codeEnAttente = null;
        getBridge().eval("location.hash = '#bac=" + code + "'", null);
    }

    /** Code de l'étiquette, seulement s'il a la forme attendue : il est écrit tel quel dans la page. */
    private static String codeDe(Intent intent) {
        Uri lien = intent == null ? null : intent.getData();
        if (lien == null || !"monpotager".equals(lien.getScheme())) return null;
        String code = lien.getLastPathSegment();
        return code != null && code.matches("[A-Za-z0-9_-]{1,40}") ? code : null;
    }
}
