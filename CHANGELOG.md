# Änderungen

## 3.9.0.0
Lange Playlists starten schneller, der Import überspringt vorhandene Titel, und Hörbücher auf dem Server lassen sich direkt aufteilen.

- **Schnellerer Start:** Zuerst gehen nur wenige Titel an den Player, der Rest folgt, sobald Musik läuft. Bei Zufallswiedergabe bleibt es wie bisher.
- **Behoben: verlorene Warteschlange.** Startete ein Titel langsam, konnten die restlichen Titel verloren gehen oder in einer neueren Liste landen.
- **Import, vorhandene Titel:** Titel, die schon in der Bibliothek sind, werden übersprungen. In den Plugin-Einstellungen auch „Nachfragen“ oder „Trotzdem importieren“.
- **Hörbücher vom Server aufteilen:** Im Import-Fenster unter „Hörbuch“ eins oder mehrere auswählen. Sie werden nacheinander aufgeteilt, jedes in einen neuen Ordner neben dem alten, benannt wie die Datei. Das Original bleibt unverändert.
- **Cover:** wird aus dem alten Ordner kopiert oder aus der Datei als `Cover.jpg` gespeichert.
- **Speicherplatz:** wird vorher für die ganze Auswahl geprüft. Reicht er nicht, beginnt nichts.
- **Name der Teile:** „Teil 1“ steht jetzt vorn, z. B. „Teil 1 - Buchtitel“. Bei Hörbüchern mit Kapiteln bleibt „Kapitel 1 - Teil 1“.
- **Lange Titel wandern:** Passt ein Titel nicht in die Zeile, läuft er von rechts nach links und beginnt von vorn, im Player und in den Listen. Mit ausgeschalteten Animationen bleibt er stehen.

## 3.8.1.0
Der Reiter „Hörbücher“ geht wieder, und beim Neustart von Jellyfin wartet Music Look, bis der Server ganz oben ist.

- **Behoben: Reiter „Hörbücher“.** Hatte ein Hörbuch-Ordner kein eigenes Bild, stürzte die Ansicht ab und wechselte zur klassischen Ansicht (Fehler seit 3.6.0.0).
- **Behoben: Fehlermeldungen beim Neustart.** Music Look startet erst, wenn Jellyfin seinen Start als abgeschlossen meldet. Eine feste Wartezeit gibt es nicht mehr. Offene Seiten fragen nur noch nach, ob der Server bereit ist, und machen dann von selbst weiter.
- **Behoben: Fehler im Serverprotokoll bei Jellyfin 12.** Jede Rückkehr in den Browser-Tab löste einen vergeblichen Verbindungsversuch aus („Token is required“, WebSocket 1006).
- **Schnelleres Herunterfahren:** Eine laufende Jam hält Jellyfin beim Beenden nicht mehr bis zu 15 Sekunden auf.
- **Eingangsordner:** Fehlt der Ordner, steht das einmal im Protokoll statt bei jedem Durchlauf.
- **README:** Abschnitte für 3.3 bis 3.8 ergänzt.

## 3.8.0.0
Die Jam ist neu aufgebaut: Musik läuft auf genau einem Gerät, alle steuern mit, und Befehle kommen sofort an.

- **Behoben: Musik auf mehreren Geräten gleichzeitig.** Es spielt nur noch das gewählte Gerät, am Anfang das der Person, die die Jam gestartet hat.
- **Behoben: verzögertes Pausieren.** Pause, Weiter, Zurück und Spulen wirken sofort, egal wer tippt. Vorher fragte jedes Gerät nur alle 1,5 Sekunden nach.
- **Gleiche Rechte:** Alle fügen Titel hinzu, springen vor und zurück, spulen und pausieren. Ein angetippter Titel läuft in der Jam statt auf dem eigenen Gerät.
- **Gerät wählen:** Unter „Geräte“ stehen die Geräte der Jam. Gehört das Gerät jemand anderem, muss diese Person zustimmen. Lehnt sie ab oder antwortet 30 Sekunden nicht, erfährst du es.
- **Einladungen:** Wer die Jam gestartet hat, lädt Konten direkt ein und kann Personen entfernen.
- **Leichter beitreten:** Ein vollständiger Code oder ein eingefügter Link genügt, ohne Knopf.
- **Laufende Musik geht mit:** Startest du eine Jam, während Musik läuft, spielt sie ohne Pause in der Jam weiter.
- **Jam-Rechte je Konto (Administrator):** starten und beitreten, nur beitreten oder keine Jams. Einstellbar im Profil des Kontos im Dashboard und in den Plugin-Einstellungen.

## 3.7.0.0
Der Musik-Import erkennt viel mehr Dateien selbst, auch bei mehreren Hundert auf einmal.

- **Jede Datei wird nachgeschlagen:** Steht ein Titel nicht in deiner Spotify-Liste, sucht Music Look ihn bei Deezer und übernimmt sichere Treffer selbst. Vorher musstest du jeden dieser Treffer bestätigen.
- **Besserer Vergleich:** Längere Videofassungen, Kanalnamen wie „…VEVO“ und „… - Topic“, „Remastered“, Unterstriche, fehlende Bindestriche und kleine Schreibfehler stören nicht mehr. Live, Remix und Karaoke bleiben getrennt.
- **Behoben:** Von mehreren eingefügten Titel-Links zählten nur die ersten 20. Jetzt gehen bis zu 3000, und ein unlesbarer Link stoppt den Import nicht mehr.
- **Hinweis bei langen Playlists:** Spotify gibt über einen Playlist-Link nur die ersten 100 Titel heraus. Das Fenster sagt es dir jetzt.
- **Neu: „Offene neu zuordnen“.** Dateien, die noch auf dich warten, werden ohne neues Hochladen noch einmal geprüft, auf Wunsch mit neuen Links.
- **Übersicht:** Oben steht, wie viele Dateien erkannt sind. Was dich braucht, steht zuerst.
- **Schneller bei vielen Dateien:** Die Titelliste wird nur noch einmal gespeichert statt einmal pro Datei.

## 3.6.0.0
Ordner zum Einsortieren lassen sich frei eingeben und werden sofort geprüft. Beim Seitenwechsel bricht Music Look ab, was niemand mehr braucht.

- **Eigene Ordner:** Musik-, Hörbuch- und Podcastordner wählst du aus den Bibliotheken oder gibst mit „Anderer Ordner“ einen Pfad ein.
- **Sofort geprüft:** Nach dem Einfügen steht unter dem Feld, ob es den Ordner auf dem Server gibt, ob Jellyfin dort schreiben darf und wie viel Platz frei ist. Es gibt auch einen Hinweis, wenn der Pfad nur auf deinem PC gilt oder der Ordner zu keiner Bibliothek gehört.
- **Verständlichere Texte:** Lange Erklärungen stecken in einem kleinen „i“. Der Abschnitt ist jetzt auch auf Englisch vollständig.
- **Alte Anfragen abbrechen:** Verlässt du eine Seite oder tippst in der Suche weiter, werden die alten Abfragen abgebrochen. Was die Warteschlange noch braucht, lädt weiter.
- **Aufräumen beim Seitenwechsel:** Das offene Sortier-Menü schließt sich, und die Bibliotheksliste lässt keine Beobachter mehr zurück.
- **Für Entwickler:** Neuer Endpunkt `POST MusicLook/Import/Check` (nur Administratoren) prüft einen noch nicht gespeicherten Ordner.

## 3.5.0.0
Einladungen zur Jam führen direkt in die Jam, und der Server-Teil ist besser abgesichert.

- **Behoben: Einladungslink zur Jam.** Nach dem Beitritt öffnet sich Music Look mit der Jam. Vorher blieb die Startseite von Jellyfin stehen.
- **Neu: Hinweis auf der Anmeldeseite.** Er zeigt, zu welcher Jam du eingeladen bist, und kopiert den Code für die Jellyfin-App. Auf iPhone und iPad öffnet er sie auch.
- **Behoben:** Ist der Server kurz nicht erreichbar, geht die Einladung nicht mehr verloren.
- **Einstellungen des Plugins werden geprüft:** Zahlen bleiben in sinnvollen Grenzen, ungültige Farben, Adressen und Pfade werden nicht übernommen.
- **Import:** Jeder Auftrag hat feste Zustände, und nur sinnvolle Wechsel sind möglich. Vorhandene Aufträge bleiben lesbar.
- **Für Entwickler:** Lieblingssongs, Einstellungen, Hörzähler und Lücken-Daten nutzen dieselbe Logik zum Laden, Sperren und Speichern (`JsonStore`). Das Format der Dateien ist gleich geblieben.

## 3.4.0.0
Music Look zeigt beim Öffnen sofort etwas an, und die Lieblingssongs sind gleich bedienbar.

- **Sofortiger Start:** Statt eines schwarzen Bildschirms steht gleich der letzte Stand der Seite da, bis die App bedienbar ist. Beim allerersten Öffnen erscheinen Platzhalter. Gespeichert wird nur der sichtbare Ausschnitt im Browser, und nur für das angemeldete Konto wird er gezeigt.
- **Schneller geladen:** Der Browser behält die Dateien des Plugins bis zum nächsten Update, statt sie alle fünf Minuten neu zu holen. Einstellungen und Bibliotheken kommen zuerst aus dem gemerkten Stand und werden dann abgeglichen.
- **Lieblingssongs in zwei Schritten:** Zuerst die obersten 40 Titel, sofort anklickbar und abspielbar, der Rest folgt im Hintergrund.
- **Teile bei Bedarf:** Das Fenster des Equalizers, der Spotify-Import, die Statistik und die Seite „Downloads“ laden erst beim Öffnen. Wer Titel auf dem Gerät gespeichert hat, bekommt sie im Hintergrund, damit alles auch ohne Server geht.

## 3.3.1.0
Playlists mit doppelten Titeln spielen richtig, und beim Verschieben siehst du, wo der Titel landet.

- **Behoben: falscher Titel nach dem Antippen.** Stand ein Titel doppelt in der Playlist, spielte Jellyfin alles dahinter verschoben ab, oder es startete gar nichts.
- **Behoben: Markierung.** Steht derselbe Titel mehrmals in der Playlist, ist nur noch die Zeile grün, die wirklich läuft.
- **Behoben: Bearbeiten mit doppelten Titeln.** Verschieben trifft das gewählte Exemplar, und Entfernen löscht nicht mehr beide. Auch mehrere schnelle Verschiebungen hintereinander stimmen jetzt.
- **Neu: Vorschau beim Verschieben.** Die Zeile folgt dem Finger oder der Maus, die anderen rücken beiseite, und ein Rahmen zeigt, wo der Titel landet.
- **Für Entwickler:** Neuer Endpunkt `POST MusicLook/Playlist/{id}/Entry` (Verschieben oder Entfernen nach Position) mit denselben Rechten wie bei Jellyfin.

## 3.3.0.0
Playlists sind sofort bedienbar, und auf dem Tablet springt die Ansicht beim Laden nicht mehr um.

- **Playlists in zwei Schritten:** Zuerst erscheinen die ersten 40 Titel, sofort anklickbar und abspielbar. Der Rest kommt im Hintergrund dazu, auch in die Warteschlange. Zufall, Menü und Download warten auf die ganze Liste.
- **Startseite:** Playlist-Cover laden nicht mehr die ganze Playlist, und die Liste der Playlists wird nicht mehr doppelt abgefragt.
- **Behoben:** Beim Laden war zwischendurch die klassische Ansicht mit dem Jellyfin-Theme zu sehen.
- **Tablet:** Ein Tipp auf den Künstlernamen in einer Titelzeile spielt den Titel, wie am Handy. Mit der Maus öffnet er weiter den Künstler.
- **Für Entwickler:** Neuer Endpunkt `GET MusicLook/Playlist/{id}/Tracks?limit=` mit derselben Rechteprüfung wie bei Jellyfin.

## 3.2.3.0
Playlist-Seiten sind schneller fertig geladen.

- Die Titelliste einer Playlist wird beim Öffnen nur noch einmal vom Server geladen statt zweimal. Der Bereich „Spotify-Abgleich“ unter den Titeln erscheint dadurch gleich mit der Liste.

## 3.2.2.0
Jeder Server sieht im Katalog nur noch Versionen, die zu ihm passen.

- **Getrennte Repository-Adressen:** Jellyfin 12 benutzt weiter `manifest.json`, Jellyfin 10.11 die neue Adresse `manifest-10.11.json` (Test-Kanal: `manifest-test-10.11.json`). Wer Jellyfin 10.11 hat, trägt die neue Adresse einmal ein.
- **Eine Versionsnummer für beide:** Die zusätzliche `.1` für Jellyfin 12 entfällt.
- **Technik:** Die Läufe in GitHub Actions tragen wieder die Commit-Nachricht als Titel.

