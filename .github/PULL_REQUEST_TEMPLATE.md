## Worum geht es?
<!-- Kurz beschreiben: Was ändert sich und warum? Verweis auf ein Issue, falls vorhanden (z. B. "Fixes #12"). -->

## Was wurde geprüft?
<!-- Browser/App, Jellyfin-Version. Bei Oberflächenänderungen gern ein Bild (ohne persönliche Daten). -->

- [ ] Läuft mit Jellyfin 10.11.x und 12.x (nichts Älteres)
- [ ] Keine Passwörter, Tokens oder privaten Adressen im Code oder in Bildern
- [ ] Keine Spotify-Inhalte (Cover, Logos, Texte) übernommen
- [ ] Bei Änderungen am Sortierer: `cd tools && python3 -m unittest test_sort_inbox` läuft durch
- [ ] `CHANGELOG.md` ergänzt, falls für Nutzer sichtbar
