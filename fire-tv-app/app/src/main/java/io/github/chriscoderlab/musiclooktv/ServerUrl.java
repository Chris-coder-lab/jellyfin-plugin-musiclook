package io.github.chriscoderlab.musiclooktv;

import java.net.URI;

/** Macht aus der Eingabe die Adresse des Jellyfin-Servers (ohne /web und ohne Schraegstrich am Ende). */
public final class ServerUrl {
    private ServerUrl() { }

    /** Gibt die bereinigte Serveradresse zurueck oder null, wenn die Eingabe keine brauchbare http(s)-Adresse ist. */
    public static String normalize(String input) {
        if (input == null) return null;
        String s = input.trim();
        if (s.isEmpty()) return null;
        if (!s.contains("://")) s = "http://" + s;
        try {
            URI u = new URI(s);
            String scheme = u.getScheme();
            if (u.getHost() == null || scheme == null || !(scheme.equals("http") || scheme.equals("https"))) return null;
        } catch (Exception e) {
            return null;
        }
        int hash = s.indexOf('#');
        if (hash >= 0) s = s.substring(0, hash);
        s = s.replaceFirst("/web(/.*)?$", "");
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        return s;
    }
}