## 3.2.1.0
Weniger Anfragen beim Öffnen einer Seite. Version 3.2.1.0 ist für Jellyfin 10.11, 3.2.1.1 für Jellyfin 12.

- Beim ersten Öffnen von Album, Künstler oder Playlist wurde dieselbe Nachschlage-Anfrage zweimal gleichzeitig geschickt. Jetzt geht sie einmal raus.

## 3.2.0.0
Einstellungen, Musik-Import und fünf Korrekturen. Version 3.2.0.0 ist für Jellyfin 10.11, 3.2.0.1 für Jellyfin 12.

**Neu**
- **Einstellungsseite** „Music Look Einstellungen“ mit über 40 Einstellungen je Benutzer, Suche, Zurücksetzen, Sichern und Einlesen. Administratoren geben im Dashboard Vorgaben vor oder sperren sie.
- **Musik importieren** (nur Administratoren): Upload in Teilen mit Fortsetzen oder Eingangsordner, Angaben aus Spotify-Link, importierten Playlists und Deezer (in der Vorgabe aus), Tags und Cover ohne Neukodierung, Ablage als Albuminterpret / Album / Titel, Originale bleiben erhalten.
- **Lange Hörbücher aufteilen** beim Import: Teile von höchstens 5 Minuten, möglichst in Sprechpausen, mit Vorschau und privater Playlist.

**Korrigiert**
- Zufall neben „Play“ mischt wirklich beim Start und der Knopf leuchtet grün mit Punkt, in Playlist, Album, Künstlerseite und Player.
- Lieblingssongs: Ein neues Herz geht nicht mehr verloren, wenn der Titel gerade läuft; zuletzt Geherztes steht oben.
- Am Handy ist der Künstler in Titelzeilen kein Link mehr.
- „Reinhören“ ist abschaltbar (Vorgabe: aus); der Play-Knopf behält am Handy seine Größe.
- Wird am Handy weitergehört, während der Browser offen ist, folgt der Browser mit nutzbaren Tasten.

**Technik**
- Ein Push auf `main` startet keinen Build mehr.
- Mit eingeschaltetem Online-Abgleich sortiert der Eingangsordner nicht mehr blind; unsichere Dateien warten im Import-Fenster.

## 3.1.0.0
Stabilität und Jellyfin 10.11. Version 3.1.0.0 ist für Jellyfin 10.11, 3.1.0.1 für Jellyfin 12; beide haben denselben Inhalt.
- **Jellyfin 10.11:** Wird jetzt neben 12 unterstützt. Ältere Versionen nicht.
- **Hängende Anfragen:** Kurze Abfragen brechen nach 20 Sekunden ab und werden höchstens zweimal wiederholt. Speichern und Löschen werden nie automatisch wiederholt.
- **Notausgang:** Startet Music Look nicht innerhalb von 6 Sekunden oder stürzt es zweimal ab, erscheint die klassische Ansicht mit einem Hinweis.
- **Doppelt tippen:** Legt keine zweite Playlist oder Jam an und fügt Titel nicht doppelt ein.
- **Defekte Daten im Browser:** Blockieren die Ansicht nicht mehr.
- **Weniger Last:** Zeitgeber ruhen, wenn die Seite verborgen ist und nichts läuft. Das Mitlesen der Verbindung ist nur noch bei eingeschaltetem Protokoll aktiv.
- **Fehlermeldungen:** Sagen jetzt auch, was man tun kann. Auch auf der Einstellungsseite.
- **Server:** Eine verschwundene Datei beendet „Measure gaps“ nicht mehr. Ein Fehler beim Einsortieren hält Jellyfin nicht an. Eine nicht lesbare Datei macht das Playlist-ZIP nicht mehr kaputt. Speicherfehler beim Spotify-Abgleich werden gemeldet. Bisher stille Fehler stehen im Protokoll.

## 3.0.2.0
Nur Messen, noch nichts beschleunigt.
- **Leistung:** Neuer Menüpunkt „Leistung“ unter „Protokoll (Fehlersuche)“. Standard ist aus; die Messung lässt sich starten, anhalten und zurücksetzen. Die Werte bleiben in diesem Browser (höchstens 2000 Einträge).
- **Gemessen wird:** Laden der Plugin-Dateien, Seitenaufbau (Warten auf den Server und Aufbau im Browser), Server-Anfragen je Endpunkt, teure Funktionen, Zeitgeber und Beobachter, Ruckler und Größe der Seite.
- **Ansicht:** Ampel, die 5 größten Bremsen und sortierbare Tabellen.
- **Testlauf:** Öffnet Start, Bibliothek (nur Handy), größte Playlist, ein Album, einen Künstler und die Suche je dreimal. Er startet keine Musik und speichert nichts auf dem Server. Ergebnisse lassen sich merken und vergleichen.
- **Bericht für eine KI:** „Für KI kopieren“ oder „Als .md speichern“. Ohne Titel, Namen, IDs, Serveradresse und Anmelde-Schlüssel.
- **Server:** Bei laufender Messung melden die Endpunkte des Plugins ihre Zeiten (`Server-Timing`). Administratoren sehen zusätzlich die Größe der Datendateien und die Dauer der letzten Aufgabe „Measure gaps“.

## 3.0.1.1
- **Warteschlange nach dem Start (Jellyfin 12):** Jellyfin 12 meldet die neue Warteschlange erst beim nächsten Titelwechsel. Bis dahin gilt jetzt die in Music Look gestartete Liste, damit Warteschlange, „Weiter hören“, Lücken überspringen und Autoplay stimmen.
- **Stopp nach „Stille am Ende übersprungen“:** Startet der nächste Titel nicht, versucht Music Look es genau einmal erneut.
- **Protokoll:** Jellyfins eigene „pageshow“-Meldungen und wiederholte Zeilen zur Schwester-Sitzung werden nicht mehr geschrieben. „Merken“ zeigt den wirklich gespeicherten Stand.

## 3.0.1.0
- **Sortieren:** MP3s mit „unsynchronisierten“ ID3-Tags werden richtig gelesen, auch Dateien mit der Endung `.MP3`. Unbrauchbar große Tags werden übersprungen.
- **Gespeicherte Daten sind sicherer:** Dateien werden erst vollständig geschrieben und dann ersetzt. Eine beschädigte Datei wird umbenannt (`….defekt-Datum`) statt überschrieben.
- **Hörstatistik:** In der Statistik lässt sich die Aufzeichnung abschalten und die eigenen Hördaten löschen. Werte anderer Konten erscheinen erst ab drei anderen Konten. Daten gelöschter Konten werden entfernt.
- **Jam:** Wer sich 10 Minuten nicht meldet, fällt aus der Jam. „Entfernen“ trifft immer den gemeinten Titel. Im Hintergrund fragt das Gerät seltener nach.
- **Offline-Downloads je Konto:** Jedes Konto sieht nur seine eigenen Downloads. Vorhandene Downloads übernimmt das erste Konto, das sich nach dem Update anmeldet.
- **Sicherheit:** Der Anmelde-Schlüssel steht beim Speichern im Hintergrund und bei Downloads nicht mehr in der Adresse. Für die Benutzer-Erkennung zählt nur noch Jellyfins eigene Angabe.
- **Lücken messen:** Fehlgeschlagene Messungen werden nicht mehr als „keine Stille“ gespeichert, sondern beim nächsten Lauf wiederholt. Einträge gelöschter Titel werden entfernt.
- **Kleine Fehler:** Dateinamen im Playlist-ZIP ohne Sonderzeichen wie `: ? * "`, Größengrenze beim Spotify-Abruf, schnellere Liste der Spotify-Quellen, fehlendes Löschrecht meldet 403.
- **Technik:** Alter Einbau über das Plugin „File Transformation“ entfernt (unbenutzt). Jellyfin.Controller fest auf 12.0.0. Der Build prüft auch Pushes und Pull Requests und ersetzt nie ein vorhandenes Release oder einen Manifest-Eintrag.

## 3.0.0.2
- **Titel öffnen ohne Start:** Läuft nichts, öffnet ein Tipp auf die Leiste (Handy) jetzt die Vollansicht mit dem zuletzt gehörten Titel. Musik startet erst mit dem Play-Knopf, an der gemerkten Stelle. Knöpfe, die einen laufenden Titel brauchen, sind bis dahin gesperrt.
- **Computer:** Titel und Künstler in der Leiste lassen sich auch ohne laufende Wiedergabe anklicken und öffnen Album bzw. Künstler.
- **Entfernt:** der TV-Modus für Fire TV samt Skript, Server-Route, App-Quellcode und Workflow. Auf dem Fire TV bleibt: Jellyfin-App auf dem Stick öffnen und am Handy als Gerät wählen.

## 3.0.0.1
- **TV-Modus (Fire TV, Silk-Browser):** Auf Fire-TV-Geräten (Erkennung am Modellnamen „AFT…“) oder mit dem Adresszusatz `?mltv=1` lässt sich Music Look mit der Fernbedienung bedienen: Steuerkreuz bewegt den Fokus (Zeilen, Kacheln, Knöpfe, Dialoge), Auswahl öffnet, Zurück schließt Dialog oder Vollbild-Player, Play/Pause, Titel weiter/zurück und Vor-/Zurückspulen (15 s) steuern die Wiedergabe. Regler (Lautstärke, Fortschritt, Equalizer) behalten die Pfeiltasten für sich. Auf Handy und Computer ändert sich nichts. Die Jellyfin-App auf dem Stick ist nativ und lädt keine Plugins, deshalb gilt das nur für die Weboberfläche.
- **README:** neuer Abschnitt „Auf dem Fire TV“ (Silk-Browser, Handy als Fernbedienung, Vega OS).
- **Technik:** neue Datei `musiclooktv.js` (wird nur auf Fernsehern nachgeladen), Route `MusicLook/tv.js`.
- **Hinweis zu 3.0.0.0:** Der Test-Build 3.0.0.0 enthielt zusätzlich den Quellcode einer Fire-TV-App (Android-Rahmen), die nie als APK gebaut wurde. Sie ist wieder entfernt; Music Look läuft auf dem Stick nur über die Weboberfläche (Silk-Browser).

## 2.9.6.0
- **Doppelte Dateien – Fenster und Dialog breiter:** Liste und Lösch-Dialog sind breiter, der rote Papierkorb passt sauber in die Zeile.
- **Pfad per Hover:** Fährst du mit der Maus über einen Pfad (in der Liste und im Dialog), zeigt ein Hinweis den vollen Pfad, auch wenn er im Fenster abgeschnitten ist.
- **Lösch-Dialog: Auswahl statt nur Ja/Nein:** Der Dialog zeigt alle Dateien der Gruppe. Mit „Stattdessen löschen“ / „Doch behalten“ wechselst du, welche gelöscht wird; bei drei oder mehr Dateien können mehrere gewählt werden („2 Dateien löschen“). Mindestens eine Datei bleibt immer. Bei zwei Dateien reicht ein Klick, um zur anderen zu wechseln.
- **Verständlichere Unterschiede:** Die Überschrift lautet „Unterschiede (Bleibt ↔ Wird gelöscht)“, links steht immer die Datei, die bleibt. Qualität nennt „kbit/s“ auf beiden Seiten, die Länge steht mit Einheiten („4 Min. 16 Sek.“). Bei mehreren Dateien sind die Zeilen nummeriert.
- **Leeres Album mitlöschen:** War die gelöschte Datei der einzige Titel ihres Albums, löscht der Server auch die Cover-Bilder und den dann leeren Albumordner. Das passiert nur, wenn im Ordner sonst nichts liegt außer Bildern und .nfo/.lrc-Dateien, nie bei Unterordnern, anderen Dateien oder dem Bibliotheksordner selbst. (Neuer Server-Aufruf; mit einem älteren Plugin fällt Music Look auf das normale Löschen zurück.)
- **Jam: Cover und Profilbilder:** Der Abschnitt „Als Nächstes · Jam …“ in der Warteschlange bleibt als eigener Block getrennt, zeigt jetzt aber das Cover jedes Titels und das kleine Profilbild der Person, die ihn hinzugefügt hat (Hinweistext: „Hinzugefügt von …“), dazu die Profilbilder aller Teilnehmer.
- **Jam: Wer ist dabei:** Das Jam-Fenster listet alle Teilnehmer mit Profilbild, Name, „Gastgeber“ und der Zahl hinzugefügter Titel, dazu Fun Facts (Laufzeit, gespielte Titel, wer die meisten hinzugefügt hat, Restspielzeit, Lieblingskünstler der Jam).
- **Jam: Pause und Weiter für alle:** Jede Person in der Jam kann pausieren und fortsetzen, auch ohne selbst die Verbindung zur Box zu haben. Der Befehl geht an den Server; das Gerät, das gerade spielt, führt ihn beim nächsten Abgleich aus (rund 1 bis 2 Sekunden). Dasselbe tut der Pause-Knopf in der Player-Leiste auf einem Gerät, das nur zuhört, sowie der neue Knopf „Pause für alle“ im Jam-Fenster. „Hier mithören“ bleibt für alle, die den Titel selbst abspielen wollen.
- **Jam: automatisch beenden:** Bleibt nur noch eine Person übrig, wird die Jam beendet (die letzte Person wird entfernt und bekommt einen Hinweis). Vorgabe: an. Ändern lässt es sich pro Jam mit dem Haken „Jam beenden, wenn nur noch eine Person übrig ist“ im Jam-Fenster (nur der Gastgeber) und als Vorgabe für neue Jams in den Plugin-Einstellungen im Dashboard.
- **Geplante Aufgabe auf Englisch, ohne „Music Look:“ davor:** Die Aufgabe heißt jetzt „Measure gaps at the start and end of tracks“ (Dashboard → Geplante Aufgaben, Kategorie „Music Look“). Beschreibung und Protokollmeldungen sind ebenfalls englisch, so gibt es keine Probleme mit Umlauten mehr.

