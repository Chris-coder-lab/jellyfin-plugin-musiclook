# Music Look für Fire TV

Kleine Android-App für Fire-TV-Geräte mit **Fire OS** (z. B. Fire TV Stick 4K Max, 4K, Lite, Fire TV Cube). Sie öffnet die Jellyfin-Weboberfläche deines Servers in einem WebView, und das Music-Look-Plugin schaltet dort den **TV-Modus** ein (Bedienung mit Steuerkreuz, Auswahltaste, Zurück- und Medientasten).

Die App speichert nur die Serveradresse auf dem Gerät. Alles andere ist Jellyfin im WebView.

**Nicht für Fire TV Sticks mit Vega OS** (z. B. Fire TV Stick 4K Select): Dort laufen keine Android-APKs.

## Voraussetzungen

- Das Music-Look-Plugin ab Version 3.0.0.0 ist auf deinem Jellyfin-Server installiert.
- Entwickleroptionen sichtbar machen: Einstellungen → Mein Fire TV → Info, dann 7× auf den Gerätenamen drücken.
- Einstellungen → Mein Fire TV → Entwickleroptionen → „Unbekannte Apps installieren“ für die App einschalten, mit der du den APK installierst (z. B. Downloader). Bei Fire OS 6 und älter heißt die Einstellung „Apps unbekannter Herkunft“.

## Installieren (Sideloading)

1. APK aus dem Release `firetv-vX.Y.Z` herunterladen.
2. Auf den Stick bringen, z. B. mit der App „Downloader“ (Adresse des APK eintippen) oder per `adb install MusicLook-FireTV-X.Y.Z.apk`.
3. „Music Look“ unter „Meine Apps & Kanäle“ öffnen und die Serveradresse eingeben, z. B. `http://192.168.1.10:8096`.

Die Adresse ändern: Menütaste der Fernbedienung (sofern das Gerät sie an Apps weitergibt), oder die App-Daten unter Einstellungen → Anwendungen löschen. Ist der Server nicht erreichbar, fragt die App von selbst.

## Bedienung

| Taste | Wirkung |
|---|---|
| Steuerkreuz | Fokus bewegen |
| Auswahl | öffnen / abspielen |
| Zurück | Dialog oder Vollbild-Player schließen, sonst eine Seite zurück, zuletzt beenden |
| Play/Pause, Titel weiter, Titel zurück | steuern die Wiedergabe von Music Look |
| Vor-/Zurückspulen | 15 Sekunden springen |

## Selbst bauen

Der Build läuft über GitHub Actions (`.github/workflows/firetv.yml`): ein Tag `firetv-v1.0.0` baut den APK und legt ihn an ein Release. Lokal: Android SDK, JDK 17 und Gradle 8.9 installieren, dann `gradle assembleDebug` in diesem Ordner.

## Grenzen

- HTTP im lokalen Netz ist erlaubt. Zertifikatsfehler bei HTTPS werden nicht übergangen: der Server braucht ein gültiges Zertifikat oder du nutzt HTTP.
- Video-Vollbild ist nicht umgesetzt; die App ist für Musik gedacht.
