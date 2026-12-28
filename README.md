# Music Look – Spotify-Look für Jellyfin 10.11 und 12

[![Release](https://img.shields.io/github/v/release/Chris-coder-lab/jellyfin-plugin-musiclook?color=1ed760&label=Version)](https://github.com/Chris-coder-lab/jellyfin-plugin-musiclook/releases)
[![Downloads](https://img.shields.io/github/downloads/Chris-coder-lab/jellyfin-plugin-musiclook/total?color=1ed760&label=Downloads)](https://github.com/Chris-coder-lab/jellyfin-plugin-musiclook/releases)
[![Build](https://img.shields.io/github/actions/workflow/status/Chris-coder-lab/jellyfin-plugin-musiclook/build.yml?label=Build)](https://github.com/Chris-coder-lab/jellyfin-plugin-musiclook/actions)
![Jellyfin](https://img.shields.io/badge/Jellyfin-10.11_%7C_12.x-00a4dc)

**Music Look** ist ein Jellyfin-Plugin (Jellyfin 10.11.x und 12.x), das die Musik-Bibliothek deines Servers wie **Spotify** aussehen und sich so bedienen lässt – in der Web-Oberfläche, in der offiziellen Android-App und am Computer mit Seitenleiste, Kopfleiste mit Suche und Player-Leiste. Dazu: **Spotify-Playlists nach Jellyfin importieren**, Mixe, smarte Playlists, Genres, Statistik, Songtexte, Equalizer, Offline-Downloads, Teilen, Jam, **über 40 eigene Einstellungen**, ein **Musik-Import mit automatischen Tags** (Hörbücher auch in kurze Teile geteilt) und **„Weiter hören“ auf jedem Gerät**.

*English:* Music Look is a Jellyfin 10.11 and 12 plugin that turns your Jellyfin music library into a Spotify-style app (web, Android app, desktop layout). It imports Spotify playlists, builds mixes and smart playlists, shows lyrics, has an equalizer, offline downloads, playlist sharing, "Jam" sessions a server-side "continue listening" that works across devices, per-user settings and an importer that tags and files your own audio files (and can split long audiobooks). Alles Weitere unten auf Deutsch.

[Installieren](#installieren) · [Funktionen](#funktionen) · [Spotify-Playlist importieren](#spotify-playlist-importieren) · [Einstellungen](#einstellungen) · [Musik importieren](#musik-importieren) · [Fragen und Antworten](#fragen-und-antworten) · [Änderungen](CHANGELOG.md) · [Fehler melden](https://github.com/Chris-coder-lab/jellyfin-plugin-musiclook/issues/new/choose)

## So sieht es aus
*Beispieldaten aus der Testumgebung des Projekts (erfundene Titel, Platzhalter-Cover) – auf deinem Server siehst du deine eigene Musik und deine echten Cover.*

<p align="center">
  <img src="docs/screenshots/desktop-player.png" alt="Computer-Ansicht: Seitenleiste mit Bibliothek, Playlist in der Mitte, laufender Titel rechts, Player-Leiste unten" width="100%">
</p>

| Start (Computer) | Weiterhören (Computer) |
| --- | --- |
| <img src="docs/screenshots/desktop-start.png" alt="Startseite am Computer"> | <img src="docs/screenshots/desktop-resume.png" alt="Weiterhören: die normale Wiedergabeleiste zeigt den zuletzt gehörten Titel"> |

| Handy: Start | Handy: Weiterhören | Handy: Player |
| --- | --- | --- |
| <img src="docs/screenshots/mobile-start.png" alt="Startseite am Handy" width="260"> | <img src="docs/screenshots/mobile-resume.png" alt="Weiter hören über der unteren Leiste" width="260"> | <img src="docs/screenshots/mobile-player.png" alt="Player am Handy" width="260"> |

## Auf einen Blick
- **Spotify-Look** für Handy, Tablet und Computer (ab 900 px Breite mit Seitenleiste, Kopfleiste und Player-Leiste), Start · Suche · Bibliothek, Chips Alle · Musik · Podcasts · Hörbücher.
- **Weiterhören:** Was läuft (samt Playlist, Position, Hörbuch-Kapitel), merkt sich dein Jellyfin-Konto auf dem Server. App geschlossen, anderes Gerät – der normale Player zeigt den zuletzt gehörten Titel, ein Druck auf Play macht genau dort weiter.
- **Spotify-Playlists importieren** (Link, Titel-Links, Spotify-Datenexport, CSV oder Liste), danach aktualisierbar.
- **Mixe, smarte Playlists, Genres, Statistik, Ähnliche Künstler, Einschlaf-Timer, M3U-Export/-Import.**
- **Player** mit Songtext (LRC/TXT), Warteschlange, Geräte-Wechsel, Geschwindigkeit, **10-Band-Equalizer**.
- **Playlists teilen**, Cover und Beschreibung für alle Benutzer, **Jam** (gemeinsame Warteschlange).
- **Downloads und Offline-Modus** direkt in der Jellyfin-Oberfläche (keine zusätzliche App).
- **Podcasts und Hörbücher** getrennt von der Musik, mit eigenen Abschnitten und Fortschritt.
- **Einstellungen je Benutzer** (Aussehen, Startseite, Player, Wiedergabe und mehr); Administratoren geben Vorgaben vor oder sperren sie.
- **Musik importieren** (Administratoren): eigene Dateien hochladen oder aus dem Eingangsordner nehmen, mit Tags und Cover versehen, als Künstler / Album / Titel ablegen; lange Hörbücher in Teile von höchstens 5 Minuten schneiden.

Alles Spotify-Ähnliche ist **nachgebaut für den eigenen Server** – das Plugin ist nicht von Spotify, es greift nur auf deine eigenen Musikdateien zu und kopiert keine Musik von Spotify (der Import gleicht die Titelliste mit deiner Bibliothek ab und übernimmt Name, Beschreibung und auf Wunsch das Cover).

## Neu in 3.9
- **Lange Playlists starten schneller:** Zuerst gehen nur wenige Titel an den Player, der Rest folgt, sobald Musik läuft.
- **Import überspringt vorhandene Titel:** in den Plugin-Einstellungen umstellbar auf „Nachfragen“ oder „Trotzdem importieren“.
- **Hörbücher vom Server aufteilen:** lange Hörbücher, die schon in Jellyfin liegen, auswählen und in kurze Teile schneiden lassen, auch mehrere nacheinander.
- **Lange Titel wandern** im Player und in den Listen von rechts nach links, bis alles zu lesen war, und beginnen von vorn.

## Neu in 3.8
- **Jam auf einem Gerät:** Die Musik läuft nur auf dem gewählten Gerät, am Anfang bei der Person, die die Jam gestartet hat. Alle anderen steuern mit: Pause, Weiter, Zurück, Spulen, Titel hinzufügen. Das wirkt sofort.
- **Gerät wählen:** Unter „Geräte“ stehen die Geräte der Jam. Gehört das gewählte Gerät jemand anderem, muss diese Person zustimmen.
- **Einladen und entfernen:** Wer die Jam gestartet hat, lädt Konten direkt ein und kann Personen entfernen. Beitreten geht auch mit Code, Link oder QR-Code.
- **Jam-Rechte je Konto:** Der Administrator legt fest, wer Jams starten, nur beitreten oder gar nicht nutzen darf.
- **Neustart von Jellyfin (3.8.1):** Music Look startet erst, wenn der Server ganz oben ist. Offene Seiten warten und machen danach von selbst weiter.

## Neu in 3.3 bis 3.7
- **Musik-Import erkennt mehr selbst (3.7):** Titel, die nicht in der Spotify-Liste stehen, werden bei Deezer gesucht und sichere Treffer übernommen, wenn der Online-Abgleich eingeschaltet ist. „Offene neu zuordnen“ prüft wartende Dateien ohne neues Hochladen.
- **Eigene Ordner (3.6):** Musik-, Hörbuch- und Podcastordner frei eingeben; Music Look prüft sofort, ob es den Ordner gibt und Jellyfin dort schreiben darf.
- **Einladungslink (3.5):** führt nach der Anmeldung direkt in die Jam.
- **Sofortiger Start (3.4):** Beim Öffnen steht gleich der letzte Stand der Seite da statt eines schwarzen Bildschirms.
- **Playlists (3.3):** Die ersten 40 Titel sind sofort abspielbar, doppelte Titel spielen richtig, und beim Verschieben zeigt eine Vorschau den Platz.

## Neu in 3.2
- **Zufall sichtbar:** Wer neben „Play“ auf Zufall tippt (Playlist, Album, Künstler), sieht den Knopf dort und im Player grün mit Punkt.
- **Lieblingssongs:** Zuletzt geherzt steht oben, und ein neues Herz bleibt auch nach Verlassen und erneutem Öffnen erhalten, selbst wenn der Titel gerade läuft.
- **Titelzeilen am Handy:** Der Künstler unter dem Titel ist kein Link mehr; ein Tipp auf die Zeile spielt den Titel. Zum Künstler geht es über das Drei-Punkte-Menü.
- **„Reinhören“ ist jetzt abschaltbar** und in der Vorgabe **aus** (Dashboard → Music Look, oder je Benutzer unter Einstellungen → Listen). Eingeschaltet ist der Knopf schmal, der grüne Play-Knopf behält am Handy seine Größe.
- **Browser folgt dem Handy:** Wird am Handy weitergehört, während Music Look im Browser offen ist, zeigt der Browser die laufende Wiedergabe mit nutzbaren Tasten.
- **[Einstellungsseite](#einstellungen)** mit Suche, Sperren durch den Administrator, Sichern und Einlesen.
- **[Musik importieren](#musik-importieren)** mit automatischen Tags und Teilen langer Hörbücher.

## Neu in 3.0 und 3.1
- **Jellyfin 10.11** wird neben 12 unterstützt.
- **Stabiler:** hängende Anfragen werden abgebrochen, gespeicherte Daten sicherer geschrieben, Notausgang zur klassischen Ansicht, verständlichere Fehlermeldungen.
- **Leistung messen:** Menüpunkt „Leistung“ unter „Protokoll (Fehlersuche)“.
- Alle Einzelheiten stehen im [Änderungsverlauf](CHANGELOG.md).

## Neu in 2.9
- **Jellyfins eigene Player-Leiste** (Startseite u. a.): Antippen öffnet jetzt Music Look statt der alten Wiedergabeseite.
- **Künstler direkt aus der Titelzeile** anklicken (wie beim Album); „Zurück“ führt an dieselbe Stelle.
- **Credits klickbar:** Interpret, Album und Genre öffnen die zugehörige Seite.
- **Songtext rechts** läuft am Computer jetzt mit und wechselt beim nächsten Titel; die Symbole für Songtext und Warteschlange leuchten grün, solange die Ansicht offen ist, und zeigen per Hinweistext, was sie tun.
- **Playlist für weitere Nutzer freigeben** klappt auch bei privaten Playlists (eine Anfrage statt Einzelaufrufen).
- **Jam mit QR-Code und Link:** „Jam starten“ legt die Jam an und zeigt sofort QR-Code und Einladungslink; wer ihn öffnet, ist ohne Eintippen dabei. Läuft schon eine Jam, heißt der Eintrag „Zur Jam hinzufügen“.
- **Nie Stille nach dem letzten Titel:** Gibt es keine passenden Titel zum Anhängen, kommt zufällige Musik aus deiner Bibliothek.
- **Genres ohne Doppelte:** Verschiedene Schreibweisen (Bindestrich, Groß-/Kleinschreibung, Akzente, „A/B“ gegen „B/A“) sind eine Karte.
- **Genre-Kacheln nach Farbe sortiert:** weicher Farbübergang von links oben nach rechts unten, Look der Kacheln wie zuvor.
- **Künstlerseite:** alle Alben (kein Limit 100), „Alle anzeigen“ bei langen Reihen, **Künstlern folgen** (erscheinen in „Deine Bibliothek“).
- **Admin-Werkzeug:** „Doppelte Dateien“ im Profilmenü (nur Administratoren), Spotify-Abgleich: auch „doppelt“ lässt sich verknüpfen, Songtext bleibt beim Titelwechsel offen.
- **Bibliotheksliste in eigener Reihenfolge** (Ziehen oder Alt + Pfeil, Neues unten, Künstler und Playlists gemischt), sichtbare Scrollbalken am Computer; richtiges Cover beim Spotify-Import.
- **2.9.4.0:** Playlist-Titel per Ziehen sortieren, Doppelte Dateien mit Größe und Löschen (mit Warnung), Hover-Scrollbalken, „Alle anzeigen“ rechts oben, „Reinhören“ bei Künstlern, Alben nach Folgennummer sortierbar, Such-Aliasse.

- **Lücken überspringen:** Stille am Anfang/Ende der Titel wird automatisch übersprungen (Schalter unter dem Equalizer); die Lücken misst eine geplante Aufgabe im Dashboard („Measure gaps at the start and end of tracks“, täglich 03:30).
- **Statistik mit Überspringen-Reiter:** zeigt, wann und wie schnell du Titel weiterschaltest (andere Konten nur als Zahl), und das Autoplay nutzt diese Daten für bessere Vorschläge.

- **Jam mit Teilnehmerliste:** Profilbilder, Fun Facts, Cover in der Warteschlange; Pause/Weiter gilt für alle in der Jam; die Jam endet automatisch, wenn nur noch eine Person übrig ist (abschaltbar).
- **Doppelte Dateien:** Auswahl, welche Datei gelöscht wird (auch mehrere), „Bleibt ↔ Wird gelöscht“, Pfad per Hover; ein leeres Album wird samt Cover und Ordner mitgelöscht.

## Auf dem Fire TV

Jellyfin-App auf dem Stick öffnen, am Handy in Music Look „Geräte wählen“ antippen und den Stick auswählen.

- Die App auf dem Stick behält ihr eigenes Aussehen, Music Look läuft darin nicht.
- Am echten Gerät ist das nicht getestet.
- Für Fire TV Sticks mit Vega OS gibt es noch keine offizielle Jellyfin-App.

## Neu in 2.8
- **Lautheit anheben:** Im Equalizer-Dialog (Aus · +4 dB wie Spotify · +7 dB laut), mit Begrenzer gegen Übersteuern. Standard: Aus.

## Neu in 2.7.1
- **Sofort-Anzeige:** Der angetippte Titel erscheint sofort im Mini-Player, ohne auf die Meldung der Sitzung zu warten.

## Neu in 2.7
- **Downloads einzeln entfernen:** „Download entfernen“ im Drei-Punkte-Menü jedes geladenen Titels, auch bei Titeln aus einer geladenen Liste.
- **Datei löschen** (Titel, Alben; mit Löschrecht) und **Metadaten bearbeiten** samt Bild ersetzen/entfernen (Titel, Alben, Künstler; nur Administratoren) direkt im Menü.
- **Spotify-Abgleich:** Ein von Hand aus der Playlist entfernter Titel gilt wieder als fehlend und wird neu gesucht; die entfernte Datei wird nicht erneut vorgeschlagen.
- **Importierte Playlists:** Nachgeladene Titel (Verknüpfen, Jetzt aktualisieren, Automatik) kommen an den Platz laut Spotify-Quelle statt ans Ende; andere Titel bleiben unverändert.
- **Falsche Aufnahmen:** „Falsche Aufnahme merken“ im Titelmenü legt den Titel in die Playlist „Falsche Aufnahmen“ (Name stimmt, Ton nicht), damit du siehst, was noch ersetzt werden muss.

## Neu in 2.6.1
- **Fernsteuerung nach Konto-Wechsel:** Meldet die Android-App Weboberfläche und Steuerkanal unter verschiedenen Geräte-Kennungen (nach Abmelden und Anmelden mit einem anderen Konto), findet das Plugin die Schwester-Sitzung und steuert darüber. Sonst spielt der Notweg. Saubere Abhilfe: Gerät im Dashboard entfernen, in der App abmelden, App beenden, neu anmelden.
- Kein WebSocket-Neuaufbau mehr (Jellyfin 12 lehnt `api_key` ab); der Notweg benutzt `ApiKey`.

## Neu in 2.6
- **Notweg, wenn die Fernsteuerung fehlt:** Meldet die Sitzung der Android-App keine Fernsteuerung, kommen Abspielbefehle nie an. Dann spielt das Plugin selbst direkt vom Server auf diesem Gerät und meldet die Wiedergabe an Jellyfin zurück. Im Protokoll stehen jetzt auch die WebSocket-Ereignisse mit Schließ-Code. Die eigentliche Ursache (z. B. Reverse-Proxy ohne WebSocket) lässt sich nur auf dem Server beheben.

## Neu in 2.5.1
- **Android-App: Titel starten wieder zuverlässiger.** Meldet die Sitzung der App keine Fernsteuerung (WebSocket stillgelegt), baut das Plugin die Verbindung neu auf und sagt es dir, statt nichts zu tun. „Weiter hören“ wartet nicht mehr fast eine Minute. Ein beobachtetes anderes Gerät wird erst gestoppt, wenn der neue Titel hier läuft.
- **Protokoll** schreibt schneller und nennt Sitzung, Fernsteuerung und WebSocket bei jedem Abspielen.

## Neu in 2.5
- **Hängender Titel / Zurückspringen behoben:** „Weiter hören“ wiederholt seine Versuche nicht mehr, wenn du inzwischen etwas anderes gestartet hast, und der Stand der Sitzung wird beim Start eines neuen Titels nicht mehr mit dem alten Titel überschrieben. Startet ein Titel nicht, wird die Sitzung gestoppt und der Befehl einmal wiederholt. Lässt sich ein gemerkter Titel zweimal nicht abspielen, springt „Weiter hören“ zum nächsten Titel (oder entfernt den Stand).
- **Protokoll (Fehlersuche)** im Menü: technische Ereignisse (Abspielen, Weiter hören, Verbindung, Titelwechsel, Fehler des Audio-Elements) werden **pro Benutzer** in den Anzeige-Einstellungen auf dem Jellyfin-Server gespeichert (Eintrag `musiclooklog`), damit sie auch nach einem Neustart der App noch da sind. Dort lassen sie sich ansehen, kopieren und löschen; Aufzeichnen kann abgeschaltet werden (gilt für alle Geräte des Benutzers). Dazu zwei Notausgänge: *Wiedergabe zurücksetzen* und *Weiter-hören-Stand löschen*.
  - Sicherheit: Es werden keine Passwörter, Zugangsschlüssel (`api_key`, Token), Server-Adressen oder E-Mail-Adressen gespeichert (die Zeilen werden vor dem Speichern bereinigt); höchstens 400 Zeilen, 14 Tage und rund 48 KB; geschrieben wird gebündelt, höchstens alle 5 Sekunden. Andere Benutzer sehen das Protokoll nicht. Wer den Server verwaltet, kann wie bei allen Anzeige-Einstellungen technisch darauf zugreifen. Eine gemeinsame Ansicht für Administratoren gibt es bewusst nicht.

## Neu in 2.4
- **Diagnose** im Menü: kopierbarer Bericht zu Sitzungen (auch Swiftfin), Ladezeiten, Layout und Ereignissen – hilft, wenn auf einem Gerät das alte Layout erscheint oder ein Titel nicht startet.
- **Robusteres Laden und Abspielen:** das App-Skript wird bei Ausfall nachgeladen; der Abspielbefehl wartet auf die Fernsteuerung des Geräts; startet ein Titel nicht, gibt es einen Hinweis.
- **Gerätewechsel** hält die aktuelle Seite, falls der Web-Client von selbst wegspringt.
- **QR-Code** zeigt den Link zusätzlich als Text.

## Neu in 2.3
- **Spulen ohne Netz:** Ein heruntergeladener Titel, der noch vom Server läuft, spielt beim Spulen an eine nicht geladene Stelle (oder bei Netzverlust) die lokale Datei genau dort weiter – ohne „Wiedergabefehler“.
- **Spulen durch Gedrückthalten in drei Stufen:** erste 5 Sekunden je 15 Sekunden, bis zu einer Minute je 30 Sekunden, danach je 60 Sekunden. Nach dem Loslassen läuft es sofort weiter.
- **Teilen mit QR-Code:** Im Teilen-Dialog „QR-Code anzeigen“ – die Person gegenüber scannt den Link mit der Handy-Kamera.
- **Download großer Dateien** schont den Speicher (kein Absturz mehr beim Zusammensetzen bei 100 %).
- **Zurück-Taste (Android-App):** Die Warteschlange und andere Ebenen schließen sich mit der Zurück-Taste; weitere Zurück-Tasten bleiben danach nutzbar.

## Neu in 2.2
- **Weiterhören ganz normal im Player:** Die eigene „Weiter hören“-Leiste ist weg. Läuft nichts, zeigt der normale Player (unten am Computer, Mini-Player am Handy) den zuletzt gehörten Titel mit Cover, Künstler und Position. Ein Druck auf Play setzt die gemerkte Warteschlange genau dort fort, die Playlist ist wie gewohnt grün markiert, und danach läuft sie weiter wie jede andere Wiedergabe.
- **Spulen durch Gedrückthalten:** Weiter/Zurück gedrückt halten spult: in den ersten 5 Sekunden in Sprüngen von 10 Sekunden (alle 0,8 s), danach in Sprüngen von 30 Sekunden. Ein kurzer Tipp wechselt wie bisher den Titel. Gilt in der Leiste, in der Vollansicht und im Songtext-Vollbild.
- **Netz weg, Titel heruntergeladen:** Läuft ein heruntergeladener Titel (z. B. Hörbuch-Kapitel) noch vom Server und die Verbindung bricht ab, wird auf die lokale Datei an derselben Stelle gewechselt, auch pausiert. Außerdem startet ein Titel aus der Mitte einer Liste offline jetzt wirklich bei diesem Titel (vorher immer beim ersten).
- **Download-Fortschritt oben:** Eine Karte oben zeigt Name, „x von y Titeln“, Prozent, geladene Menge, Tempo und geschätzte Restzeit; mit dem Kreuz bricht man ab.

## Neu in 2.1
- **Weiter hören unten im Player:** Läuft nichts, zeigt die untere Wiedergabeleiste (am Handy die Leiste über der unteren Navigation) den zuletzt gehörten Titel mit Cover, Position und Abspielknopf. Ein Tipp macht genau dort weiter. Sobald etwas läuft, übernimmt die normale Leiste. Oben links über den Playlists steht nichts mehr.
- **Konto oben rechts:** Auf dem Computer gibt es nur noch das **Benutzerbild** (ohne Namen) – es öffnet die Jellyfin-Kontoeinstellungen – und daneben ein **Zahnrad** für das Menü mit den Plugin-Einstellungen. Die Leiste „Menü“ unten links entfällt. Am Handy bleibt das Benutzerbild in der Kopfzeile.
- **Bibliothek sortieren und anzeigen wie bei Spotify:** Ein Klick auf **Zuletzt** öffnet ein Menü: *Sortieren nach* **Zuletzt** (zuletzt geöffnet oder abgespielt), **Kürzlich hinzugefügt**, **Alphabetisch**, **Ersteller\*in** und *Ansicht* mit vier Darstellungen (Liste, kompakte Liste, kleines und großes Raster). Auswahl wird pro Konto gemerkt.
- **Jellyfin Media Player (Windows) und ältere Browser-Engines:** Die Oberfläche greift auf Ausweichregeln zurück, wenn `gap` bei Flexbox oder `aspect-ratio` fehlen (Abstände, quadratische Cover, Chips). Im Test nur mit Chromium nachgestellt, nicht in der echten App geprüft.

## Neu in 2.0.2
- **Weiter hören überarbeitet:** Die Karte oben auf der Startseite ist weg. Die Leiste sitzt jetzt dort, wo sonst der Player ist – am Computer ganz oben in der Seitenleiste (über Start und Suche), am Handy direkt über der unteren Leiste –, als hättest du die App nur kurz geschlossen.
- **Zuverlässiger starten:** Eine einzige Tippfläche (Leiste und Play-Knopf sind dasselbe). Während des Startens ist die Leiste gesperrt und zeigt „wird gestartet …“ (kein doppelter Start bei schnellem Mehrfachtippen). Das Plugin wartet, bis die App nach dem Öffnen für Fernsteuerung bereit ist, prüft, dass der Titel wirklich läuft, wiederholt bis zu dreimal und spult nach, falls die Startposition ignoriert wurde. Klappt es nicht, bleibt die Leiste stehen und meldet es, statt zu verschwinden.
- Beim Zurückkehren in die App wird der gemerkte Stand frisch vom Server geholt (z. B. wenn du zwischendurch auf einem anderen Gerät gehört hast).

## Neu in 2.0.1
- **Alle Bibliotheken (Computer):** Die versteckte Spotify-Ansicht blieb am Computer sichtbar stehen, weil eine Anzeige-Regel das „versteckt" überstimmte. Jetzt verschwindet sie wirklich.
- **Bibliothek links:** Alben und Künstler laden beim Scrollen automatisch nach (100 pro Seite), nicht mehr nur die ersten 60.
- **Weiter hören:** Ist im gespeicherten Stand nur der laufende Titel bekannt, bleibt die gemerkte Warteschlange erhalten bzw. wird die Playlist/das Album neu geladen – danach läuft es mit dem nächsten Titel weiter.
- **Podcasts und Hörbücher:** Startseite mit Abschnitten (Zuletzt gehört mit Fortschritt, Neueste Folgen / Neu hinzugefügt, Autoren und Sprecher, Alle als Raster). Ein Tipp setzt beim zuletzt gehörten Kapitel an der gemerkten Position fort.

## Neu in 2.0
- **Weiter hören (serverseitig):** Was gerade läuft (Titel, Playlist, Album, Mix, Hörbuch, Podcast-Folge – samt Position) wird in den Anzeige-Einstellungen deines Jellyfin-Kontos gespeichert. Schließt du die App oder wechselst das Gerät, zeigt Music Look die Leiste **Weiter hören**; ein Tipp setzt genau dort fort. Beim Schließen der Seite wird zusätzlich ein letzter Stand per `sendBeacon` gesendet (Best Effort, der Normalfall ist das Speichern alle 20 s und bei jedem Titel-/Pausenwechsel).
- **Computer-Ansicht wie Spotify:** Kopfleiste mit Home-Knopf und zentrierter Suche, in der Bibliothek der Knopf **Erstellen** und die Sortierung **Zuletzt / A–Z**, Chips Playlists · Alben · Künstler.
- **Alle Bibliotheken:** Der Knopf in der Seitenleiste führt jetzt zuverlässig zur normalen Jellyfin-Startseite (Verlassen mit Fallback; reicht der normale Seitenwechsel nicht, wird die Seite einmal neu geladen).
- **Genres:** Ansicht „Genres“ mit allen Musikrichtungen deiner Bibliothek, je Genre Titel abspielen/mischen.
- **Smarte Playlists:** Regeln (Genres, Erscheinungsjahre, Status: ungehört · Lieblingssongs · schon gehört) speichern; die Liste füllt sich beim Öffnen automatisch neu. Pro Konto gespeichert, auf jedem Gerät verfügbar.
- **Statistik:** Meistgespielte Titel, Hörzeit, Wiedergaben – aus den Wiedergabezählern von Jellyfin für dein Konto.
- **Ähnliche Künstler** auf der Künstlerseite (über Jellyfins `Artists/{id}/Similar`).
- **Einschlaf-Timer** im Player.
- **M3U-Export/-Import** für Playlists.
- **Jellyfin-12-Fix:** Anfragen mit `api_key` im Link (Cover, Download, sendBeacon) laufen nur noch mit dem Parameter `ApiKey`, den Jellyfin 12 noch akzeptiert (die alten Zugriffswege sind dort abgeschaltet).
- Verbesserter Spotify-Abgleich (Titel-Normalisierung, Duplikate), manuelle Zuordnungen gelten für alle Playlists, entfernte Titel und Reihenfolge werden bei Aktualisierungen beachtet.

## Wie findet man das Plugin?
- Dashboard → Plugins → Repositories → Repository-Link (siehe „Installieren“) → im Katalog **Music Look**.
- Auf GitHub: `Chris-coder-lab/jellyfin-plugin-musiclook`.

## Voraussetzungen
- Jellyfin 10.11.x oder 12.x, nichts Älteres. 12 ist live auf einem laufenden Server erprobt; 10.11 ist bisher nur mit dem Quellcode von 10.11.11 verglichen.
- Jellyfin 12 und 10.11 haben je eine eigene Repository-Adresse (siehe „Installieren“). So zeigt der Katalog nur Versionen, die zum Server passen.
- Kein weiteres Plugin nötig: Das Plugin fügt sein Script selbst in die Startseite der Web-Oberfläche ein.
- Funktioniert in der Web-Oberfläche und in der offiziellen Android-App (Web-Wrapper). Nicht in Swiftfin, Findroid oder nativen TV-Apps: Die Oberfläche ist eine Erweiterung der Web-Oberfläche, native Apps laden sie nicht. Swiftfin selbst ist laut seiner Dokumentation ein Videoclient ohne Unterstützung für Musik und Playlists. Das Plugin verändert nichts an den API-Antworten, die Swiftfin nutzt (Filme, Serien usw.); Geräte, die laut Server keine Musik abspielen können, werden in der Geräteauswahl nicht angeboten.

## Bauen und veröffentlichen
1. Ordner als GitHub-Repository `jellyfin-plugin-musiclook` hochladen.
2. Neuen Tag mit **vier** Zahlen setzen und pushen, z. B. `git tag v3.0.0.1 && git push origin v3.0.0.1`.
3. Der Workflow baut zwei ZIPs (10.11 und 12), legt das Release an und trägt die Version selbst in `manifest.json` (Jellyfin 12) und `manifest-10.11.json` (Jellyfin 10.11) ein (Bot-Commit auf `main`). Ein Push auf `main` allein baut nichts; vor einem eigenen Push auf `main` zuerst `git pull` ausführen.

**Test-Kanal:** Ein Tag mit `test-` davor (z. B. `git tag test-v3.1.0.0 && git push origin test-v3.1.0.0`, auch von einem Branch) baut dieselben ZIPs als Pre-Release und trägt sie nur in `manifest-test.json` und `manifest-test-10.11.json` ein; die stabilen Manifeste bleiben unberührt. In Jellyfin das Test-Repository zusätzlich eintragen (siehe „Installieren“), den Testbuild installieren und prüfen. Danach den normalen Tag `v3.1.0.0` auf denselben Stand setzen. Testnummern müssen höher sein als die letzte stabile Version, sonst bietet Jellyfin sie nicht an.

## Installieren
Jellyfin → Dashboard → Plugins → Repositories → neues Repository. Nur die Adresse eintragen, die zum Server passt:

| Server | Adresse |
| --- | --- |
| Jellyfin 12.x | `https://raw.githubusercontent.com/Chris-coder-lab/jellyfin-plugin-musiclook/main/manifest.json` |
| Jellyfin 10.11.x | `https://raw.githubusercontent.com/Chris-coder-lab/jellyfin-plugin-musiclook/main/manifest-10.11.json` |

Nach einem Wechsel von Jellyfin 10.11 auf 12 die Adresse austauschen und Music Look neu installieren.

Test-Kanal (optional, zusätzlich eintragen; Jellyfin führt die Versionen beider Quellen zusammen und bietet die neueste an):

| Server | Adresse |
| --- | --- |
| Jellyfin 12.x | `https://raw.githubusercontent.com/Chris-coder-lab/jellyfin-plugin-musiclook/main/manifest-test.json` |
| Jellyfin 10.11.x | `https://raw.githubusercontent.com/Chris-coder-lab/jellyfin-plugin-musiclook/main/manifest-test-10.11.json` |

Dann im Katalog Music Look installieren, Jellyfin neu starten und die Web-Oberfläche mit Strg+F5 neu laden (in der Android-App: App-Daten/Cache leeren).

## Funktionen
**Wo das Plugin aktiv ist:** nur auf der Startseite einer Musik-Bibliothek (`#/music`) sowie auf den Seiten von Playlists und Alben. Dort ersetzt eine Overlay-Ansicht die Standardseite; über „Klassische Ansicht“ im Profilmenü (Avatar oben links) kommst du zur Standard-Ansicht (und mit dem grünen Knopf „Spotify-Ansicht“ unten rechts wieder zurück). Die klassische Ansicht gilt nur bis zum Neustart der App bzw. des Tabs.

**Startseite (mobil wie Spotify):**
- Oben Profilbild und Chips **Alle · Musik · Podcasts · Hörbücher**.
- Schnellzugriff (Lieblingssongs + deine ersten Playlists), darunter die Reihen **Deine Playlists** (mit „Neue Playlist“), **Mit dir geteilt**, **Zuletzt gespielt**, **Neu hinzugefügt**.
- Untere Leiste **Start · Suche · Bibliothek**, darüber der Mini-Player.
- **Podcasts / Hörbücher:** Das sind Bibliotheken, deren *Name* eines der Stichwörter aus den Plugin-Einstellungen enthält (Standard: `podcast,predigt` bzw. `hörbuch,hörbücher,audiobook,hörspiel`; Umlaute werden gleich behandelt). Gibt es keine solche Bibliothek, erklärt der Chip das.
- **Suche:** ohne Suchbegriff **alle Titel der Musikbibliothek in einer alphabetischen Liste** (mit Abspielen und Zufall, 100 pro Seite, „Mehr laden“); mit Suchbegriff Treffer für Titel, Alben, Künstler und Playlists. **Bibliothek:** Playlists, Alben, Künstler.
- Die Standard-Bedienelemente von Jellyfin in Musikbibliotheken (Alben/Play/Zufall/Filter, A–Z-Leiste, Kachel-/Listenansicht, Seitenpfeile, „1–100 von 407“) werden dort ausgeblendet; außerhalb von Musik und in der klassischen Ansicht bleiben sie unverändert.

**Playlist-Seite:**
- Cover oben: dein eigenes Bild, sonst ein Platzhalter aus vier Alben-Covern der enthaltenen Titel. Darunter Name, Beschreibung, Besitzer mit Profilbild und „+“ (Personen hinzufügen), Laufzeit (z. B. „7 Std. 32 Min.“), Titelanzahl, Privat/Öffentlich.
- Aktionen: Herunterladen, Teilen, Drei-Punkte-Menü, Zufall, Abspielen.
- Drei-Punkte-Menü: Teilen, Zu dieser Playlist hinzufügen, Playlist bearbeiten (Titel nach oben/unten schieben, entfernen), Name und Details (Name, Beschreibung, Cover), Cover ändern, Playlist löschen (löscht **nie** die Titel selbst), Herunterladen, Zur Warteschlange hinzufügen, Zu einer anderen Playlist hinzufügen, Mitwirkende einladen, Jam starten, Auf privat/öffentlich umstellen. Bei Playlists anderer Personen statt Löschen: „Aus meiner Bibliothek entfernen“.
- Jeder Titel (auch in Alben): kleines Cover links statt Nummer, Titel groß, Künstler darunter (mit der Maus anklickbar, bei Fingertipp auf Handy und Tablet nicht), rechts Menü: Teilen, Zu Playlist hinzufügen, Aus Lieblingssongs, Aus dieser Playlist entfernen, Zur Warteschlange, Album anzeigen, Künstler*in aufrufen, Geschwindigkeit ändern, Jam starten, Zum Song-Radio, Songinfos.

**Lieblingssongs:** Zuletzt geherzt steht oben. Herzen aus der Zeit davor folgen nach dem Datum, an dem die Datei zur Bibliothek kam.

**Zufall:** Der Knopf neben „Play“ mischt die Liste und bleibt grün mit Punkt, solange der Zufall läuft. Jellyfin 12 zeigt die neue Reihenfolge in der Warteschlange unter Umständen erst ab dem nächsten Titelwechsel.

**Player (wie Spotify):** Mini-Player (Farbe passt sich dem Cover an, zeigt bei Fremdgeräten „Auf <Gerät>“) und Titelseite mit großem Cover, Titel, Künstler, Herz, **„+“ (zu Playlist hinzufügen)**, Fortschrittsleiste, Zufall, Zurück/Pause/Weiter, Wiederholen, Geräte, Geschwindigkeit, Teilen, Warteschlange. Alle Farben der Seite folgen dynamisch dem Cover. Scrollst du nach unten, siehst du Karten für **Songtext**, **Als Nächstes aus der Warteschlange**, **Über den Künstler** (Beschreibung aus Jellyfin) und **Credits** (Interpret, Komponist, Texter, Album, Jahr, Genre, Songinfos); oben bleibt dann eine **kompakte Leiste mit Titel, Künstler und Pause/Weiter**.

**Equalizer (Menü und Knopf in der Titelseite):** 10 Bänder (31 Hz bis 16 kHz, ±12 dB), Voreinstellungen **Flach, Musik, Predigt, Hörbuch, Bass, Höhen**, dazu **De-Esser** und **automatische Rauschunterdrückung** als Schalter. Alles wird im Browser per Web Audio berechnet, nicht auf dem Server. Änderungen sind nach dem Loslassen sofort hörbar; mit **Übernehmen** werden sie gespeichert, mit **Abbrechen** (oder Esc) verworfen, **Zurücksetzen** stellt Flach und alles aus ein. Er wirkt nur auf Musik, die in diesem Browser abgespielt wird. Auf iPhone und iPad ist er im Browser abgeschaltet, weil Jellyfin dort Web Audio selbst meidet (es stört Tempo und Tonhöhe). Ohne Equalizer-Einstellung wird das Audio-Element nicht angefasst.

**Songtext ohne Whisper:** Der Songtext kommt aus Jellyfins eigener Songtext-Funktion. Jellyfin liest Dateien mit **exakt demselben Namen wie die Musikdatei** und der Endung `.lrc` (synchron, Zeile wird mitgeführt) oder `.txt` (unsynchron), die im selben Ordner liegen, zum Beispiel `Luna Vale - Neonlicht.mp3` und `Luna Vale - Neonlicht.lrc`. Der Eingangsordner-Sortierer und der [Musik-Import](#musik-importieren) verschieben diese Dateien mit der Musikdatei und benennen sie passend um. Ohne passende Datei zeigt die Karte einen Hinweis; es wird nie geraten oder automatisch aus dem Internet geladen.

**Gerätewechsel:** Das Geräte-Symbol (Mini-Player und Titelseite) listet alle Jellyfin-Sitzungen **deines** Kontos, die sich fernsteuern lassen (z. B. Laptop im Browser, anderes Handy). Antippen überträgt Warteschlange und Position dorthin und stoppt das aktuelle Gerät. Darin auch die Lautstärke. Den internen Lautsprecher oder Bluetooth-Geräte des Handys stellt das Betriebssystem ein; das kann eine Web-Seite nicht übernehmen.

**Playlists pro Benutzer, teilbar:** Playlists gehören dem jeweiligen Benutzer (so speichert Jellyfin sie). Der Besitzer kann sie mit einzelnen Benutzern teilen (lesen oder mitbearbeiten) – über das „+“ neben seinem Namen oder im Teilen-Menü. Neue Playlists sind privat. Ausgeblendete und deaktivierte Konten werden nicht angeboten.

**Cover und Beschreibung für alle Benutzer:** Jellyfin erlaubt das Setzen von Bild und Beschreibung sonst nur Administratoren. Das Plugin stellt dafür eigene Endpunkte bereit, die für den Besitzer (und Mitbearbeiter) der Playlist gelten.

**Herunterladen:** Packt die Titel einer Playlist als ZIP und lädt sie auf das Gerät (nur Titel, die der Benutzer herunterladen darf). In der offiziellen Android-App wird dafür deren Download-Funktion genutzt, im Browser der normale Download.

**Jam:** Gemeinsame Warteschlange. Jemand startet einen Jam (im Menü eines Titels, Albums oder einer Playlist: „Jam starten“) und bekommt einen QR-Code und einen Einladungslink; wer ihn scannt oder öffnet, tritt automatisch bei, wenn nötig nach der Anmeldung, und landet in Music Look bei der Jam. Der Link öffnet immer den Browser: Ob die Jellyfin-App installiert ist, kann eine Webseite nicht prüfen. Für die App kopierst du den 6-stelligen Code und gibst ihn dort unter Jam ein. Bequemer für App-Nutzer: Wer die Jam gestartet hat, lädt das Konto im Jam-Fenster direkt ein; die Einladung erscheint dort nach höchstens etwa 10 Sekunden, wenn Music Look offen ist. Diese Person kann auch Teilnehmer entfernen. Alle hängen Titel hinten an. Reihenfolge ist für alle gleich. Sitzungen liegen nur im Arbeitsspeicher und enden nach 6 Stunden ohne Aktivität oder beim Neustart von Jellyfin. **Rechte je Konto** (starten und beitreten, nur beitreten, keine Jams) legt der Administrator im Dashboard im Profil des Kontos oder in den Plugin-Einstellungen fest.

**Look in der klassischen Ansicht:** Abgerundete Karten, Reiter als Chips, Wischen zwischen Reitern, Plus-Button bei Titeln/Alben/Künstlern, Schrift Figtree (vom Plugin selbst ausgeliefert), Akzentfarbe einstellbar.

**Künstlerseite:** Antippen eines Künstlers öffnet eine eigene Seite (schwarzer Hintergrund) mit Beliebten Titeln, Alben, Abspielen und Zufall. Auf Wunsch zusätzlich „Reinhören“ (in der Vorgabe aus).

**Hintergrund:** Im Musik-Bereich wird das Hintergrundbild des Jellyfin-Themes („purple haze“) vollständig entfernt, damit nichts mehr durchscheint.

**Computer-Ansicht (ab 900 px Fensterbreite):** links die Bibliothek mit Chips (Playlists · Alben · Künstler) und „+“ für neue Playlists, in der Mitte der Inhalt mit Farbverlauf und Titeltabelle (Nummer/Abspielen, Titel, Album, Dauer, Herz, Menü), rechts die Ansicht des laufenden Titels (Cover, Künstlerkarte), unten die Player-Leiste (Titel, Zufall, Zurück, Pause, Weiter, Wiederholen, Fortschritt, Lautstärke, Geräte, Warteschlange, Vollbild). Unter 900 px bleibt es die Handy-Ansicht. Oben rechts sitzen das **Benutzerbild** (Jellyfin-Kontoeinstellungen, Startseite, Dashboard, Abmelden) und daneben das **Zahnrad** (Menü mit Einstellungen, Equalizer, Downloads, Dashboard und mehr); die Bibliothek links lässt sich über **Zuletzt** sortieren und als Liste, kompakte Liste oder Raster anzeigen.

**Zurück-Taste:** Titelansicht, Warteschlange, Menüs und Dialoge sind eigene Schritte im Browserverlauf. „Zurück“ (auch die Zurück-Geste auf dem Handy) schließt zuerst sie und führt nie ungewollt zur Jellyfin-Startseite; der Pfeil in Playlists führt zur vorherigen Seite der App.

**Teilen:** „Link kopieren“ erzeugt eine Adresse der Web-Oberfläche (`…/web/index.html#/details?id=…`) auf Basis der Serveradresse oder der Einstellung „Link-Adresse für Teilen“. WhatsApp macht aber nur Adressen mit echtem Domainnamen anklickbar (`https://musik.beispiel.de/…`), keine IP-Adressen wie `192.168.…` oder `localhost`; bei solchen Adressen zeigt der Dialog einen Hinweis.

**Mixe, Sender, Mixtapes und Autoplay:** Sie bleiben bei einer Stilrichtung. Das Plugin liest einmal (und dann alle 30 Minuten) die Titel der Musikbibliothek samt Genres, deine Playlists, Lieblingssongs und die zuletzt gehörten Titel und bewertet jeden Titel nach Ähnlichkeit zum Ausgangstitel bzw. Künstler: seltene Genres zählen mehr als sehr häufige, dazu gleiche Künstler und Alben, Künstler und Titel, die in deinen Playlists oder in einer Hörsitzung zusammenstehen, und das Erscheinungsjahr. Zu unähnliche Titel kommen nicht in den Mix, je Künstler gibt es eine Obergrenze. Die Berechnung läuft im Browser; bei einer sehr kleinen Bibliothek (unter 25 Titel) oder einem Fehler gilt Jellyfins Sofortmix. Wie gut die Mixe sind, hängt von den Genre-Angaben und Playlists deiner Bibliothek ab: ohne Genres und ohne Playlists bleibt nur die Ähnlichkeit über Künstler, Alben und Jahr.

**Schnell beim Öffnen:** Playlists, Bibliotheken und Playlist-Cover werden im Browser gemerkt und sofort angezeigt, der Server aktualisiert sie im Hintergrund (wichtig bei laufendem Bibliotheksscan). Bekannte Musik-Seiten werden schon beim Laden abgedeckt, damit das alte Jellyfin-Layout nicht kurz aufblitzt.

## Einstellungen
Menü (Handy: Profilbild, Computer: Zahnrad) → **Music Look Einstellungen**.
- Gruppen: Aussehen, Startseite, Navigation, Listen, Player, Wiedergabe, Songtexte, Hörbücher und Podcasts, Downloads, Jam, Datenschutz, Erweitert. Mit Suche.
- Die Werte liegen je Konto auf dem Server und gelten damit auf allen Geräten. Einige Einstellungen (zum Beispiel Schriftgröße oder Animationen) gelten nur für das jeweilige Gerät und sind so gekennzeichnet.
- Zurücksetzen einzeln, je Gruppe oder komplett; **Sichern** und **Einlesen** als Datei.
- **Für Administratoren:** Dashboard → Plugins → Music Look → **Vorgaben für alle Benutzer**. „Vorgeben“ legt den Startwert fest, „Sperren“ verhindert, dass Benutzer ihn ändern (sie sehen ein Schloss).

## Musik importieren
Nur für Administratoren. Menü → **Musik importieren**.

**Einmal einrichten** (Dashboard → Plugins → Music Look):
1. **Eingangsordner:** ein Ordner auf dem Server, der in keiner Bibliothek liegt. Hier landen Uploads, Originale und doppelte Dateien.
2. **Zielordner** für Musik, Hörbücher und Podcasts: ein Ordner aus den Jellyfin-Bibliotheken oder mit **Anderer Ordner** ein eigener Pfad. Es zählt der Pfad, unter dem der Jellyfin-Server den Ordner sieht (nicht `Z:\` oder `\\nas\musik` vom PC).
3. **Angaben online abgleichen:** in der Vorgabe aus. Jeder Ordner wird nach dem Einfügen sofort geprüft: vorhanden, schreibbar, freier Platz. **Alle Ordner prüfen** wiederholt das, zum Beispiel wenn du den Ordner gerade erst angelegt hast.

**Importieren:**
1. **Musik**, **Hörbuch** oder **Podcast** wählen. Bei Hörbüchern Autor und Titel eintragen.
2. Dateien wählen oder hineinziehen, auch mehrere Hundert. Mit Online-Abgleich erkennt Music Look sie an Name, Tags und Länge (Deezer). Ein **Spotify-Link** (Titel, Album oder Playlist) ist freiwillig und hilft bei ungenauen Dateinamen; zuerst den Link einfügen. Ein Playlist-Link liefert nur die ersten 100 Titel. Für alle: die Titel-Links der Playlist einfügen. MP3, FLAC und M4A bekommen Tags; andere Formate werden nur einsortiert.
3. Sichere Treffer werden auf Wunsch automatisch übernommen. **Offene neu zuordnen** prüft den Rest noch einmal, ohne neues Hochladen. Alles andere wartet: anhören, „alt“ und „neu“ vergleichen, anderen Treffer wählen, selbst suchen oder von Hand ausfüllen, dann **Übernehmen**.
4. Liegen die Dateien schon im Eingangsordner: **Importordner einlesen**.

**Titel, die schon da sind:** Music Look vergleicht Titel, Interpret, Fassung (z. B. Live) und Länge mit deiner Bibliothek. Standard ist überspringen; im Dashboard unter Music Look, „Titel, die schon in der Bibliothek sind“, auch „Nachfragen“ oder „Trotzdem importieren“.

**Hörbücher, die schon auf dem Server liegen:** Unter **Hörbuch** auf **Hörbücher vom Server wählen** tippen und eins oder mehrere auswählen.
- Der neue Ordner liegt neben dem Ordner des Hörbuchs und heißt wie die Datei. Gibt es den Namen schon, kommt „(Teile)“ dazu. Liegt die Datei direkt im Bibliotheksordner, entsteht der neue Ordner darin.
- Das Cover kommt aus dem alten Ordner, sonst aus der Datei als `Cover.jpg`.
- Vorher wird der Speicherplatz für die ganze Auswahl geprüft; 1 GB bleibt immer frei. Das Original bleibt unverändert.

**Was mit den Dateien passiert:**
- Dateien, die schon in einer Bibliothek liegen, werden nie geändert und nie überschrieben.
- Geschrieben wird eine neue Datei ohne Neukodierung; erst wenn der Ton nachweislich gleich ist, kommt sie in den Zielordner: `Albuminterpret/Album/01 - Titel.mp3` samt `cover.jpg`, Sampler unter „Various Artists“.
- Das Original liegt danach in `_Original` im Eingangsordner, bis du es im Import-Fenster löschst. Schon importierte Dateien werden erkannt (aus dem Eingangsordner nach `_Duplikate`).
- Reicht der Speicherplatz nicht, fängt der Import nicht an und nennt den Ordner.
- Ist der Online-Abgleich an, sortiert auch der automatische Eingangsordner nicht mehr blind: unsichere Dateien warten im Import-Fenster.

**Lange Hörbücher aufteilen** (Schalter „In kurze Teile aufteilen“, in der Vorgabe an, nur für Hörbücher):
- Dateien über 5 Minuten werden ohne Neukodierung in Teile von höchstens 5 Minuten geschnitten, möglichst in Sprechpausen und an Kapitelgrenzen. Gibt es keine Pause, wird an der leisesten Stelle geschnitten und das gemeldet.
- **Aufteilung ansehen** zeigt Anzahl und Länge der Teile und spielt die Schnittstellen an.
- Nach dem Einlesen der Bibliothek entsteht eine private Playlist mit allen Teilen in der richtigen Reihenfolge.

**Datenquellen und Datenschutz**
- Ohne Online-Abgleich wird nichts an Dritte gesendet; die Vorschläge stammen aus den Dateien selbst.
- Mit Online-Abgleich ruft **der Server** die öffentlichen Einbettungsseiten von Spotify (`open.spotify.com`) mit deinen Links auf und fragt `api.deezer.com` mit Titel und Interpret. Cover werden von den Bildservern der beiden geladen. Es wird keine Musik heruntergeladen, Audiodateien verlassen den Server nicht, und eine E-Mail-Adresse wird nicht gesendet.
- Beides sind keine zugesicherten Schnittstellen für diesen Zweck und können sich ändern. Fehlen die erwarteten Daten, meldet das Plugin das und lässt die Dateien liegen.

## Spotify-Playlist importieren
Menü (Profilbild) → **Von Spotify importieren** oder im Dialog „Neue Playlist“.
1. **Playlist-Link einfügen** (in Spotify: Teilen → Link kopieren). Das liefert Name, Beschreibung, Cover und die ersten 100 Titel – mehr zeigt Spotify über den Link nicht (auch nicht im Browser-Einbettungsfeld). Hat die Playlist mehr Titel, weist die Vorschau darauf hin und bietet **Weitere Titel ergänzen** an. Dafür gibt es drei Wege, die sich beliebig kombinieren lassen (schon vorhandene Titel werden nicht doppelt aufgenommen):
   - **Titel-Links einfügen:** in Spotify die Playlist öffnen, alle Titel markieren (Strg+A), kopieren (Strg+C) und im Feld einfügen. Der Server liest dann jeden Titel einzeln bei Spotify (höchstens drei gleichzeitig, mit Fortschrittsanzeige und Abbrechen; bei vielen Titeln kann das dauern). Liefert Spotify gar nichts, bricht das Lesen früh mit einem Hinweis ab.
   - **Spotify-Datenexport (JSON):** über die Spotify-Kontoseite die Funktion „Deine Daten herunterladen“ nutzen und die Playlist-Daten anfordern (das kann dauern). Die Datei `Playlist1.json` einfach laden; enthält sie mehrere Playlists, wählst du eine aus.
   - **CSV-Datei** (z. B. von Exportify, Spalten Track URI / Track Name / Artist Name(s) / Album Name / Duration) oder eine einfache **Titelliste** („Titel – Künstler“ oder „Künstler – Titel“, die Richtung wird erkannt).
2. Die Vorschau zeigt, welche Titel in deiner Bibliothek gefunden wurden (**gefunden**, **ähnlich** mit dem gefundenen Titel, **nicht verfügbar**). Einzelne Treffer lassen sich abwählen; Name und Beschreibung sind änderbar; das Cover wird übernommen, wenn du es lässt.
3. **Playlist erstellen** legt die Playlist aus den gefundenen Titeln an und merkt sich die **Quelle** (alle Spotify-Titel, auch die fehlenden, samt Link) auf dem Server, damit sie von jedem Gerät aus aktualisiert werden kann. **Tabelle (CSV)** speichert die Liste für Excel.

**Playlist aktualisieren:** Unter den Titeln einer importierten Playlist steht der Abschnitt **Spotify-Abgleich** (Anzahl fehlender Titel, aufklappbar mit der Liste).
- **Jetzt aktualisieren** lädt die Bibliothek neu, liest den Spotify-Link erneut (neue Titel am Anfang der Spotify-Liste kommen dazu), gleicht alle noch fehlenden Titel ab und zeigt die neuen Treffer zum Auswählen. „Hinzufügen“ hängt sie an die Playlist an; Titel, die du bewusst abwählst, werden nicht mehr vorgeschlagen. Titel, die du aus der Jellyfin-Playlist gelöscht hast, kommen nicht wieder.
- **Weitere Titel ergänzen** nimmt neue Titel aus Titel-Links, Datei oder Liste dazu (wie beim Import).
- **Automatisch aktualisieren** (Schalter je Playlist): Beim Öffnen von Music Look wird höchstens einmal am Tag geprüft; sichere Treffer kommen dann von selbst in die Playlist (mit Hinweis). Das läuft im Browser, nicht als Serverdienst: Es passiert also nur, wenn du Music Look öffnest.
- Aufgeräumt wird von selbst: Die gemerkte Quelle einer gelöschten Playlist wird vom Server entfernt, ältere lokal gemerkte Listen (bis Version 1.4) werden beim ersten Öffnen übernommen bzw. bei gelöschten Playlists entfernt.

Grenzen: Der Link-Weg und das Lesen einzelner Titel nutzen die öffentlichen Einbettungsseiten von Spotify über den Jellyfin-Server. Das ist keine offizielle Spotify-Schnittstelle: Spotify kann den Aufbau jederzeit ändern oder Anfragen drosseln, und der Server muss `open.spotify.com` und die Bildserver von Spotify erreichen können. Die offizielle Spotify-Schnittstelle liefert Titel nur für eigene oder mitbearbeitete Playlists und verlangt eine eigene Spotify-App (und für deren Besitzer Premium), daher wird sie nicht verwendet.

## Musik, Podcasts und Hörbücher bleiben getrennt
Die Reiter **Musik**, **Podcasts** und **Hörbücher** zeigen nur Inhalte aus ihren eigenen Bibliotheken; nur **Alle** mischt.
- **Suche:** hat dieselben Reiter wie die Startseite (der Reiter gilt für beide). In „Musik“ werden nur Musik-Bibliotheken durchsucht, in „Podcasts“ nur Podcast-, in „Hörbücher“ nur Hörbuch-Bibliotheken; in „Alle“ wird wie bisher alles durchsucht. Playlists erscheinen in „Alle“ und „Musik“.
- **Empfehlungen, Mixe, Sender, Mixtapes, „Zuletzt gespielt“, „Neu hinzugefügt“, Bibliothek:** nur Musik. Lieblingssongs: im Reiter „Musik“ nur Musik, im Reiter „Alle“ auch Favoriten aus Podcasts und Hörbüchern.
- **Autoplay und Song-Radio:** nach einer Podcast-Folge oder einem Hörbuch-Kapitel wird keine Musik angehängt; zu Folgen und Kapiteln gibt es kein Song-Radio. Jellyfins Sofortmix (Rückfall bei kleinen Bibliotheken) wird auf Musik gefiltert.
- Welche Bibliothek zu welchem Reiter gehört, bestimmen wie bisher die Stichwörter in den Plugin-Einstellungen (Podcast-/Hörbuch-Bibliotheken nach Namen). Liegen Podcasts oder Hörbücher in derselben Bibliothek wie die Musik, kann das Plugin sie nicht trennen.

## Downloads und Musik vom Gerät (alles in der Jellyfin-Oberfläche)
Es wird **keine zusätzliche App** installiert. Downloads, Verwaltung und Abspielen vom Gerät laufen in der Spotify-Ansicht innerhalb der normalen Jellyfin-App bzw. Jellyfin-Weboberfläche.
- **Herunterladen:** Bei Playlists, Alben, Lieblingssongs und Mixen gibt es einen Download-Knopf (Kreis mit Pfeil). Grün gefüllt heißt: alles ist auf dem Gerät. Einzelne Titel lädst du über das Drei-Punkte-Menü des Titels. Geladene Titel tragen ein grünes Symbol. Ändert sich eine geladene Playlist, zieht der Download beim nächsten Öffnen nach.
- **Wohin:** Die Dateien liegen im Browser-Speicher (IndexedDB) des Geräts, nicht auf dem Server. Auf dem Server wird nichts verändert.
- **Menü „Downloads und Speicher“** (Profilbild-Menü): belegter Platz der Downloads, Schätzung des freien Platzes des Browsers, laufende Downloads mit Abbruch, geladene Listen und Einzeltitel mit Löschen, „Alle Downloads löschen“, Qualität (Original oder platzsparend als MP3 mit 192 kbit/s, vom Server umgerechnet) und die Möglichkeit, dauerhaften Speicher anzufordern.
- **Vom Gerät abspielen:** Auf der Downloads-Seite (Alle abspielen, Zufall, Abspielen-Knopf je Liste und Titel) und im Menü einer vollständig geladenen Liste („Vom Gerät abspielen“). Es erscheint **derselbe Player wie online** (Leiste, Vollansicht, Warteschlange, Weiter/Zurück, Zufall, Wiederholen, „Wiedergabe aus Playlist“ mit Namen, Songtext). Der Ton kommt aus dem Gerätespeicher, der Server wird dafür nicht gebraucht.
- **Offline-Modus:** Fällt die Verbindung zum Server aus (auch bei aktivem VPN ohne Internet; die App prüft den Server alle paar Sekunden), wechselt die Spotify-Ansicht selbst in den Offline-Modus: oben ein Offline-Zeichen, Startseite, Bibliothek, Suche, Playlists, Alben, Lieblingssongs und Mixe zeigen nur Heruntergeladenes im gewohnten Aussehen. Von Hand lässt er sich im Profil-Menü und auf der Seite „Downloads und Speicher“ ein- und ausschalten.
- **Songtext:** Wird beim Herunterladen mitgespeichert. Die Karte „Songtext“ hat einen Vergrößern-Knopf; die große Ansicht (wie bei Spotify) zeigt die Zeilen groß, hebt die aktuelle hervor und spult beim Antippen einer Zeile.
- **Grenzen:**
  - **Die Jellyfin-Seite selbst braucht den Server zum Starten.** Jellyfins Web-Oberfläche speichert sich nicht für den Offlinebetrieb (ihr Service Worker kümmert sich laut Quellcode nur um Benachrichtigungen). Das Plugin kann das nicht ändern, ohne Jellyfins eigenen Service Worker zu ersetzen; das wäre ein zu tiefer Eingriff in Jellyfin. Die lokale Wiedergabe funktioniert darum, solange die Seite einmal geladen ist (Verbindung bricht ab, schwaches Netz, Datensparen, Funkloch nach dem Laden). Ein Neustart der App komplett ohne Verbindung zum Server ist nicht möglich.
  - Die Steuerung über den Sperrbildschirm zeigt beim lokalen Abspielen Titel und Cover und reagiert auf Pause/Weiter/Zurück. Jellyfin bindet seine eigenen Tasten nur einmal; das Plugin ersetzt sie durch Tasten, die bei Serverwiedergabe an dieselbe Sitzung weiterleiten.
  - Der Speicherplatz hängt vom Browser und Gerät ab. Safari löscht Daten einer Website nach 7 Tagen ohne Nutzung (außer für Apps auf dem Startbildschirm); „Dauerhaft speichern“ ist dort nicht garantiert. Jede Datei wird beim Laden kurz komplett im Arbeitsspeicher gehalten (sehr große Hörbuch-Dateien belasten Handys). Formate, die das Gerät nicht abspielen kann, lädt das Plugin automatisch als MP3.

## Grenzen
- **Nicht umgesetzt, weil Jellyfin dafür nichts bietet:** „Zu Video wechseln“ und „Playlist/Titel aus dem Geschmacksprofil ausschließen“ (dafür gibt es in Jellyfin keine Entsprechung).
- **Zwei Arten von Download:** Das Menü einer Playlist bietet weiter den ZIP-Download (Dateien für eine beliebige Musik-App). Der Download-Knopf lädt dagegen in den Browser-Speicher des Geräts, um die Titel direkt in der Jellyfin-Oberfläche vom Gerät abzuspielen (siehe oben). Die Seite selbst startet ohne Server nicht; laut Jellyfin-Forum hat auch die offizielle Android-App keinen Offline-Modus (Findroid als Fremd-App kann heruntergeladene Titel offline abspielen).
- In einer Jam spielt genau ein Gerät. Pause, Weiter, Zurück und Spulen gelten für alle in der Jam; Lautstärke stellst du am spielenden Gerät ein. Nach einem Neuladen des spielenden Geräts wartet die Musik pausiert.
- Nicht umgesetzt: Hörerzahlen pro Monat bei Künstlern (Jellyfin kennt sie nicht), Umschalten zwischen Lautsprecher und Bluetooth (Sache des Betriebssystems).
- Der Player folgt der Wiedergabe des Web-Clients auf dem eigenen Gerät und zeigt, wenn dort nichts läuft, automatisch ein anderes Gerät desselben Benutzers, auf dem Musik läuft (Steuern klappt nur, wenn dessen App Fernsteuerung unterstützt). Die grün markierte Playlist wird aus der Warteschlange erkannt: Sie gilt nur, wenn die Warteschlange genau die Titel der Playlist enthält (nicht mehr, sobald Titel zur Warteschlange hinzugefügt oder entfernt wurden; Zufallsreihenfolge stört nicht); die Position wird alle paar Sekunden abgeglichen.
- Playlist-Cover aus Titeln werden im Browser aus Alben-Covern zusammengesetzt; ein hochgeladenes Bild wird als JPEG bis 800 × 800 gespeichert.
- Jellyfin 12.2 bringt bereits einen „Zur Playlist hinzufügen“-Knopf und einen Öffentlich/Privat-Schalter mit; die klassische Ansicht ergänzt das um den Plus-Button an Karten und das Teilen mit einzelnen Benutzern.
- Pause, Spulen und Lautstärke wirken sofort nur auf diesem Gerät (in einer Jam gelten Pause und Spulen für alle); Weiter, Zurück, Zufall und Wiederholen laufen weiter über Jellyfins Sitzungs-Schnittstelle.
- Das Plugin ist gegen den Quellcode von Jellyfin 12.0/12.2 und im Browser mit einer nachgebauten Seite geprüft (mehrere hundert automatische Prüfungen im Browser, dazu Tests des Sortierers) und auch live auf Jellyfin 12 getestet.

## Sicherheit
- Jam-Endpunkte nur für angemeldete Benutzer, Mitgliedschaft wird pro Anfrage geprüft.
- Jam speichert nur Titel-IDs (keine Titel). Beim Hinzufügen wird geprüft, dass der Benutzer den Titel sehen darf. Codes aus 6 zufälligen Zeichen, Begrenzung bei Fehlversuchen.
- Das Script im Browser sendet nichts nach außen; die Schrift kommt vom eigenen Server.
- Der Musik-Import ist nur für Administratoren. Dateinamen vergibt der Server selbst, und jede Datei wird vor dem Einsortieren als Audio geprüft.
- Playlist-Endpunkte prüfen pro Anfrage, ob der Benutzer die Playlist sehen bzw. bearbeiten darf; Cover-Upload nur als JPEG bis 2,5 MB, Beschreibung bis 500 Zeichen.
- Der ZIP-Download enthält nur Titel, die der Benutzer sehen und herunterladen darf. Für den Download aus dem Browser wird das Anmelde-Token in der Adresse mitgegeben (wie bei Jellyfins eigenem Download-Link).

**Was Music Look über dein Hörverhalten speichert**
- **Was:** je Konto und Titel, wie oft er gestartet, zu Ende gehört oder früh verlassen wurde, wie viele Sekunden bis dahin liefen und zu welcher Stunde des Tages gehört wurde. Keine Uhrzeiten mit Datum, keine Namen.
- **Wo:** auf deinem Jellyfin-Server in der Datei `listen.json` im Datenordner des Plugins. Andere Konten sehen davon nur Zahlen, und das erst, wenn mindestens 3 andere Konten den Titel gespielt haben.
- **Abschalten:** im Reiter **Statistik** den Schalter „Hörverhalten aufzeichnen“ ausschalten (gilt für dein Konto, Standard: an).
- **Löschen:** ebenda „Meine Hördaten löschen“. Wird ein Konto in Jellyfin gelöscht, entfernt das Plugin dessen Daten mit.
- Davon getrennt sind die Wiedergabezahlen, die Jellyfin selbst führt, und das abschaltbare Protokoll zur Fehlersuche.

## Fragen und Antworten
**Muss ich etwas zusätzlich installieren?** Nein. Das Plugin fügt sein Script selbst in die Web-Oberfläche ein. Nach der Installation Jellyfin neu starten und die Seite mit Strg+F5 neu laden (Android-App: App-Daten/Cache leeren).

**Wo erscheint die Spotify-Ansicht?** Auf der Startseite einer Musik-Bibliothek sowie auf den Seiten von Playlists und Alben. Über „Alle Bibliotheken“ (Computer: Seitenleiste) oder „Klassische Ansicht“ im Profilmenü kommst du zur normalen Jellyfin-Oberfläche.

**Funktioniert es in Swiftfin, Findroid oder der TV-App?** Nein. Music Look erweitert die Web-Oberfläche; native Apps laden sie nicht.

**Was passiert mit „Weiter hören“, wenn ich das Gerät wechsle?** Der Stand liegt in den Anzeige-Einstellungen deines Jellyfin-Kontos auf dem Server. Das Speichern geschieht alle 20 Sekunden und bei jedem Titel-/Pausenwechsel; beim Schließen der Seite wird zusätzlich ein letzter Stand gesendet (Best Effort – ob das auf deinem Gerät klappt, hängt vom Browser bzw. der App ab).

**Werden Daten an Spotify oder andere Dienste gesendet?** Das Script im Browser sendet nichts an Dritte. Nur mit eingeschaltetem Online-Abgleich fragt der Server für den [Musik-Import](#musik-importieren) bei Spotify und Deezer an. Der Spotify-Import liest die öffentlichen Einbettungsseiten von Spotify über deinen Jellyfin-Server, um die Titelliste abzugleichen sowie Name, Beschreibung und auf Wunsch das Cover zu übernehmen. Das ist keine offizielle Schnittstelle und kann sich jederzeit ändern.

**Was ist getestet?** Das Plugin ist gegen den Quellcode von Jellyfin 12.0/12.2, in einem Browser mit einer nachgebauten Seite (viele automatische Prüfungen, siehe unten bei „Grenzen“) und zusätzlich live auf einem laufenden Jellyfin-12-Server geprüft. Neue Versionen erscheinen zuerst im Test-Kanal und werden dort auf dem Server ausprobiert, bevor sie stabil werden. Das deckt nicht jede Jellyfin-Version, jeden Browser und jedes Gerät ab – bitte melde Abweichungen als [Issue](https://github.com/Chris-coder-lab/jellyfin-plugin-musiclook/issues/new/choose) mit Jellyfin-Version, Browser/App und einer kurzen Beschreibung.

**Wie kann ich helfen?** Fehler melden, Wünsche äußern oder das Projekt mit einem Stern markieren. Hinweise zum Mitmachen stehen in [CONTRIBUTING.md](CONTRIBUTING.md).

## Lizenzen
Die Schrift Figtree steht unter der SIL Open Font License 1.1 (`FONT-LICENSE-OFL.txt`). Die Symbole der App-Ansicht sind nach den Material Design Icons von Google gezeichnet (Apache License 2.0, https://github.com/google/material-design-icons).