## 2.9.5.0
- **Songtext bleibt offen:** Ein Klick auf eine andere Playlist links schließt das Songtext-Feld rechts nicht mehr. Nebenwirkung: Die Zurück-Taste (Android) schließt das angedockte Titel-Fenster rechts nicht mehr mit.
- **Reihenfolge-Symbol zentriert:** Das Symbol neben „Eigene Reihenfolge“ in „Deine Bibliothek“ sitzt jetzt mittig zur Beschriftung.
- **Spotify-Cover (Diagnose):** Nach dem Import fragt Music Look beim Server nach, ob das eigene Cover angekommen ist, und schreibt es ins Protokoll („Spotify-Cover: …“, dazu die Bilder aus den Spotify-Daten). Ist es nicht angekommen, erscheint ein Hinweis. Die Ursache ist damit noch nicht behoben, sondern eingrenzbar.
- **Statistik neu geordnet:** Karten oben (neu: Überspringquote), darunter Reiter für Top-Titel, Künstler, Genres, Jahrzehnte, Zuletzt gehört und Überspringen.
- **Überspringen auswerten:** Music Look zählt je Titel, ob du ihn zu Ende hörst oder früher weiterschaltest (nach wie vielen Sekunden, zu welcher Uhrzeit). Der Reiter „Überspringen“ zeigt ein Uhrzeit-Diagramm und die meist übersprungenen Titel; andere Konten erscheinen nur als Zahl („1 von 2 anderen Konten überspringen ihn auch“), ohne Namen. Die Daten liegen auf dem Server (`listen.json`) und brauchen Zeit, bis sie aussagekräftig sind.
- **Statistik fürs Autoplay:** Beim automatischen Weiterspielen werden die Vorschläge nach deinem Hörverhalten geordnet: Lieblinge und oft Gehörtes nach vorn, oft Übersprungenes und gerade erst Gespieltes nach hinten oder ganz heraus, derselbe Künstler nicht direkt hintereinander. Abschaltbar im Reiter „Überspringen“.
- **Lücken überspringen (neu):** Stille am Anfang eines Titels wird übersprungen, bei Stille am Ende wird zum nächsten Titel geschaltet. Schalter unter dem Equalizer („Lücken überspringen“, Vorgabe an). Gemessen werden die Lücken von der neuen geplanten Aufgabe **„Measure gaps at the start and end of tracks“** (Dashboard → Geplante Aufgaben, Vorgabe täglich 03:30; auf wöchentlich umstellbar). Sie nutzt ffmpeg (`silencedetect`, −55 dB, mind. 0,15 s) auf den ersten und letzten 12 Sekunden jedes Titels und misst nur neue oder geänderte Dateien erneut. Der erste Lauf kann bei großen Bibliotheken Stunden dauern; Ergebnisse werden laufend gespeichert.

## 2.9.4.0
- **Playlist bearbeiten: Titel per Ziehen verschieben:** In der Bearbeiten-Ansicht lässt sich jeder Titel am Griff links (sechs Punkte) mit der Maus oder dem Finger an eine beliebige Stelle ziehen (ein einziger Verschiebe-Aufruf an Jellyfin). Die Pfeile hoch/runter bleiben.
- **Doppelte Dateien: löschen mit Warnung, Dateigröße:** Jede Datei zeigt jetzt ihre Größe. Der rote Papierkorb daneben (nur mit Löschrecht) fragt vorher nach: Warnung, dass die Datei von der Festplatte des Servers gelöscht wird, dazu kurz die Unterschiede zu den anderen Dateien der Gruppe (Größe, Länge, Qualität, Format) oder der Hinweis, dass es keine gibt.
- **Scrollbalken wie bei Spotify:** Jede Liste, die länger werden kann, hat am Computer einen Scrollbalken, der erst sichtbar wird, wenn die Maus über der Liste steht. Nicht in der Titel-Vorschau ganz rechts und nicht bei den waagerechten Reihen.
- **„Alle anzeigen“ rechts oben:** Der Knopf steht jetzt als Textlink rechts in der Regal-Überschrift (auch bei Genres und intelligenten Playlists).
- **Reinhören bei jedem Künstler:** Auf der Künstlerseite spielt „Reinhören“ nacheinander kurze Ausschnitte (ab etwa 30 % des Titels, rund 15 s, mit Ein- und Ausblenden) aus bis zu fünf der meistgespielten Titel. Laufende Musik wird dafür angehalten und danach fortgesetzt.
- **Alben in Folgenreihenfolge:** Im Alben-Regal der Künstlerseite gibt es „Sortieren“: Automatisch (nach Folgennummer, wenn die Mehrzahl der Alben eine Nummer im Namen hat, sonst neueste zuerst), Folgennummer, Neueste, Älteste, A–Z. Die Wahl wird gemerkt und gilt auch für „Alle anzeigen“.
- **Such-Aliasse:** Neuer Menüeintrag „Such-Aliasse“ (Zahnrad bzw. Profilmenü). Gruppen wie „drei ???, drei Fragezeichen“ sorgen dafür, dass die Suche beide Schreibweisen findet, in beide Richtungen. Pro Konto auf dem Server gespeichert.

## 2.9.3.0
- **Spotify-Import: richtiges Cover:** Aus den Daten der Spotify-Seite wählte Music Look bisher die „größte“ Grafik. Das konnte das Profilbild des Besitzers statt des Playlist-Covers sein (je nach Playlist, deshalb mal ja, mal nein). Jetzt zählen nur Bilder, die nicht zu Besitzer, Künstlern oder Titelliste gehören. Das Protokoll nennt außerdem „Spotify-Cover: geladen / gespeichert / nicht gespeichert“ mit Bildserver, Typ und Größe, damit sich ein kaputtes Cover nachvollziehen lässt. Ob Umlaute im Namen eine Rolle spielen, konnte ich nicht nachweisen.
- **Weiterhören markiert die Playlist wieder:** Nach dem Neuladen und „Play“ mitten in einer Playlist meldet die Sitzung anfangs nur den laufenden Titel; die gemerkte Herkunft ging dabei verloren, daher fehlten Lautsprecher und grüne Markierung in „Deine Bibliothek“. Die Herkunft bleibt jetzt erhalten (30 s nach dem Start).
- **Bibliotheksliste mit fester Reihenfolge:** Neue Sortierung „Eigene Reihenfolge“ (Vorgabe für Playlists). Die Liste springt nicht mehr, wenn du eine Playlist öffnest; markiert wird nur (grün, Lautsprecher). Neue Playlists und neu gefolgte Künstler werden unten angehängt. Beim ersten Start wird die bisher sichtbare Reihenfolge übernommen. Verschieben: Zeile ziehen (am Handy lang drücken und ziehen) oder Alt + Pfeil hoch/runter; lässt sich über das Menü „Sortieren nach“ jederzeit durch Zuletzt, Kürzlich hinzugefügt, Alphabetisch oder Ersteller*in ersetzen, die eigene Reihenfolge bleibt dabei erhalten. „Lieblingssongs“ bleibt oben. Die Reihenfolge wird im Konto gespeichert und gilt auf jedem Gerät.
- **Sichtbare Scrollbalken am Computer:** Bibliotheksliste links, Hauptfenster (rechts, zwischen Hauptfenster und Titel-Vorschau) und Titel-Vorschau rechts zeigen eine schmale Bildlaufleiste, wenn der Inhalt länger ist.

## 2.9.2.0
- **Künstlerseite zeigt alle Alben:** Das feste Limit von 100 Alben ist weg (jetzt bis zu 10.000); die Zahl im Kopf („… Alben“) stimmt damit auch. Die Liste „Beliebte Titel“ lädt weiterhin höchstens 500 Titel.
- **„Alle anzeigen“ bei Reihen:** Passen nicht alle Kacheln einer Reihe nebeneinander, steht neben der Überschrift „Alle anzeigen“ und öffnet alle Kacheln als Raster in mehreren Reihen untereinander (Künstler-Alben, Zuletzt gehört, ähnliche Künstler usw.). Reihen mit eigenem Knopf (Genres, intelligente Playlists) bleiben unverändert. Nach dem Neuladen der Seite ist diese Ansicht leer und führt zurück.
- **Künstlern folgen:** Auf der Künstlerseite gibt es „Folgen“ / „Folge ich“ (in Jellyfin als Favorit des Künstlers gespeichert). Gefolgte Künstler stehen in „Deine Bibliothek“ unter Playlists, mit „Künstler“ statt „Playlist“, und folgen der gewählten Sortierung.
- **Wiederholen und Autoplay:** Hatte Autoplay schon Titel angehängt und wird danach „Wiederholen“ eingeschaltet, nimmt Music Look diese Fremdtitel wieder aus der Warteschlange (der aktuelle Titel läuft an derselben Stelle weiter), damit nach dem Ende der Playlist nicht ein Titel von außerhalb kommt. Das Protokoll nennt dies („Wiederholen an: … Autoplay-Titel aus der Warteschlange genommen“).
- **Spotify-Abgleich: „doppelt“ lässt sich verknüpfen:** Auch als „doppelt“ markierte Titel (z. B. zweiter Titel desselben Künstlers mit Zusatz wie „(Live)“) haben jetzt „Verknüpfen“. Von Hand verknüpfte Titel behalten ihre Datei, der automatisch gefundene Titel wird zum Doppelten.
- **Doppelte Dateien finden (nur Administratoren):** Im Profilmenü erscheint „Doppelte Dateien“ nur für Administratoren. Die Suche liest die Musikbibliothek und gruppiert nach wählbaren Merkmalen (Titel, Künstler, Album, Dauer; Standard Titel + Künstler); die Liste sieht aus wie der Spotify-Abgleich und zeigt Album, Länge und Dateipfad. Es wird nichts gelöscht; ein Tipp öffnet das Album.
- **Songtext bleibt offen:** Meldet die Sitzung beim Titelwechsel länger keinen Titel, schloss sich bisher die Ansicht samt Songtext. Jetzt bleiben Songtext (Panel rechts und „Songtext groß“) bis zu 90 s offen und zeigen danach den Text des neuen Titels; geschlossen wird nur mit dem Schließen-Knopf.

## 2.9.1.0
- **Genres zusammengeführt:** Schreibweisen desselben Genres (z. B. „Hip Hop“, „Hip-Hop“, „hip hop“, „Pop-Rock“/„pop rock“, „Électro“/„Electro“, „Rap/Hip Hop“/„Hip-Hop/Rap“) erscheinen nur noch als eine Karte. Angezeigt wird die Schreibweise mit den meisten Titeln; ein Klick lädt die Titel aller Schreibweisen. Titel, die der Server ohnehin unter beiden Schreibweisen führt (Groß-/Kleinschreibung, Bindestrich), werden nicht doppelt gezählt. Auch intelligente Playlists mit einem Genre schließen die zusammengeführten Schreibweisen ein.
- **Genre-Kacheln nach Farbe sortiert:** In der Genre-Übersicht stehen die Kacheln nach Farbton geordnet, sodass von links oben nach rechts unten ein weicher Farbübergang entsteht. Jede Kachel behält ihren früheren Look und ihre Farben. Die Genre-Reihe auf der Startseite bleibt unverändert (nach Titelzahl).
- **Jam: Live-Anzeige auf allen Geräten:** Das Gerät, das den Jam-Titel spielt, meldet Position und Pause an den Server (nur bei Änderung, sonst alle 8 s). Ein Gerät, das nur zuhört, zeigt in der Leiste unten den laufenden Jam-Titel mit Fortschritt statt „pausiert“. Dort startet Play (bei pausiertem Jam) oder „Hier mithören“ im Jam-Fenster den Titel an der Jam-Position, „Weiter“ schaltet die gemeinsame Warteschlange weiter. Neue Server-Schnittstelle `POST MusicLook/Jam/{code}/Report`; die Kennung der Meldung ist ein Zufallswert pro Seite, keine Geräte-Kennung.
- **Jam: „Als Nächstes“ sichtbar:** Im Jam-Fenster (mit „Läuft gerade“, Fortschritt und gespielten Titeln abgeblendet) und in der Warteschlange rechts bzw. in der Vollansicht stehen die folgenden Jam-Titel. Die Sitzung des Geräts kennt immer nur den aktuellen Titel, deshalb war die Folge bisher in keiner Liste zu sehen.
- **Jam: kein Zufalls-Autoplay:** Läuft eine Jam, hängt das Autoplay nichts an; die gemeinsame Warteschlange bestimmt die Folge.
- **Jam im Protokoll:** Das Protokoll nennt Jam-Ereignisse („Jam: Eintrag …“, „Jam: spiele Seq …“, „Jam: Titelende …“, „Jam: melde …“), damit sich ein Titelwechsel auf einem Gerät nachvollziehen lässt.

