package com.tianzige.bishun;

import android.content.Context;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;

import java.util.Locale;

/**
 * 基于 Android 系统内置 TextToSpeech 的离线中文点读与听写报读桥接。
 */
public class TtsBridge {

    private TextToSpeech tts;
    private volatile boolean ready = false;

    public TtsBridge(Context context) {
        try {
            tts = new TextToSpeech(context.getApplicationContext(), status -> {
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    int langResult = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                    if (langResult == TextToSpeech.LANG_MISSING_DATA
                            || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                        langResult = tts.setLanguage(Locale.CHINESE);
                    }
                    if (langResult != TextToSpeech.LANG_MISSING_DATA
                            && langResult != TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts.setSpeechRate(0.84f);
                        tts.setPitch(1.0f);
                        ready = true;
                    }
                }
            });
        } catch (Throwable ignored) {
            ready = false;
        }
    }

    @JavascriptInterface
    public boolean isReady() {
        return ready && tts != null;
    }

    @JavascriptInterface
    public boolean speak(String text) {
        if (!ready || tts == null || text == null || text.trim().isEmpty()) {
            return false;
        }
        try {
            tts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, "tianzige_" + System.currentTimeMillis());
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public void stop() {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Throwable ignored) {
            }
        }
    }

    public void destroy() {
        ready = false;
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Throwable ignored) {
            }
            tts = null;
        }
    }
}
