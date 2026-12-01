# Changelog

Alle wichtigen Änderungen an diesem Projekt stehen hier. Das Format folgt
[Keep a Changelog](https://keepachangelog.com/de/1.1.0/), die Versionsnummern folgen
[Semantic Versioning](https://semver.org/lang/de/).

## [1.3.0] - 2026-12-01

Claude-Desktop-Erweiterung zum Herunterladen und Anmeldung aus dem Chat (#9, #10).

### Hinzugefügt

- Jedes Release hängt die Claude-Desktop-Erweiterung `kleinanzeigen-mcp-v2-<version>.mcpb` an, mit
  Build-Provenienz (`gh attestation verify`). Installation per Doppelklick, ohne eigenes Node.js.
- `kleinanzeigen_login`: Anmeldung aus dem Chat, ohne Terminal und ohne Node.js. Das Tool startet
  `kleinanzeigen-bot login` mit sichtbarem Browser und den Zugangsdaten aus der Konfiguration. Fragt Kleinanzeigen nach
  einem Code oder CAPTCHA, wartet es auf die Nutzer:in: mit Dialog direkt, sonst über einen zweiten Aufruf mit
  `done: true`. Hebt die Pause nach einem CAPTCHA auf. Andere Bot-Läufe werden währenddessen abgelehnt, nach
  15 Minuten schließt der Server den Browser. Nicht im Nur-Lesen-Modus.
- `login` und `init` nehmen `--bot-path` und `--workspace` an, weil das Terminal die Umgebungsvariablen des
  MCP-Clients nicht sieht.

### Geändert

- `npm run pack:mcpb` packt nur noch die Laufzeit-Abhängigkeiten: 2,9 MB statt 66 MB. Das Paket startet vor dem
  Packen einmal zur Probe. CI baut es bei jedem Push mit.
- Die Anmelde-Hinweise der Tools nennen zuerst `kleinanzeigen_login` und als Alternative den vollständigen
  `login`-Befehl, mit Bot-Pfad und Arbeitsordner, wenn sie vom Standard abweichen. In der Claude-Desktop-Erweiterung
  sagen sie dazu, dass der Terminal-Weg Node.js braucht.

## [1.2.2] - 2026-12-01

### Behoben

- `kleinanzeigen-mcp-v2 login` brach ohne Meldung ab und öffnete kein Browserfenster, wenn im Terminal
  `KLEINANZEIGEN_BOT_USERNAME` oder `KLEINANZEIGEN_BOT_PASSWORD` fehlten (die Variablen des MCP-Servers gelten dort
  nicht). `login` fragt jetzt nach den fehlenden Zugangsdaten, das Passwort verdeckt, und gibt sie nur an diesen
  Lauf weiter (#7).
- Bricht kleinanzeigen-bot bei `login` ab, nennt der Befehl jetzt den Exit-Code und den Pfad zur Logdatei.

## [1.2.1] - 2026-12-01

Gefunden vom ersten Lauf des neuen Live-Checks (#5).

### Behoben

- `kleinanzeigen_get_seller_ads` liefert jetzt auch den Titel und die URL von Anzeigen, deren Titel auf der
  Verkäuferseite nicht verlinkt ist. Bisher kamen sie mit leerem Titel.
- `kleinanzeigen_get_seller_ads` liest weitere Seiten: Verkäuferseiten zeigen 25 Anzeigen pro Seite. Das Ergebnis
  trägt jetzt `page` und `next_page`, und das Tool nimmt `page` an.

## [1.2.0] - 2026-12-01

Suchen, bepreisen und beobachten.

### Neu

- `kleinanzeigen_price_check`: Marktpreis in einem Aufruf. Liest bis zu drei Ergebnisseiten, lässt Gesuche, Anzeigen
  ohne Preis, „Zu verschenken“ und Ausreißer weg und liefert Median, Quartile, VB-Anteil und Beispielanzeigen.
  Standardmäßig zählen nur private Angebote.
- Gespeicherte Suchen: `kleinanzeigen_save_search`, `kleinanzeigen_check_saved_searches` (meldet nur Anzeigen, die
  seit dem letzten Abruf neu sind) und `kleinanzeigen_delete_saved_search`. Gespeichert in `searches.yaml` im
  Arbeitsordner, auch im Read-only-Modus verfügbar. Dazu die Ressource `kleinanzeigen://saved-searches`.
- `kleinanzeigen_find_category`: Kategorie-ID für die Suche und Kategoriepfad für eigene Anzeigen nach Namen, offline
  und mit Alltagswörtern („Sofa“ → Wohnzimmer). Dazu die Ressource `kleinanzeigen://categories` und
  `npm run update:categories`.
- `kleinanzeigen_get_seller_ads`: alle Anzeigen eines Verkäufers mit öffentlichem Profil.
- `kleinanzeigen_search` filtert nach Versand oder Abholung (`shipping`).
- Suchtreffer und Anzeigen tragen `posted_date` (JJJJ-MM-TT, deutsche Zeit) und Suchtreffer `distance_km` als Zahl.
- Live-Check: `npm run test:live` prüft die Parser mit drei Anfragen gegen das echte kleinanzeigen.de. Der Workflow
  `live-check.yml` macht das jeden Montag und eröffnet bei einem Fehler ein Issue (`parser-broken`).

### Geändert

- Der JSON-Text in Tool-Ergebnissen ist kompakt statt eingerückt. Das spart etwa ein Drittel der Tokens;
  `structuredContent` ist unverändert.
- Die Prompts `find_deal` und `create_ad` und die Server-Hinweise nutzen den Preis-Check und die Kategoriesuche.

## [1.1.2] - 2026-11-30

### Geändert

- Der Release-Workflow trägt jede Version nach npm auch in die offizielle MCP-Registry ein. Die Anmeldung läuft über
  GitHub OIDC, `mcp-publisher` ist auf eine feste Version gepinnt und wird vor dem Start per Sigstore geprüft.
- Der Workflow bricht ab, wenn die Versionen in `package.json`, `server.json` und `manifest.json` nicht zum Tag passen.
- `server.json` nennt jetzt auch `KLEINANZEIGEN_BOT_MIN_INTERVAL_MS`.

## [1.1.1] - 2026-11-30

### Geändert

- Releases entstehen jetzt in GitHub Actions über npm Trusted Publishing (OIDC): kein npm-Token mehr, und jede
  Version trägt einen Provenance-Nachweis, dass sie aus diesem Repository gebaut wurde. Veröffentlichen darf nur
  `release.yml` in der GitHub-Umgebung `npm`, und die nimmt nur Versions-Tags (`v*.*.*`) an.
- `actions/checkout` 7.0.1 und `actions/setup-node` 7.1.0, beide per Commit-SHA gepinnt. Der Publish-Job nutzt keinen
  Abhängigkeits-Cache.
- Am Server selbst hat sich nichts geändert.

## [1.1.0] - 2026-11-30

Sicherheits-Release nach einem Audit aus Sicht der Nutzer:innen.

### Geändert

- Die Bestätigungen zeigen jetzt, was öffentlich wird oder verloren geht: Preis, Versand, Ort, eine öffentlich
  sichtbare Straße oder Telefonnummer (mit Rückgriff auf `ad_defaults.contact`), die Namen der Fotodateien und den
  Anfang der Beschreibung. Beim Neu-Einstellen steht dabei, dass die alte Anzeige mit Aufrufen und Beobachtern
  gelöscht wird. `kleinanzeigen_update_online_ads` vergleicht mit der öffentlichen Anzeigenseite und nennt die
  Änderungen. Beim Löschen stehen die Titel da, auch für Anzeigen, die nicht im Arbeitsordner liegen.
- `kleinanzeigen_set_ads_reserved` fragt jetzt vorher nach.
- `kleinanzeigen_publish_ads` und `kleinanzeigen_update_online_ads` tragen `destructiveHint: true`, damit Clients
  vor jedem Aufruf fragen.
- Such- und Anzeigenergebnisse sind als fremde Daten gekennzeichnet, und die Server-Hinweise verbieten dem Modell,
  Anweisungen aus Anzeigentexten zu folgen (Schutz vor Prompt-Injection).
- Die Doku pinnt die Hauptversion (`kleinanzeigen-mcp-v2@1`) und liest das Passwort für `login` verdeckt ein, statt
  es in die Shell-History zu schreiben.

### Neu

- Schutz vor Kontosperren: Nach einer Sperre des IP-Bereichs pausiert der Server zwei Stunden lang alle Anfragen an
  das Konto, nach einem CAPTCHA oder einer Code-Abfrage bis zum nächsten erfolgreichen `login` (höchstens
  30 Minuten). Zwischen zwei Bot-Läufen, die sich anmelden, liegen mindestens 5 Sekunden
  (`KLEINANZEIGEN_BOT_MIN_INTERVAL_MS`).
- Benutzername und Passwort werden aus jeder Bot-Ausgabe entfernt (`[redacted]`), bevor Modell oder Client sie sehen.
- `kleinanzeigen_check_setup` meldet `warnings`: Arbeitsordner in einem Cloud-Sync-Ordner oder für andere Benutzer
  lesbar, zu weit gefasste Upload-Ordner (wie `~/Pictures`) und den Modus `KLEINANZEIGEN_CONFIRMATION=tool`.
- Release-Workflow mit npm-Provenance, GitHub Actions per Commit-SHA gepinnt, Dependabot.

### Behoben

- Ein vorhandener Arbeitsordner bekommt jetzt auch die Rechte `0700`, nicht nur ein neu angelegter.
- Die Programmdatei des Bots wird einmal über `PATH` aufgelöst. Unter Windows hätte `spawn` sonst zuerst im
  Arbeitsordner gesucht.
- Die Fehlermeldung bei fehlenden Upload-Ordnern nannte die falsche Variable (`THINGIVERSE_UPLOAD_DIRS`).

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