## 2.9.0.0
- **Jellyfins eigene Player-Leiste öffnet Music Look:** Auf der Startseite und anderen Jellyfin-Seiten führte Antippen der Leiste unten zur alten Wiedergabeseite (`#/queue`). Jetzt öffnet sich Music Look mit dem Player (Handy: Vollansicht, Computer: rechte Spalte). Die Knöpfe der Leiste und Links darin bleiben bei Jellyfin. Gilt nicht, wenn die Spotify-Ansicht in den Einstellungen abgeschaltet ist.
- **Künstler aus der Titelzeile:** In allen Titellisten ist der Künstlername anklickbar und öffnet den Künstler, ohne den Titel zu starten. „Zurück“ geht an dieselbe Stelle der Liste zurück.
- **Credits anklickbar:** Interpret, Album und Genre öffnen die Künstlerseite, das Album bzw. die Titel dieses Genres. Das Jahr bleibt vorerst Text.
- **Songtext in der rechten Spalte (Computer):** Die Hervorhebung lief nur mit offener Vollansicht mit; jetzt läuft sie mit. Beim nächsten Titel zeigt das Panel den neuen Text, ohne Songtext einen Hinweis. Songtext und Warteschlange öffnen sich nicht mehr übereinander; das Symbol des offenen Panels ist grün, der Hinweistext lautet „… anzeigen“ bzw. „… ausblenden“.
- **Freigabe für weitere Nutzer:** „1 Änderung fehlgeschlagen“ beim Hinzufügen eines Nutzers zu einer privaten Playlist. Ursache laut Jellyfin-Quellcode (nicht live am Fehler nachgestellt): Der Einzelaufruf `POST /Playlists/{id}/Users/{nutzer}` sucht die Playlist mit der Kennung des neuen Nutzers, der sie noch nicht sehen darf, und bricht mit einem Serverfehler ab. Das Plugin sendet die ganze Freigabeliste jetzt in einer Anfrage (`POST /Playlists/{id}` mit `Users`); Nutzer, die der Dialog nicht anzeigt, bleiben unverändert.
- **Jam mit QR-Code und Link:** „Jam starten“ im Titelmenü legte bisher unbemerkt eine Jam an („Zur Jam hinzugefügt“). Jetzt startet es die Jam und zeigt sofort QR-Code und Einladungslink (kopieren, teilen). Wer den Link öffnet, tritt ohne Eintippen bei, auch wenn zuerst die Anmeldung kommt. Läuft schon eine Jam, heißt der Eintrag „Zur Jam hinzufügen“.
- **Nie Stille nach dem letzten Titel:** Findet das Autoplay keine passenden neuen Titel (kleine Bibliothek, alles schon in der Warteschlange), hängt es zufällige Musik aus den Musikbibliotheken an. Das Autoplay arbeitet weiter nur, solange die Music-Look-Ansicht geöffnet ist.

## 2.8.0.0
- **Lautheit anheben (ein/aus):** Im Equalizer-Dialog neue Zeile „Lautheit anheben“: Aus · +4 dB (wie Spotify) · +7 dB (laut). Jellyfins eigene Angleichung zielt auf −18 LUFS, Spotify auf −14; deshalb klingen Jellyfin-Titel bei gleicher Reglerstellung zurückhaltender. Ein Begrenzer arbeitet auf dem Pegel nach Jellyfins Angleichung und verhindert Übersteuern; bei leiser gemasterten Titeln kommt die volle Anhebung an, bei bereits vollen Aufnahmen wird nur begrenzt. Voreinstellungen (Musik, Bass …) ändern die Lautheit nicht. Standard: Aus.
- **Test-Kanal für Releases:** Ein Tag `test-v…` baut als Pre-Release und trägt nur `manifest-test.json` ein, sodass Testbuilds über ein zweites Repository in Jellyfin installiert werden können, ohne das stabile Manifest zu ändern.

## 2.7.1.0
- **Sofort-Anzeige beim Antippen:** Der angetippte Titel erscheint sofort im Mini-Player und ist in der Liste markiert. Bisher kam beides erst, wenn die Sitzung den Titel meldete (im Protokoll 3–5 s nach dem Antippen, obwohl der Ton schon lief). Startet der Titel nicht, verschwindet die Vorab-Anzeige wieder, und die Prüfung „läuft der Titel?“ zählt sie nicht als Erfolg. Das Protokoll nennt bei „Abgelehnt: …“ jetzt auch den Pfad der Anfrage (ohne Adresse und Kennungen).

## 2.7.0.0
- **Downloads einzeln entfernen:** „Download entfernen“ steht jetzt im Drei-Punkte-Menü jedes geladenen Titels, auch wenn er über eine Liste (Playlist, Album) geladen wurde. Bisher ging das nur über die ganze Liste. Die Liste gilt danach als teilweise geladen und lädt den Titel nicht von selbst nach; über den Download-Knopf der Liste kommt er wieder dazu.
- **Datei löschen:** Neuer Menüeintrag „Datei löschen“ bei Titeln und Alben für Konten mit Löschrecht. Vor dem Löschen fragt das Plugin beim Server nach, ob das Konto diesen Eintrag löschen darf, und zeigt eine Rückfrage. Gelöscht wird wie in der klassischen Ansicht über Jellyfins eigenen Endpunkt, also auch die Datei auf der Festplatte.
- **Metadaten bearbeiten, Bild ersetzen:** Neuer Menüeintrag „Metadaten bearbeiten“ bei Titeln, Alben und Künstlern (nur Administratoren, so verlangt es Jellyfin). Felder: Name, Künstler, Album, Album-Künstler, Titel- und CD-Nummer, Jahr, Genres (je nach Art des Eintrags); das Bild lässt sich ersetzen oder entfernen. Gespeichert wird in Jellyfins Datenbank, die Tags in der Datei bleiben unverändert.
- **Spotify-Abgleich findet entfernte Titel wieder:** Wurde ein Titel einer importierten Playlist von Hand aus der Playlist entfernt (z. B. falsche Aufnahme), gilt er wieder als fehlend: Er steht unter „Fehlend“ (mit „Verknüpfen“) und wird bei „Jetzt aktualisieren“ und der Automatik wieder gesucht. Die entfernte Datei wird dabei nicht erneut vorgeschlagen, nur eine andere passende.
- **Zwei Sitzungen für dasselbe Gerät:** Führt der Server zwei Sitzungen mit der Kennung dieses Geräts, konnten Abspielbefehle an die eine gehen und die Anzeige aus der anderen kommen (im Protokoll: Befehl an eine Sitzung, Titel-Zeile aus einer anderen, pausierten). Befehle und Anzeige wählen jetzt dieselbe Sitzung: fernsteuerbar, dann Client-Name dieser Seite, dann zuletzt aktiv.
- **Protokoll:** Beim Abspielen steht, wie viele Millisekunden nach dem Antippen der Befehl an die Sitzung ging und wann der Titel lief; so ist erkennbar, ob eine Wartezeit im Plugin oder bei Jellyfin entsteht. Autoplay schreibt, ob und wie viele Titel angehängt wurden; „Sitzung meldet nichts mehr“ nennt Platz in der Warteschlange und ob Autoplay an ist.
- **Importierte Playlists: nachgeladene Titel stehen an ihrem Platz.** Wurde ein fehlender Titel später verknüpft, bei „Jetzt aktualisieren“ gefunden oder von der automatischen Aktualisierung übernommen, landete er am Ende der Playlist. Jetzt wird er hinter den Titel gesetzt, der in der gespeicherten Spotify-Quelle davor steht (steht keiner davor, an den Anfang). Alle anderen Titel bleiben, wo sie sind, auch von dir verschobene. Die Option „Reihenfolge wie bei Spotify“ (komplette Angleichung) bleibt unverändert.
- **Falsche Aufnahmen:** Neuer Eintrag „Falsche Aufnahme merken“ im Menü jedes Titels (Listen, Alben, Playlists, Player). Der Titel kommt in die normale Jellyfin-Playlist „Falsche Aufnahmen“ (wird beim ersten Mal privat angelegt, auch in anderen Apps sichtbar und abspielbar). Der Titel bleibt, wo er ist; ein Titel steht nur einmal in der Liste. So siehst du, bei welchen Aufnahmen Name und Einordnung stimmen, aber der Ton nicht.

## 2.6.1.0
- **Fernsteuerung nach Konto-Wechsel (Android-App):** Ursache gefunden: Die App meldet nach dem Abmelden und Anmelden mit einem anderen Konto die Geräte-Kennung der Anfragen (Weboberfläche) und die des Steuerkanals (WebSocket) unterschiedlich. Der Server hängt den Kanal an die Kennung im Geräte-Eintrag des Tokens, die Weboberfläche meldet ihre Fähigkeiten unter einer anderen Kennung: Beide Sitzungen zeigen „SupportsRemoteControl: false“, Abspielbefehle werden angenommen, aber nicht ausgeführt. Jetzt sucht das Plugin die Schwester-Sitzung (gleiche App, gleiches Gerät, gleicher Benutzer, Kennung beginnt gleich), meldet für sie die Fähigkeiten und schickt die Befehle dorthin; Titel und Position kommen weiter aus der eigenen Sitzung. Findet sich keine, spielt der Notweg wie bisher. Dauerhaft behebt das erst eine saubere Neuanmeldung (Gerät im Dashboard unter Geräte entfernen, in der App abmelden, App beenden, anmelden).
- **WebSocket-Neuaufbau und „zu“-Prüfung entfernt:** Der alte Client hängt den Schlüssel als `api_key` an, den Jellyfin 12 ablehnt („Token is required“ im Server-Protokoll). Jeder Neuaufbau schlug sofort fehl (Code 1006), die Prüfung meldete auch im funktionierenden Firefox „zu“. Das Plugin fasst den WebSocket nicht mehr an; die Hinweismeldung „nicht mit dem Server verbunden“ entfällt.
- **Notweg:** Die Stream-Adresse benutzt `ApiKey` statt `api_key` (von Jellyfin 12 nicht mehr angenommen).
- **Protokoll:** Die Zeile „Sitzung …“ nennt Anfang, Länge und Ende der Geräte-Kennung von Web-Client und Sitzung (z. B. `ffd9..13..78e`), damit auseinanderlaufende Kennungen sofort auffallen; der Diagnosebericht zeigt die Länge der Kennung statt des WebSocket-Zustands.

## 2.6.0.0
- **Notweg ohne Fernsteuerung:** Das Protokoll aus der Android-App zeigte, dass der WebSocket der App dauerhaft zu ist („WebSocket=zu“, „Fernsteuerung=false“, auch nach erneutem Verbinden). Abspielbefehle werden dann vom Server angenommen, aber nie ausgeführt (und das Gerät fehlt in der Geräteliste im Web). Meldet die Sitzung dieses Geräts keine Fernsteuerung, spielt das Plugin den Titel jetzt selbst: eigenes Audio-Element, Strom direkt vom Server (`Audio/{id}/stream?static=true`; bei nicht abspielbarem Format ein zweiter Versuch umgewandelt als MP3 über `Audio/{id}/universal`). Beginn, Fortschritt (alle 10 s, bei Pause/Spulen) und Ende werden an Jellyfin gemeldet (`Sessions/Playing`, `/Progress`, `/Stopped`), damit Zähler, „zuletzt gehört“ und „Weiter hören“ stimmen. Warteschlange, Weiter/Zurück, Spulen, Titel anhängen und Sperrbildschirm-Tasten laufen über dieselbe lokale Wiedergabe wie bei heruntergeladenen Titeln. Kommt die Fernsteuerung zurück, geht der nächste Start wieder über die Sitzung. Ein Hinweis sagt einmal, dass direkt auf dem Gerät gespielt wird.
- Das Warten auf die Fernsteuerung ist kürzer (3 s) und wird nach einer Feststellung 45 s lang nicht wiederholt.
- **WebSocket im Protokoll:** Öffnen, Fehler und Schließen jedes WebSockets (nur Pfad, Dauer und Schließ-Code, keine Adresse und kein Schlüssel). So lässt sich klären, warum die Verbindung der App zugeht (z. B. Reverse-Proxy ohne WebSocket-Weiterleitung, Zertifikat).
- Hinweis: Die Stream-Adresse enthält wie bei Jellyfins eigenem Player den Zugangsschlüssel des angemeldeten Benutzers; sie wird nur an das Audio-Element gegeben und nie im Protokoll gespeichert.

