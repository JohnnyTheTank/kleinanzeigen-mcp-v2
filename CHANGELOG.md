# Changelog

Alle wichtigen Änderungen an diesem Projekt stehen hier. Das Format folgt
[Keep a Changelog](https://keepachangelog.com/de/1.1.0/), die Versionsnummern folgen
[Semantic Versioning](https://semver.org/lang/de/).

## [1.0.2] - 2026-11-29

### Geändert

- Die Dokumentation ist jetzt primär auf Deutsch: README, CHANGELOG, `.env.example`, die Beschreibungen in
  `package.json`, `manifest.json` und `server.json`, der Hilfetext von `--help`, die Meldungen von `init` und
  `login` sowie die Kommentare der erzeugten `config.yaml`.
- Neu ist `README.en.md`, eine kurze englische Fassung.
- Texte, die das Modell liest (Tool-Beschreibungen, Hinweise, Fehlermeldungen), bleiben englisch.

## [1.0.1] - 2026-11-29

### Behoben

- `kleinanzeigen_search` mischt die Vorschläge, die Kleinanzeigen unter den Treffern anhängt (größerer Umkreis oder
  ungenauere Übereinstimmung), nicht mehr unter die Treffer. `items` und `total` passen jetzt zusammen; die
  Vorschläge kommen getrennt als `nearby_items`.
- Kennzeichnungen auf den Ergebniskarten wie „Gesuch“ werden nicht mehr als Versandart gemeldet. Gesuche tragen
  `wanted: true`, andere Kennzeichnungen stehen in `tags`.

## [1.0.0] - 2026-11-29

Erste Version.

### Hinzugefügt

- `kleinanzeigen_search` und `kleinanzeigen_get_listing`: kleinanzeigen.de nach Stichwort, Ort und Umkreis, Preis,
  Kategorie, Angebot/Gesuch und Anbieterart durchsuchen und vollständige Anzeigen lesen. Gedrosselt, mit klaren
  Fehlermeldungen, wenn der Bot-Schutz von Kleinanzeigen eine Anfrage sperrt.
- Eigene Anzeigen über [kleinanzeigen-bot](https://github.com/Second-Hand-Friends/kleinanzeigen-bot):
  Anzeigendateien lokal anlegen, ändern und prüfen; Online-Anzeigen veröffentlichen, neu einstellen, als Entwurf
  speichern, aktualisieren, reservieren, verlängern, löschen und importieren; die Anzeigen im Konto auflisten; die
  Formularfelder einer Kategorie auslesen.
- Bestätigung (Elicitation oder `confirm: true`) vor öffentlichen und zerstörenden Aktionen.
- Die Befehle `kleinanzeigen-mcp-v2 login` und `init` sowie `kleinanzeigen_check_setup`.
- Ressourcen (Leitfaden für Anzeigenfelder, lokale Anzeigen) und Prompts (`find_deal`, `create_ad`).
- MCP 2026-07-28 mit Rückfall für Clients nach 2025er-Spezifikation.
- Erkennung der Befehle, die der installierte kleinanzeigen-bot kennt: Tools, deren Befehl fehlt (`draft` und
  `fields` sind nicht im Release `latest` vom 15.11.2026), scheitern mit einem klaren Hinweis auf eine neuere
  Bot-Version, und `kleinanzeigen_check_setup` listet sie auf.
- `KLEINANZEIGEN_CONFIRMATION=tool` für Clients, die den Bestätigungsdialog automatisch ablehnen: kein Dialog,
  stattdessen `confirm: true` plus die Tool-Freigabe des Clients. Ein abgelehnter Dialog weist jetzt auf diese
  Einstellung hin.
- Ein klarer Hinweis, wenn eine Kategorie noch eine Auswahl braucht (z. B. `210/217` → `210/217/herren`), mit den
  erlaubten Unterpfaden.

Getestet mit einem echten Konto gegen kleinanzeigen-bot `2026+2687db6` (`latest`, 15.11.2026: Anmeldung, `list`,
`verify`, `status`) und `2026+4669aa2` (`preview`, 29.11.2026: zusätzlich `fields`, `draft` und `publish` einer
echten Anzeige mit Foto, Kategoriemerkmalen und Abholort).
