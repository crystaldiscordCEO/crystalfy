package app.crystalfy.player;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

final class Net {
    private static final Set<String> HOSTS = Set.of(
            "api.soundcloud.com",
            "secure.soundcloud.com",
            "soundcloud.com",
            "on.soundcloud.com",
            "open.spotify.com",
            "spotify.link",
            "music.apple.com",
            "api.music.yandex.net",
            "musicbrainz.org",
            "www.youtube.com");
    private static final String AGENT = "Crystalfy/" + BuildConfig.VERSION_NAME + " (+https://github.com/crystaldiscordCEO/crystalfy)";

    private Net() {}

    static HttpURLConnection open(String address) throws IOException {
        HttpURLConnection link = (HttpURLConnection) new URL(address).openConnection();
        link.setConnectTimeout(8000);
        link.setReadTimeout(15000);
        link.setRequestProperty("User-Agent", AGENT);
        return link;
    }

    static byte[] read(InputStream from) throws IOException {
        if (from == null) return new byte[0];
        try (InputStream in = from; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] part = new byte[16384];
            for (int size; (size = in.read(part)) > 0; ) out.write(part, 0, size);
            return out.toByteArray();
        }
    }

    static JSONObject fetch(JSONObject request) throws IOException, JSONException {
        URL url = new URL(request.getString("url"));
        if (!"https".equals(url.getProtocol()) || !HOSTS.contains(url.getHost())) {
            throw new IOException("host " + url.getHost() + " is not allowed");
        }
        HttpURLConnection link = open(url.toString());
        try {
            link.setRequestMethod(request.optString("method", "GET"));
            JSONObject headers = request.optJSONObject("headers");
            if (headers != null) {
                for (Iterator<String> names = headers.keys(); names.hasNext(); ) {
                    String name = names.next();
                    link.setRequestProperty(name, headers.getString(name));
                }
            }
            String body = request.optString("body", "");
            if (!body.isEmpty()) {
                link.setDoOutput(true);
                link.getOutputStream().write(body.getBytes(StandardCharsets.UTF_8));
            }
            int status = link.getResponseCode();
            byte[] data = read(status >= 400 ? link.getErrorStream() : link.getInputStream());
            String type = link.getContentType();
            return new JSONObject()
                    .put("status", status)
                    .put("url", link.getURL().toString())
                    .put("contentType", type == null ? "" : type)
                    .put("body", new String(data, StandardCharsets.UTF_8));
        } finally {
            link.disconnect();
        }
    }
}