## 2.5.1.0
- **Kein Titel startet in der Android-App (Fernsteuerung weg):** Das Protokoll zeigte, dass die Sitzung der App keine Fernsteuerung meldete – Abspielbefehle werden dann vom Server angenommen, vom Gerät aber nie ausgeführt. Der WebSocket des Web-Clients wird jetzt geprüft und bei Bedarf neu aufgebaut: beim Zurückkehren in die App, bei fehlender Fernsteuerung, bei „Weiter hören“ und wenn ein Titel nicht startet (nur öffentliche Methoden des ApiClient; höchstens alle 8 s). Eine klare Meldung nennt in dem Fall die fehlende Verbindung statt nichts.
- **„Weiter hören“ wartete fast eine Minute:** Die Wartezeiten auf die Fernsteuerung (6 s im Abspielen, 8 mal in „Weiter hören“) vervielfachten sich. Jetzt höchstens etwa 7 s.
- **Titel in der Leiste verschwindet, nichts startet:** Beobachtete das Handy ein anderes, pausiertes Gerät (automatisch übernommen) und man tippte einen Titel an, wurde das andere Gerät sofort gestoppt. Jetzt wird es erst gestoppt, wenn der neue Titel hier wirklich läuft; startet er nicht, bleibt dort alles beim Alten.
- **Protokoll:** wird alle 5 s statt 20 s geschrieben (Zeilen gingen verloren, wenn die App vorher in den Hintergrund ging); Gerätename wird erkannt (stand vorher „?“, wenn der Client beim Start noch nicht bereit war); neue Zeilen: Sitzung mit Fernsteuerung und WebSocket-Zustand bei jedem Abspielen, Zustand des Audio-Elements und der Sitzung, wenn ein Titel nicht startet, WebSocket-Aktionen.

## 2.5.0.0
- **Hängender Titel / Zurückspringen:** Ein nicht abspielbarer gemerkter Titel konnte „Weiter hören“ in einer Schleife halten: Die Versuche liefen im Hintergrund weiter und mischten sich ein, wenn man danach etwas anderes startete; zudem überschrieb die Sitzung, die kurz nach dem Start noch den alten Titel zeigt, den gemerkten Stand. Jetzt zählt jeder Start (`playGen`); ältere Versuche brechen ab, sobald ein neuer Start kommt. Beim Start eines Titels wird der Stand der Sitzung nicht gemerkt, bis der neue Titel dort steht (höchstens 15 s), und die „Weiter hören“-Leiste bleibt in dieser Zeit ausgeblendet.
- **Neustart bei hängendem Web-Client:** Startet ein Titel binnen 10 s nicht, stoppt das Plugin die Sitzung dieses Geräts und sendet den Startbefehl noch einmal (vorher nur ein Hinweis). Bei „Weiter hören“ gehen den Wiederholungen ein Stopp voraus.
- **Unspielbaren Titel überspringen:** Schlägt „Weiter hören“ zweimal für denselben Titel fehl (Befehl kam an, Titel läuft aber nicht), wird der Fehlerzähler am Stand gespeichert und der Stand beim zweiten Mal auf den nächsten Titel gesetzt, bei Wegfall des Titels oder der Liste entfernt. Abgelehnte Befehle und Offline zählen nicht.
- **Protokoll (Fehlersuche):** Menüeintrag mit dauerhaftem Protokoll pro Benutzer (Anzeige-Einstellungen, Eintrag `musiclooklog`, getrennt von den übrigen Einstellungen). Bereinigung vor dem Speichern (Schlüssel/Token, Server-Adressen, E-Mail, Steuerzeichen), Grenzen 400 Zeilen/14 Tage/48 KB, gebündeltes Schreiben (20 s) mit Zusammenführen mehrerer Geräte, Aufzeichnen ein/aus (gilt für alle Geräte), Kopieren, Löschen, Notausgänge „Wiedergabe zurücksetzen“ und „Weiter-hören-Stand löschen“. Neue Ereignisse: Abspielen (mit Ergebnis), Titelwechsel je Sitzung, Netz online/offline, lokale Wiedergabe, Weiter hören (Lesen, Merken, Versuche, Fehler, Überspringen) und Fehler des Audio-Elements (Code, Stream/lokal, Titel).
- Der Diagnosebericht zeigt zusätzlich Protokollstatus und Fehlerzähler des gemerkten Standes.

## 2.4.0.0
- **Diagnose:** Menü (Zahnrad am Computer, Benutzermenü am Handy) → „Diagnose“ zeigt und kopiert einen Bericht: Plugin- und App-Stand, Browser/WebView, Anzeige und Ränder, Layout (App, Navigation, Mini-Player, Jellyfin-Leiste), Ladezeiten der Plugin-Dateien, Antwortzeit des Servers, WebSocket-Zustand, alle Sitzungen des Kontos (auch Swiftfin: Gerät, Fernsteuerung, spielbare Medientypen, was gerade läuft) und ein Protokoll der letzten Ereignisse (Fehler, Adresswechsel, Hintergrund/Vordergrund, Verbindung, Geräte­wechsel). Läuft ohne geladene App: Lädt das App-Skript nicht, erscheint ein Hinweis mit Knopf „Diagnose“; zusätzlich über die Adresse `…#/music?mldiag=1`.
- **App-Skript wird nachgeladen:** Kommt `app.js` nicht an (Verbindung kurz weg, Server unter Last), bleibt nicht mehr das alte Layout oder eine halbe Ansicht stehen: nach 8 s bis zu vier Wiederholungen; doppeltes Laden ist unschädlich.
- **Abspielen:** Meldet die Sitzung dieses Geräts noch keine Fernsteuerung (z. B. direkt nach dem Öffnen), wartet der Befehl bis zu 6 s, statt ins Leere zu gehen. Startet der Titel binnen 10 s nicht, erscheint ein Hinweis (und ein Eintrag im Protokoll) statt gar keiner Reaktion.
- **Gerätewechsel:** Springt der Web-Client beim Stoppen der eigenen Wiedergabe von selbst auf eine andere Seite (z. B. in die Bibliothek), wird die Seite während des Wechsels und 4 s danach gehalten.
- **QR-Code:** Der Link steht als Text unter dem Code (so ist sichtbar, was der Code enthält); Hinweis, dass der Link die Jellyfin-Webseite im Browser öffnet.

## 2.3.0.0
- **Spulen ohne Netz:** Ist ein Titel heruntergeladen und wird noch vom Server gestreamt, springt eine Spulposition, die noch nicht geladen ist, nicht mehr auf den Server (das endete mit „Wiedergabefehler / Netzwerkproblem“). Antwortet der Server nicht (Kurzprüfung 1,5 s) oder gilt die Verbindung als weg, spielt die lokale Datei an genau dieser Stelle weiter; Pause-Zustand bleibt erhalten. In der lokalen Wiedergabe wird immer direkt im Audio-Element gespult.
- **Download bei 100 %:** Das Zusammensetzen großer Dateien (Hörbücher) hielt die ganze Datei doppelt im Skript-Speicher; die App konnte sich dabei schließen. Die Stücke werden jetzt laufend (alle 4 MB) zu Blobs gebündelt, die das Gerät außerhalb des Skript-Speichers hält.
- **Gedrückt halten spult in drei Stufen:** erste 5 Sekunden Halten je 15 Sekunden, bis zur ersten Minute je 30 Sekunden, danach je 60 Sekunden (endlos); ein Sprung alle 0,8 s. Nach dem Loslassen spielt es sofort an dieser Stelle weiter (vorher blieb es teils pausiert).
- **Teilen mit QR-Code:** Im Teilen-Dialog zeigt „QR-Code anzeigen“ den Link als QR-Code (lokal erzeugt, keine Anfrage ins Netz), damit die Person gegenüber ihn mit der Handy-Kamera öffnen kann.
- **Android-Zurück-Taste:** Die Jellyfin-App ruft `appRouter.back()` auf, das auf ein Router-Ereignis wartet und bis dahin jede weitere Zurück-Taste blockiert. Das Plugin schluckt dieses Ereignis beim Schließen einer Ebene (Warteschlange, Menü, Vollansicht); jetzt gibt es das Versprechen des Routers frei, sodass die nächste Zurück-Taste wieder funktioniert.

## 2.2.0.0
- **Weiterhören im normalen Player:** Die eigene Leiste „Weiter hören“ (inklusive Kreuz zum Ausblenden und Sonderschrift) entfällt. Läuft auf diesem Gerät nichts, zeigen die Wiedergabeleiste unten (Computer) und der Mini-Player (Handy) den zuletzt gehörten Titel; Play startet die gemerkte Warteschlange an der gemerkten Position (Ladekreis auf dem Play-Knopf, bis zu drei Versuche wie bisher). Die Herkunftsplaylist wird grün markiert (`ml-ctx-on`), danach läuft die Liste weiter. Weiter/Zurück, Zufall und Wiederholen sind in diesem Zustand abgeblendet.
- **Spulen:** Weiter/Zurück gedrückt halten (450 ms) spult, alle 0,8 s ein Sprung: in den ersten 5 Sekunden des Spulens 10 Sekunden, danach 30 Sekunden. Kurzer Tipp = Titelwechsel wie bisher. Leiste, Vollansicht und Songtext-Vollbild; Hinweis im Tooltip.
- **Netzverlust bei heruntergeladenen Titeln:** Wird die Verbindung als weg erkannt (Browser offline, Server antwortet nicht, Offline-Modus eingeschaltet) oder stockt das Audio-Element des Servers, wechselt ein heruntergeladener Titel ohne Neustart auf die lokale Datei an derselben Stelle (auch pausiert), die Warteschlange besteht aus den heruntergeladenen Titeln der Liste. Fehler behoben: Offline gestartete Listen begannen immer beim ersten Titel statt beim gewählten.
- **Download-Fortschritt:** Karte oben (am Computer rechts unter der Kopfleiste, am Handy über die Breite) mit Name, Titelzahl, Prozent, geladener und geschätzter Gesamtmenge, Tempo und Restzeit; Abbrechen mit dem Kreuz.

## 2.1.0.0
- **Weiter hören in der Wiedergabeleiste:** Am Computer steht „Weiter hören“ jetzt in der unteren Leiste (gleiche Fläche und Aufteilung wie die Wiedergabeleiste: Cover, Titel, Abspielknopf, Zeit und Fortschritt), solange nichts spielt; die Leiste oben links in der Seitenleiste entfällt. Am Handy bleibt sie über der unteren Navigation. Verhalten beim Starten unverändert (gesperrt während des Startens, bis zu drei Versuche, Nachspulen).
- **Konto oben rechts (Computer):** Benutzerbild ohne Namen (Menü: Jellyfin-Kontoeinstellungen, Jellyfin-Startseite, Dashboard für Administratoren, Abmelden falls `Dashboard.logout` vorhanden) und Zahnrad (bisheriges Menü: Playlist anlegen, Spotify-Import, Downloads, Equalizer, Einstellungen usw.). Die Fußleiste mit „Menü“ links unten entfällt.
- **Bibliothek: Sortieren und Ansicht:** Menü mit *Zuletzt*, *Kürzlich hinzugefügt*, *Alphabetisch*, *Ersteller\*in* und vier Ansichten (Liste, kompakte Liste, kleines und großes Raster) in der Seitenleiste und in der Handy-Bibliothek. „Zuletzt“ merkt sich pro Konto, was zuletzt geöffnet oder abgespielt wurde (Anzeige-Einstellungen, Schlüssel `ml_recent`); Alben und Künstler werden serverseitig sortiert (`DateCreated`, `SortName`, bei Alben `AlbumArtist,SortName`), Playlists im Browser. Vorher wechselte der Knopf nur die Beschriftung zwischen „Zuletzt“ und „A–Z“, ohne die Reihenfolge zu ändern.
- **Jellyfin Media Player / ältere Engines (Qt WebEngine):** Erkennung zur Laufzeit (`ml-nogap`, `ml-noar`) für fehlendes Flex-`gap` (Chromium < 84) und `aspect-ratio` (< 88); Abstände werden dann über Außenränder erzeugt (Block am Dateiende), Cover erhalten feste Größen, Chips schrumpfen nicht mehr.
- **GitHub:** `CODE_OF_CONDUCT.md`, Pull-Request-Vorlage, `ACCESSIBILITY.md`, Issue-Vorlagen ohne leere Tickets.

## 2.0.2.0
- **Weiter hören: neuer Platz.** Die Karte oben auf der Startseite entfällt. Die Leiste sitzt dort, wo sonst der Player ist: am Computer ganz oben in der Seitenleiste (über Start und Suche), am Handy direkt über der unteren Leiste. Sie zeigt Cover, Titel, Künstler, die gemerkte Position („Weiter hören · 12:30“), einen dünnen Fortschrittsbalken und den Play-Knopf. Bei Hörbüchern und Podcasts steht „Hörbuch fortsetzen“ bzw. „Folge fortsetzen“. Sie verschwindet, sobald etwas läuft, und erscheint wieder, wenn nichts mehr läuft; mit dem kleinen Kreuz wird der Stand gelöscht.
- **Weiter hören: zuverlässiger.** Leiste und Play-Knopf sind eine einzige Tippfläche (vorher lag ein Knopf im Knopf). Beim Starten ist die Leiste gesperrt und zeigt „wird gestartet …“, schnelles Mehrfachtippen startet nur einmal. Vor dem Befehl wartet das Plugin (bis ca. 6 s), bis die Sitzung dieses Geräts fernsteuerbar ist (direkt nach dem Öffnen der App meldet der Web-Client das erst etwas später). Danach wird geprüft, dass der Titel wirklich läuft; sonst bis zu zwei Wiederholungen. Ignoriert der Client die Startposition, wird nachgespult. Klappt es nicht, bleibt die Leiste stehen und meldet „Fortsetzen hat nicht geklappt“ (vorher verschwand die Karte trotzdem).
- **Weiter hören: aktuell bleiben.** Beim Zurückkehren in die App und bei wiederhergestellter Verbindung wird der Stand neu vom Server gelesen, ohne einen neueren lokalen Stand zu überschreiben.
- **GitHub-Seite:** README mit Bildern (Beispieldaten), Badges, „Auf einen Blick“ und Fragen und Antworten; Vorlagen für Fehler, Wünsche und Fragen; `CONTRIBUTING.md`, `SECURITY.md`; Vorschaubild unter `docs/social-preview.png`.

## 2.0.1.0
- **Alle Bibliotheken am Computer:** Die versteckte Spotify-Ansicht blieb sichtbar, weil `.ml-app.ml-wide { display: grid }` das `hidden`-Attribut überstimmte. Jetzt gilt `display: none !important` für die versteckte Ansicht; zusätzlich wird auch beendet, wenn Jellyfin die Adresse selbst ändert (z. B. mit Zusatz)
- **Bibliothek links (Alben, Künstler):** automatisches Nachladen beim Scrollen, 100 Einträge pro Seite (vorher nur 60 plus „Mehr laden"-Knopf); gilt auch für die Bibliothek in der Handy-Ansicht
- **Weiter hören:** Ein Stand mit nur einem Titel (Sitzung kennt die Warteschlange nicht) überschreibt keine gemerkte vollständige Warteschlange mehr; fehlt sie trotzdem, wird sie aus der Herkunft (Playlist, Album) neu geladen, damit nach dem Titel weitergespielt wird
- **Podcasts und Hörbücher:** Startseite mit Abschnitten statt einer langen Reihe: Zuletzt gehört (mit Fortschrittsbalken, Fortsetzen ab Kapitel und Position), Neueste Folgen bzw. Neu hinzugefügt, Autoren und Sprecher, Alle Podcasts bzw. Hörbücher als Raster

## 2.0.0.0
- **Weiter hören, serverseitig:** Der aktuelle Stand (Warteschlange, Titel, Position, Herkunft wie Playlist/Album/Mix/Hörbuch/Podcast) wird in den Anzeige-Einstellungen des Jellyfin-Kontos gespeichert (alle 20 s, bei Titel- und Pausenwechsel, beim Verlassen der Seite zusätzlich per sendBeacon). Auf der Startseite erscheint die Karte **Weiter hören** (respektiert die Chips Musik/Podcasts/Hörbücher); ein Tipp setzt genau dort fort, wo es endete
- **Computer-Ansicht näher an Spotify:** Kopfleiste mit Home-Knopf und zentriertem Suchfeld über der ganzen Breite, Bibliothek mit Knopf **Erstellen** und Sortierung **Zuletzt / A–Z** (wird gemerkt)
- **Alle Bibliotheken:** Verlassen von Music Look überarbeitet. Der Seitenwechsel wird mehrfach geprüft (Firefox verschluckt den Hash-Wechsel beim Zurücknavigieren), danach folgt ein einmaliger Neuladen-Fallback (höchstens alle 60 s) mit gesichertem Wiedergabestand
- **Jellyfin 12:** Zugriffe über Links (Cover, Downloads, sendBeacon) nutzen `ApiKey` statt der in 12 abgeschalteten Wege `api_key` und `X-Emby-Token`
- **Genres, intelligente Playlists, Statistik, ähnliche Künstler, Einschlaf-Timer:** neue Ansichten und Funktionen (siehe README), pro Konto auf dem Server gespeichert
- **M3U-Export und -Import** für Playlists
- **Spotify-Import:** besserer Abgleich, manuelle Zuordnungen gelten global, entfernte Titel und Reihenfolge werden bei Aktualisierungen übernommen
- **Auffindbarkeit:** README mit Beschreibung und Stichwörtern, ausführlichere Plugin-Beschreibung im Katalog (wird vom Workflow in `manifest.json` geschrieben)

## 1.5.0.0
- **Spotify-Import mit allen Titeln:** Der Playlist-Link liefert bei Spotify höchstens 100 Titel (Grenze der öffentlichen Seite). Die Vorschau weist jetzt darauf hin (mit der Gesamtzahl, wenn Spotify sie nennt) und bietet **Weitere Titel ergänzen** an: Titel-Links einfügen (in Spotify alle Titel markieren, Strg+A, Strg+C; der Server liest jeden Titel einzeln über den neuen Endpunkt `MusicLook/Spotify/Track`, höchstens drei gleichzeitig, mit Fortschritt, Abbrechen und frühem Abbruch, wenn Spotify nichts liefert), den **Spotify-Datenexport** (`Playlist1.json`, bei mehreren Playlists mit Auswahl; Podcast-Folgen werden übersprungen) oder eine **CSV-Datei** (jetzt auch mit Spalte „Track URI“, z. B. Exportify). Zusammengeführt wird ohne Doppelte (gleiche Titel-ID oder gleicher Titel + erster Künstler). Einzelne Titel-Links lassen sich nun ebenfalls einfügen
- **Importierte Playlists aktualisieren:** Beim Erstellen wird die Quelle (alle Spotify-Titel inklusive der fehlenden, Link, Zustand) auf dem Server gespeichert (neue Endpunkte `MusicLook/Spotify/Source/{id}` und `MusicLook/Spotify/Sources`, Datei `spotify-sources.json` im Plugin-Datenordner), damit sie von jedem Gerät aus gilt. Unter den Titeln der Playlist steht der Abschnitt **Spotify-Abgleich**: **Jetzt aktualisieren** (Bibliothek neu laden, Spotify-Link erneut lesen, fehlende Titel abgleichen, Treffer zum Auswählen anzeigen und anhängen), **Weitere Titel ergänzen** und der Schalter **Automatisch aktualisieren** (beim Öffnen von Music Look höchstens einmal täglich, nur sichere Treffer, mit Hinweis). Bewusst abgewählte oder aus der Playlist gelöschte Titel kommen nicht wieder
- **Aufräumen:** Die Quelle einer gelöschten Playlist entfernt der Server selbst; lokal gemerkte „Nicht verfügbar“-Listen älterer Versionen werden beim Öffnen der Playlist auf den Server übernommen und bei gelöschten Playlists entfernt
- **Musik, Podcasts und Hörbücher bleiben in ihrem Reiter:** Die **Suche** hat jetzt dieselben Reiter wie die Startseite (gemeinsame Auswahl) und durchsucht in „Musik“, „Podcasts“ und „Hörbücher“ nur die Bibliotheken des Reiters, in „Alle“ weiterhin alles. **Empfehlungen, Mixe, Sender und Mixtapes** nehmen ihre Lieblingstitel nur noch aus Musik-Bibliotheken; **Lieblingssongs** zeigen im Reiter „Musik“ nur Musik, in „Alle“ auch Favoriten aus Podcasts und Hörbüchern. **Autoplay** hängt nach einer Podcast-Folge oder einem Hörbuch-Kapitel keine Musik an und startet am Ende keinen Mix; **Song-Radio** gibt es nur für Musik; Jellyfins Sofortmix (Rückfall) wird auf Musik gefiltert

## 1.4.0.0
- **Spotify-Playlist importieren:** Neuer Eintrag „Von Spotify importieren“ im Profil-Menü und im Dialog „Neue Playlist“. Playlist-Link einfügen (Spotify: Teilen → Link kopieren): Der Jellyfin-Server liest die öffentliche Einbettungsseite der Playlist (zwei neue Plugin-Endpunkte `MusicLook/Spotify/Playlist` und `MusicLook/Spotify/Image`, nur für angemeldete Benutzer, nur Spotify-Adressen), der Browser liest daraus Name, Beschreibung, Cover und Titelliste. Klappt der Abruf nicht (Spotify ändert die Seite, Server ohne Internet), kann stattdessen eine Titelliste eingefügt („Titel – Künstler“ oder „Künstler – Titel“, die Richtung wird automatisch erkannt) oder eine CSV-Datei geladen werden (Spalten wie in üblichen Export-Tools: Track Name / Artist Name(s) / Album Name / Duration)
- **Abgleich mit der Bibliothek:** Jeder Titel wird mit deinen Titeln verglichen (Titel und Künstler; tolerant bei Klammern, „- Remastered 2011“, „feat. …“, Umlauten und Sonderzeichen, mehreren Künstlern, kleinen Tippfehlern; die Dauer hilft bei mehreren Fassungen). Die Vorschau zeigt je Titel „gefunden“, „ähnlich“ (mit dem gefundenen Titel, abwählbar) oder „nicht verfügbar“, doppelte Treffer werden nur einmal übernommen. Bei sehr großen Bibliotheken (über ca. 6000 Titel) werden fehlende Titel zusätzlich über die Serversuche gesucht
- **Playlist erstellen:** Name und Beschreibung sind vor dem Erstellen änderbar; das Spotify-Cover wird übernommen (abschaltbar). Titel, die du nicht hast, stehen auf der Playlist-Seite eingeklappt unter „Nicht verfügbar (n)“ (nur auf diesem Gerät gemerkt). „Tabelle (CSV)“ speichert die Ergebnisliste (Titel, Künstler, Status, gefundener Titel) für Excel (Semikolon, UTF-8)

## 1.3.1.0
- **Songtext aus .lrc-Dateien wird zeitgenau angezeigt:** Bisher galt ein Songtext nur dann als zeitgenau, wenn Jellyfin zusätzlich „IsSynced = true“ mitschickt. Dieses Feld ist laut Jellyfin-Schnittstelle optional und fehlt je nach Version – dann wurde auch eine .lrc wie reiner Text behandelt (keine Hervorhebung, kein Mitscrollen). Jetzt entscheiden die Zeitmarken der Zeilen: mit Zeitmarken wird die gesungene Zeile hervorgehoben und der Text scrollt mit (Karte, Liste und große Ansicht); ohne Zeitmarken (.txt) erscheint der Text unverändert; ein ausdrückliches „nicht synchron“ von Jellyfin bleibt reiner Text. Zeilen mit Zeitmarken in falscher Reihenfolge werden nach Zeit geordnet. Gilt auch für schon heruntergeladene Songtexte
- **Autoplay am Ende:** Ist der letzte Titel zu Ende, startet jetzt in jedem Fall ein ähnlicher Mix, auch wenn das vorherige Anhängen nicht geklappt hat (Jellyfin ignoriert den Befehl, Seite war im Hintergrund). Erkannt wird das Ende über das Audio-Element von Jellyfin (auch bei ruhender Abfrage), über „Sitzung meldet keinen Titel mehr“ und über „am Ende stehen geblieben“. Bei „Wiederholen“ und ausgeschaltetem Autoplay passiert nichts

## 1.3.0.0
- **Offline-Modus überarbeitet:** Die App erkennt jetzt auch „VPN aktiv, aber kein Internet“ (alle paar Sekunden wird der Server geprüft; zwei Fehlversuche in Folge = offline; zusätzlich der Browser-Status). Im Profil-Menü und auf der Seite „Downloads und Speicher“ gibt es außerdem einen **Offline-Modus-Schalter**, der alle Serveranfragen von Hand pausiert. Oben erscheint ein kleines Offline-Zeichen (Antippen prüft die Verbindung)
- **Offline sieht aus wie online:** Die lokale Wiedergabe nutzt jetzt den normalen Player (gleiche Leiste, Vollansicht, Knöpfe, Anordnung, Warteschlange, Weiter/Zurück, Mitwirkende, Zufall, Wiederholen). Die eigene Offline-Leiste ist entfernt. Startseite, Bibliothek, Suche, Playlists, Alben, Lieblingssongs und Mixe zeigen offline die heruntergeladenen Inhalte im gewohnten Aussehen; „Zurück“ funktioniert überall; die Titelansicht hat wie online die scrollbare Liste (Warteschlange) darunter
- **Wiedergabe aus Playlist:** In der Vollansicht steht oben „Wiedergabe aus Playlist“ und darunter der Name – auch offline, ebenso bei Album, Lieblingssongs, Mix, Sender und Mixtape
- **Songtext:** Beim Herunterladen wird der Songtext mitgespeichert und offline angezeigt (mit Zeitmarken, falls vorhanden). Neuer Knopf „Songtext vergrößern“ in der Songtext-Karte öffnet eine **große Ansicht wie bei Spotify**: Vollbild in der Cover-Farbe, große fette Zeilen, die aktuelle Zeile hell, die anderen gedämpft, Antippen einer Zeile spult dorthin, Pause/Play unten; „Zurück“ bzw. das X schließt nur diese Ansicht
- **Mixe, Sender, Mixtapes und Autoplay bleiben bei einer Stilrichtung:** Jellyfins Sofortmix nimmt zufällige Titel mit irgendeinem Genre des Ausgangstitels – ist das Genre grob (z. B. „Christlich“), landet alles im selben Mix. Jetzt bewertet das Plugin die Ähnlichkeit pro Titel: seltene Genres zählen mehr als häufige, dazu kommen gleiche Künstler/Alben, Künstler, die in deinen Playlists oder in einer Hörsitzung zusammen vorkommen, die Playlists selbst und das Erscheinungsjahr. Zu unähnliche Titel kommen nicht in den Mix; je Künstler gibt es eine Obergrenze. Unter jedem Mix steht die Stilrichtung und die Künstler. Kachel, Mix-Seite und Abspielen zeigen dieselbe Liste. Ist die Bibliothek sehr klein oder die Berechnung schlägt fehl, gilt weiter Jellyfins Sofortmix
- **Ladeanzeige wie bei Spotify:** In „Musik“ erscheint statt des mittigen Jellyfin-Kreisels ein dünner grüner Ring (eigene Ladeflächen) bzw. Jellyfins Kreisel in derselben Farbe und Stärke; auf allen anderen Seiten bleibt alles wie gewohnt

## 1.2.1.0
- **Vollansicht ausgerichtet:** Das Zufall-Symbol beginnt jetzt genau am Anfang der Fortschrittsleiste, das Wiederholen-Symbol endet genau am Ende der Leiste (das sichtbare Symbol zählt, nicht der unsichtbare Tippbereich darum). In der Fußzeile liegen Equalizer, Geschwindigkeit und Teilen jetzt exakt mittig im Bildschirm (bzw. in der Player-Spalte am Computer); Geräte-Symbol links und Warteschlange rechts schließen ebenfalls bündig mit der Leiste ab. Läuft die Musik auf einem anderen Gerät, steht „Auf <Gerät>“ in grün als eigene Zeile unter der Fußzeile, damit die Mitte frei bleibt

## 1.2.0.0
- **Downloads für Musik auf dem Gerät:** Playlists, Alben, Lieblingssongs und Mixe haben einen Download-Knopf (Kreis mit Pfeil; während des Ladens mit Zähler, grün gefüllt, wenn alles geladen ist; erneutes Tippen bricht ab bzw. entfernt nach Rückfrage). Einzelne Titel lädt man über das Titelmenü; geladene Titel zeigen ein grünes Symbol. Die Dateien werden im Browser-Speicher des Geräts abgelegt (IndexedDB, mit Titelbild), zwei Titel gleichzeitig. Wurde ein Download abgebrochen oder ist ein Titel fehlgeschlagen, bietet der Knopf „Download fortsetzen“. Ändert sich eine geladene Playlist, zieht sie nach (neue Titel dazu, entfernte weg). Ist der Speicher voll, endet der Auftrag mit einer klaren Meldung. Kann das Gerät das Original-Format nicht abspielen, wird automatisch MP3 geladen
- **Menü „Downloads und Speicher“:** Neuer Eintrag im Profil-Menü mit eigener Seite: belegter Platz der Downloads, Balken mit Downloads / Sonstigem / Frei (Schätzung des Browsers), laufende Downloads mit Abbrechen, geladene Listen und Einzeltitel (antippen öffnet die Liste, Papierkorb löscht), „Alle Downloads löschen“, Qualität (Original oder platzsparend: MP3 mit 192 kbit/s) und „Dauerhaft speichern“ (Browser soll die Downloads nicht von selbst löschen)
- **Vom Gerät abspielen, direkt in der Jellyfin-Oberfläche (keine zusätzliche App):** Auf der Downloads-Seite (Alle abspielen, Zufall, Abspielen-Knopf je Liste und Titel) und im Menü einer vollständig geladenen Liste. Eigene Leiste (Handy: über der Navigation, Computer: unten statt der Player-Leiste) mit Zurück, Pause, Weiter, Spulen und Vollansicht mit Zufall und Wiederholen (aus / alle / ein Titel). Titel und Cover erscheinen auch auf dem Sperrbildschirm, dessen Tasten Pause, Weiter und Zurück steuern. Startet eine Serverwiedergabe (hier oder von einem anderen Gerät), endet die lokale; startet die lokale, wird die Serverwiedergabe dieses Geräts pausiert. Ist das Gerät offline, spielt der normale Abspielknopf bzw. das Antippen eines Titels die geladenen Titel vom Gerät (fehlt alles, kommt ein Hinweis)
- Die lokale Wiedergabe wird vom Selbstheilungs-Neuladen der Seite nie unterbrochen
- Grenze: Die Jellyfin-Seite selbst startet ohne Verbindung zum Server nicht (Jellyfins Web-Oberfläche hat keinen Offline-Cache); das zu ändern wäre ein zu tiefer Eingriff in Jellyfin. Vom Gerät abgespielt wird, solange die Seite geladen ist

## 1.1.2.0
- **Keine Bildlaufleiste mehr:** In der Spotify-Ansicht (Seiten, Listen, Menüs, Vollansicht, Seitenleiste) und auf der Seite dahinter ist die Leiste am rechten Rand ausgeblendet; gescrollt wird weiter mit Mausrad, Touchpad, Finger und Tastatur. Der Platz, den sie belegte, gehört jetzt dem Inhalt
- **Steuerreihe sauber zentriert:** Auf dem Computer haben Cover, Titel, Fortschrittsleiste, die Reihe Zufall / Zurück / Wiedergabe / Weiter / Wiederholen und die Knöpfe darunter dieselbe Breite und Mitte; der große Wiedergabeknopf sitzt genau unter der Mitte des Covers. Auf Handy und Tablet war er schon mittig und bleibt es
- **Hover-Effekt bleibt nicht mehr hängen:** Der Hintergrund beim Darüberfahren gilt nur noch für Geräte mit Maus. Auf dem Handy erscheint er nur kurz, solange man den Knopf drückt, und ist nach dem Antippen (z. B. Zufallswiedergabe) sofort wieder weg
- **Mixe, Sender und Mixtapes öffnen zuerst die Titelliste:** Antippen von „Mix 1“ (ebenso Sender und Mixtapes) zeigt eine eigene Seite mit Cover, Kennzeichnung, Dauer, Zahl der Titel und allen Liedern; erst „Wiedergabe“ oder ein Titel startet die Musik. Der grüne Knopf auf der Kachel spielt weiterhin direkt. Die Seite lässt sich auch über die Adresse öffnen (Neuladen, Lesezeichen)
- **Wiedergabeknopf zeigt Pause:** Läuft die Playlist, das Album, der Mix, der Sender oder das Mixtape, zeigt der große grüne Knopf (und der Kachelknopf) das Pause-Symbol und pausiert bzw. setzt fort. Das Symbol wechselt sofort beim Druck, ohne auf die Antwort des Servers zu warten; schlägt der Start fehl, springt es zurück. Alben, Mixe, Sender und Mixtapes werden jetzt ebenfalls als laufende Liste erkannt (grüner Titel auf der Kachel)

## 1.1.1.0
- **Equalizer:** Neuer Knopf in der Titelseite (Balken-Symbol, grün, wenn aktiv) und Eintrag im Menü. 10 Bänder von 31 Hz bis 16 kHz (±12 dB) und Voreinstellungen **Flach, Musik, Predigt, Hörbuch, Bass, Höhen**; „Predigt“ und „Hörbuch“ schalten den De-Esser ein, „Predigt“ zusätzlich die Rauschunterdrückung. Beides lässt sich auch einzeln ein- und ausschalten. Die Berechnung läuft im Browser (Web Audio, bei Rauschunterdrückung und De-Esser ein AudioWorklet, ersatzweise ein ScriptProcessor), nicht auf dem Server. Änderungen sind direkt nach dem Loslassen eines Reglers (bzw. nach dem Antippen eines Schalters oder einer Voreinstellung) hörbar; **Übernehmen** speichert sie, **Abbrechen** oder Esc stellt den gespeicherten Zustand wieder her, **Zurücksetzen** stellt Flach und alles aus ein (bis zum Übernehmen noch abbrechbar). Eine automatische Vorverstärkung gleicht Anhebungen aus, damit nichts übersteuert. Bei „Flach“ ohne Schalter ist die Kette komplett umgangen, und ohne gespeicherte Einstellung wird das Audio-Element gar nicht angefasst. Hat Jellyfin die Audio-Verbindung (Lautheitsangleichung) schon angelegt, wird sie weiterverwendet. Auf iPhone und iPad ist der Equalizer im Browser abgeschaltet: Jellyfin meidet dort Web Audio selbst, weil es Wiedergabetempo und Tonhöhe stört
- **Wiederholen-Symbol (ein Titel):** Die Schleife war nur 10 Einheiten hoch, die „1“ stieß an die Linie und wirkte im Hochformat gequetscht. Neue, höhere Schleife mit gut lesbarer „1“ in der Mitte
- **Swiftfin und andere Videoclients:** Swiftfin kann die Oberfläche nicht anzeigen (native App) und unterstützt laut eigener Dokumentation weder Musik noch Playlists. Neu: Geräte, die dem Server melden, keine Musik abspielen zu können (PlayableMediaTypes ohne „Audio“), erscheinen nicht mehr in der Geräteauswahl und werden nicht automatisch übernommen; ein dort laufender Film erscheint nicht im Musik-Player. Apple-TV-Geräte (tvOS) bekommen das Fernseher-Symbol

## 1.0.10.0
- **Autoplay wie in Jellyfin/Spotify:** Sobald der letzte Titel der Warteschlange läuft und nichts mehr folgt, hängt das Plugin passende Titel an (Jellyfin-Sofortmix zum laufenden Titel), sodass die Musik weiterläuft. Die Warteschlange zeigt sie unter dem Trenner „Empfohlen – Autoplay“. Es wird nichts angehängt bei „Wiederholen“, mitten in der Warteschlange oder wenn Autoplay aus ist; nichts wird doppelt angehängt. Ein-/ausschalten im Menü (Autoplay). Voraussetzung: Das Plugin läuft in einem geöffneten Browser, der die Wiedergabe beobachtet
- **Neue Startseite wie bei Spotify:** „Zuletzt gespielt“ (Wieder reinhören) steht jetzt oben, darunter **Für heute empfohlen**, **Für <Benutzername>** (persönliche Mixe), **Empfohlene Sender** (Radio zu Künstlern, die du magst), **Deine Top-Mixtapes** (zu deinen meistgehörten Künstlern), **Alben mit Songs, die dir gefallen**, danach deine Playlists und geteilte Playlists. Die Empfehlungen entstehen aus deinen zuletzt gehörten Titeln und Lieblingssongs über Jellyfins Sofortmix und bleiben 20 Minuten gleich, damit die Reihen nicht ständig wechseln; fehlen Daten, entfällt die jeweilige Reihe
- **Grüner Fortschrittsbalken wie bei Spotify:** Fortschritt, Lautstärke und Mini-Leiste sind grün gefüllt (Chrome/Safari und Firefox); Jellyfins eigene Leiste wird, soweit möglich, ebenfalls grün eingefärbt

## 1.0.9.0
- **Weiter/Zurück schließt die Liedansicht nicht mehr:** Beim Titelwechsel meldet der Server kurz „es läuft nichts“. Die Vollansicht deutete das als Ende der Wiedergabe, schloss sich und zeigte darunter wieder das Album. Jetzt bleibt die Ansicht stehen; ein echtes Ende wird erst nach einigen Sekunden erkannt
- **Titelwechsel mit Gleiten:** Beim Weiter gleitet der neue Titel (Cover und Text) von rechts herein, der alte nach links hinaus; bei Zurück umgekehrt. Gilt für die Vollansicht und die Mini-Leiste, auch wenn der Wechsel von außen kommt (Medientasten, anderes Gerät, Liedende). Bei eingestellter „Bewegung reduzieren“ entfällt die Animation
- **Wischen:** In der Vollansicht über das Cover und unten über die Mini-Leiste lässt sich nach links wischen (nächster Titel) und nach rechts (vorheriger Titel; nach mehr als 3 Sekunden springt es wie bei Spotify zuerst an den Anfang des Titels). Cover und Text folgen dem Finger; ein zu kurzer Wisch springt zurück, senkrechtes Scrollen bleibt unverändert, Tippen öffnet weiterhin die Vollansicht

## 1.0.8.0
- **Kein blaues Viereck mehr um Knöpfe:** Die Tipp-Markierung des Handy-Browsers und der Fokusrahmen nach einem Klick sind in der Spotify-Ansicht (Player, Menüs, Vollansicht, Meldungen) abgeschaltet. Nur wer die Tab-Taste benutzt, sieht weiterhin einen dezenten weißen Rahmen
- **Lieblingssongs behalten ihre Reihenfolge:** Die Liste war nach „zuletzt gespielt“ sortiert und änderte sich dadurch mit jedem gespielten Titel – auf Handy und Computer sah sie darum verschieden aus. Jetzt gilt eine feste Reihenfolge (zuletzt zur Bibliothek hinzugefügte Titel zuerst, dann nach Namen); dieselbe Reihenfolge nutzt die Erkennung der laufenden Playlist

## 1.0.7.0
- **Grün markiert jetzt die richtige Playlist:** Die Erkennung der laufenden Playlist ist deutlich strenger. Vorher konnte bei Lieblingssongs eine andere Playlist grün werden, wenn sie dieselben Titel enthielt (die erste passende gewann). Jetzt gilt: Auf dem eigenen Gerät steht fest, was gestartet wurde. Auf anderen Geräten zählt nur eine eindeutige Übereinstimmung (gleiche Reihenfolge schlägt gleiche Titel); ist es nicht eindeutig, wird lieber nichts markiert als das Falsche. Ein einzelner Titel in der Warteschlange markiert keine Playlist mehr, und eine geänderte Mitte der Warteschlange wird erkannt (vorher blieb die alte Markierung stehen)
- **„Alle Bibliotheken“ zuverlässiger (Firefox):** Der Seitenwechsel zur Jellyfin-Startseite wird nicht mehr mitten im Verlaufs-Ereignis des Browsers ausgelöst (dort konnte ihn Firefox verschlucken) und danach geprüft: Kam er nicht an, wird er wiederholt; blieb die Spotify-Ansicht stehen, wird sie zwangsweise ausgeblendet; blieb die Seite leer, wird einmal neu geladen (nie, solange hier Musik läuft). Gilt auch für „Jellyfin-Startseite“ im Menü

## 1.0.6.0
- **Geräteübergreifend wie Spotify:** Spielt dein Handy (oder ein anderes Gerät mit demselben Benutzer) Musik und hier läuft nichts, zeigt der Browser automatisch den laufenden Titel mit „Auf <Gerät>“ und steuert ihn (Pause, Weiter, Spulen, Lautstärke). Umgekehrt sieht das Handy, was im Browser läuft. Startest du hier etwas Neues, läuft es auf diesem Gerät und das beobachtete Gerät wird gestoppt; „Dieses Gerät“ in der Geräteauswahl schaltet das automatische Mitverfolgen bis zum Neuladen ab
- **Laufende Playlist ist grün:** Lieblingssongs und selbst erstellte Playlists werden in der Bibliothek/Seitenleiste, auf der Startseite (Schnellzugriff und Kacheln) grün markiert, mit Lautsprecher-Symbol, solange sie laufen oder pausiert sind – auch wenn sie auf einem anderen Gerät laufen (erkannt über die Warteschlange). Der große Abspielknopf der Playlist zeigt dann „Pause“
- **Zurück zu Jellyfin:** Neuer Knopf „Alle Bibliotheken“ links über der Bibliothek (Computer) führt zur normalen Jellyfin-Startseite mit Filmen, Serien und allen anderen Bibliotheken (am Handy weiterhin im Profilmenü: „Jellyfin-Startseite“)

## 1.0.5.0
- **Gerätewechsel zuverlässig:** Wählst du ein anderes Gerät (z. B. „Firefox“ oder „Mein Gerät“), wird die Wiedergabe dort gestartet und erst danach auf dem bisherigen Gerät gestoppt. Startet das Zielgerät nicht, wird der Befehl einmal wiederholt; reagiert es weiterhin nicht, läuft die Musik einfach auf dem bisherigen Gerät weiter und es gibt eine Meldung.
- **Der Player verschwindet nie mehr:** Ist ein anderes Gerät gewählt, das gerade nichts spielt, bleibt die Player-Leiste mit „Nichts wird abgespielt – verbunden mit …“ sichtbar, die Geräte-Auswahl ist immer erreichbar (vorher verschwand die gesamte Leiste und kam nicht wieder)
- **Selbstheilung der Ansicht:** Ein Wächter prüft alle 2 Sekunden und nach jeder Rückkehr in den Tab, ob die Spotify-Ansicht zur Seite passt (sichtbar, mit Inhalt, Player läuft) und baut sie sonst neu auf. Scheitert das Erkennen der Seite durch einen kurzen Server-/Netzwerkfehler, wird mehrfach neu versucht, statt die Ansicht dauerhaft zu verlieren
- Hängende Abfragen des Players werden nach 15 Sekunden überholt und können die Anzeige nicht mehr einfrieren
- Geräteliste: Zeile zeigt „Wird übertragen …“, Mehrfachklicks werden abgefangen

## 1.0.4.0
- Vollansicht am Computer nimmt jetzt die Farbe des Covers an (vorher blieb sie grau, weil die Farbe nur aus der am Computer ausgeblendeten Mini-Leiste berechnet wurde); gilt auch für die rechte Spalte
- Vollansicht am Handy: Der Farbverlauf liegt oben und scrollt mit; beim Herunterscrollen wird alles dunkel statt überall gleich gefärbt zu bleiben. Dabei behoben: Der Verlauf hatte dort eine harte Kante am unteren Ende

## 1.0.3.0
- **Schnell und stabil:** Läuft die Musik in diesem Browser, wirken Pause/Play, Spulen, Lautstärke und „Zurück zum Anfang“ sofort direkt auf das Audio, ohne Umweg über den Server. Pause oder Play von außen (Medientasten, Bluetooth, Jellyfin selbst) erscheint in der Anzeige ohne Verzögerung.
- Läuft die Musik auf einem anderen Gerät, zeigt die Anzeige die Änderung sofort, der Befehl wird bei ausbleibender Reaktion einmal wiederholt, danach gibt es einen Hinweis statt stillem Hängenbleiben.
- **Browser-/Computer-Ansicht deutlich überarbeitet (nach Spotify-Vorbild):** Farbverlauf überall weich nach Schwarz ohne Kante (Seiten, rechte Spalte, Vollansicht), Farbe reicht über die ganze Breite
- Vollansicht am Computer mit zwei Spalten: Cover und Steuerung links, Songtext, Warteschlange und Künstler rechts
- Warteschlange und Songtext öffnen sich am Computer in der rechten Spalte; in schmaleren Fenstern (unter 1180 px) als Vollbild-Ebene
- Grüner Abspielknopf beim Darüberfahren über Kacheln, Typ-Zeile („Playlist“, „Album“ …) über dem Titel, Spotify-Reihenfolge der Knöpfe
- Das Einschleusen der Seite schreibt Fehler jetzt ins Jellyfin-Protokoll
- Im Update-Manifest steht der Änderungstext der jeweiligen Version (aus dieser Datei)

## 1.0.2.0
- Jellyfin-Suche (Lupe neben dem Profilbild) bleibt die normale Jellyfin-Seite: Das Plugin hat dort vorher fälschlich den schwarzen Musik-Look samt Schrift angewendet, weil der Suchlink die ID der Musikbibliothek enthält. Musik-Look gilt jetzt nur auf der Musik-Startseite und auf Playlist-, Album- und Künstlerseiten.
- Wird in der Suche ein Titel gewählt, öffnet sich dessen Album in der Spotify-Ansicht, der Titel ist markiert

## 1.0.1.0
Ab jetzt zählt die Version ab 1.0.1 weiter (der Workflow verlangt vier Zahlen, daher 1.0.1.0).
- **Computer-Ansicht:** Bibliothek links, Inhalt mit Titeltabelle in der Mitte, laufender Titel rechts, Player-Leiste unten (wie Spotify Desktop)
- Wiederholen- und Zufall-Symbole wie bei Spotify (mit Punkt bei aktiv, Wiederholen-Eins)
- Seiten haben immer einen Farbverlauf aus der Cover-Farbe nach Schwarz statt einer einfarbigen Fläche
- Herz speichert zuverlässig in „Lieblingssongs“ (neue und alte Jellyfin-Route, Fehlermeldung statt stillem Fehlschlag)
- Lieblingssongs wie bei Spotify: Herz pro Zeile, Titel hinzufügen, Leer-Zustand, Eintrag in „Zu Playlist hinzufügen“
- Hörbücher: Ordnerstruktur der Bibliothek wird durchsucht (Autor → Buch → Kapitel), Genre „Hörbuch“ als Ausweichlösung, Diagnose-Hinweis bei leerer Liste
- Zurück-Taste schließt Titelansicht, Warteschlange und Dialoge und bleibt in der App
- „Link kopieren“ erzeugt eine Web-Adresse; Hinweis, wenn WhatsApp sie nicht anklickbar machen kann; neue Einstellung „Link-Adresse für Teilen“
- Neue Playlist mit Titel zeigt sofort ein Cover aus den enthaltenen Titeln
- Eingabedialoge (z. B. „Neue Playlist“) liegen oben und bleiben über der Tastatur sichtbar
- Schneller: Playlists/Bibliotheken werden im Browser gemerkt und sofort gezeigt; Abdeckung gegen das Aufblitzen des alten Layouts
- Profilmenü: Dashboard und Einstellungen

## 0.1.0.7
- Knopf „Spotify-Ansicht“ liegt jetzt über Jellyfins Wiedergabeleiste und war dort vorher verdeckt
- „Klassische Ansicht“ gilt nur noch bis zum Neustart der App bzw. des Tabs; ein früher gespeicherter Wert wird beim Start entfernt

## 0.1.0.6
- „Hörbücher“ korrekt benannt (Standard-Stichwörter angepasst, alter Wert wird migriert)
- Suche: ohne Begriff alle Titel in einer alphabetischen Liste
- Jellyfins Standard-Leiste (Alben/Play/Filter/Zähler) und A–Z-Leiste in Musikbibliotheken ausgeblendet, kein Überlappen mehr mit dem Mini-Player
- „Neue Playlist“ und andere Dialoge bleiben über der Handytastatur sichtbar
- Titelseite wie bei Spotify: Cover-Farben, „+“ zu Playlist, Songtext (.lrc/.txt, gleicher Name), Warteschlange, Künstler, Credits, kompakte Leiste beim Scrollen
- Playlists und Alben: Cover statt Nummern
- Künstlerseite mit schwarzem Hintergrund
- Gerätewechsel zwischen eigenen Jellyfin-Sitzungen
- Sammelordner (z. B. „Cinderella“): Gruppierung nach Album-Tag mit Hinweis
- Eingangsordner-Sortierer verschiebt Songtext-Dateien mit

## 0.1.0.4
- Spotify-Ansicht nur für Musikbibliotheken (Start, Playlist, Album)
- Chips Alle / Musik / Podcasts / Hörbücher
- Playlist-Seite mit 2x2-Cover oder eigenem Bild, Beschreibung, Besitzer, Laufzeit
- Drei-Punkte-Menüs für Playlist und Titel, Playlist bearbeiten, löschen (ohne Titel)
- ZIP-Download, Teilen, Jam, Mini- und Vollbild-Player
- Hintergrund-Fix (kein Theme-Bild mehr sichtbar)

## 0.1.0.3
- Erste lauffähige Version (Plugin-Repository, Build per Tag)
