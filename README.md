# Kleinanzeigen MCP Server – Suchen und Verkaufen auf Kleinanzeigen.de mit KI-Assistenten

[![npm version](https://img.shields.io/npm/v/kleinanzeigen-mcp-v2?color=CB3837&logo=npm)](https://www.npmjs.com/package/kleinanzeigen-mcp-v2)
[![MCP 2026-07-28](https://img.shields.io/badge/MCP-2026--07--28-1C1917)](https://modelcontextprotocol.io/specification/2026-07-28)
[![Node.js >= 22](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![CI](https://github.com/JohnnyTheTank/kleinanzeigen-mcp-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/JohnnyTheTank/kleinanzeigen-mcp-v2/actions/workflows/ci.yml)
[![MIT licensed](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)
[![Kleinanzeigen MCP on mcprush](https://mcprush.com/badge/johnnythetank-kleinanzeigen-mcp/score.svg)](https://mcprush.com/to/johnnythetank-kleinanzeigen-mcp?ref=badge)

🇬🇧 English version: [README.en.md](./README.en.md)

## ❌ Ohne Kleinanzeigen MCP

- ❌ Der Assistent sieht nicht, was gerade in deiner Nähe angeboten wird oder was Vergleichbares wirklich kostet
- ❌ Du öffnest Anzeige um Anzeige, um Zustand, Versand und Verkäufer zu vergleichen
- ❌ Du tippst jede Anzeige von Hand ins Kleinanzeigen-Formular und wiederholst das zum Neueinstellen oder Verlängern

## ✅ Mit Kleinanzeigen MCP

Der Assistent durchsucht Kleinanzeigen live und verwaltet die Anzeigen in deinem eigenen Konto.

```txt
Finde ein Gazelle-Damenrad 28 Zoll im Umkreis von 20 km um 10115 für höchstens 300 € und vergleiche die 5 besten Angebote.
```

```txt
Ich möchte meinen Bosch PSR 18 verkaufen (2 Akkus, Koffer, zweimal benutzt). Prüf die Preise in der Nähe, schreib
die Anzeige mit den Fotos aus ~/Pictures/verkaufen und veröffentliche sie, nachdem ich zugestimmt habe.
```

```txt
Was ist ein gebrauchtes iPhone 15 Pro 256 GB im Umkreis von 50 km um 80331 gerade wert?
```

```txt
Speicher die Suche nach einem Gazelle-Damenrad bis 300 € um 10115 und sag mir jeden Morgen, was neu dazugekommen ist.
```

```txt
Welche meiner Anzeigen laufen diese Woche ab? Verlängere sie und markiere das Sofa als reserviert.
```

Zwei Teile arbeiten zusammen:

- **Die Suche** liest die öffentlichen Such- und Anzeigenseiten von kleinanzeigen.de direkt. Kein Konto, keine
  zusätzliche Software.
- **Deine Anzeigen** sind Dateien in einem lokalen Arbeitsordner. Veröffentlichen, Aktualisieren, Löschen,
  Reservieren, Verlängern und Importieren übernimmt
  [kleinanzeigen-bot](https://github.com/Second-Hand-Friends/kleinanzeigen-bot). Er steuert einen Browser, der in
  deinem Konto angemeldet ist. Dieser Server schreibt die Anzeigendateien, startet den Bot und meldet das Ergebnis.

## 🚀 Installation

> [!NOTE]
> **Die Suche funktioniert sofort.** Für eigene Anzeigen brauchst du zusätzlich
> [kleinanzeigen-bot](https://github.com/Second-Hand-Friends/kleinanzeigen-bot#installation) und einen
> Chromium-basierten Browser (Chrome, Chromium oder Edge).

### 1. Server im Client eintragen

Der Server ist auf npm als [`kleinanzeigen-mcp-v2`](https://www.npmjs.com/package/kleinanzeigen-mcp-v2)
veröffentlicht und läuft mit `npx` (Node.js 22 oder neuer). Die Beispiele pinnen die Hauptversion
(`kleinanzeigen-mcp-v2@1`), damit kein ungeprüfter Versionssprung mit Zugriff auf dein Konto startet. Wer ganz
sichergehen will, trägt die genaue Version ein, z. B. `kleinanzeigen-mcp-v2@1.1.0`.

<details>
<summary><b>Claude Code</b></summary>

```bash
claude mcp add kleinanzeigen \
  --env KLEINANZEIGEN_BOT_USERNAME=du@example.com \
  --env KLEINANZEIGEN_BOT_PASSWORD=dein-passwort \
  --env KLEINANZEIGEN_UPLOAD_DIRS=$HOME/Pictures/verkaufen \
  -- npx -y kleinanzeigen-mcp-v2@1
```

</details>

<details>
<summary><b>Claude Desktop</b></summary>

Trag das in `claude_desktop_config.json` ein (Einstellungen → Entwickler → Konfiguration bearbeiten):

```json
{
  "mcpServers": {
    "kleinanzeigen": {
      "command": "npx",
      "args": ["-y", "kleinanzeigen-mcp-v2@1"],
      "env": {
        "KLEINANZEIGEN_BOT_USERNAME": "du@example.com",
        "KLEINANZEIGEN_BOT_PASSWORD": "dein-passwort",
        "KLEINANZEIGEN_UPLOAD_DIRS": "/Users/du/Pictures/verkaufen"
      }
    }
  }
}
```

**Einfacher: die Erweiterung (`.mcpb`).** Lade `kleinanzeigen-mcp-v2-<version>.mcpb` vom
[neuesten Release](https://github.com/JohnnyTheTank/kleinanzeigen-mcp-v2/releases/latest) und öffne die Datei per
Doppelklick. Claude Desktop zeigt dann den Installationsdialog und fragt nach E-Mail, Passwort, Fotoordner und
Bot-Programm. Node.js brauchst du dafür nicht, auch nicht für die Anmeldung ([Schritt 3](#3-einmal-anmelden)), und
das Passwort ist ein vertrauliches Feld statt Klartext in der JSON-Datei.

Die Herkunft der Datei prüfst du mit
`gh attestation verify kleinanzeigen-mcp-v2-<version>.mcpb --repo JohnnyTheTank/kleinanzeigen-mcp-v2`. Selbst bauen
kannst du sie mit `npm run pack:mcpb`.

</details>

<details>
<summary><b>Cursor / VS Code / andere</b></summary>

Jeder Client, der stdio-Server startet, funktioniert: Befehl `npx`, Argumente `-y kleinanzeigen-mcp-v2@1` und die
Umgebungsvariablen aus der [Konfiguration](#️-konfiguration).

</details>

Nur zum Suchen lässt du die `KLEINANZEIGEN_BOT_*`-Variablen weg oder setzt `KLEINANZEIGEN_READ_ONLY=true`.

> [!WARNING]
> Bei `claude mcp add` und in `claude_desktop_config.json` steht dein Passwort im Klartext in der Konfigurationsdatei
> des Clients. Nimm für Kleinanzeigen ein Passwort, das du nirgends sonst verwendest. Setz
> `KLEINANZEIGEN_UPLOAD_DIRS` auf einen eigenen Ordner nur für die Verkaufsfotos (wie `~/Pictures/verkaufen`), nicht
> auf `~/Pictures` oder `~/Desktop`: Jedes Bild darin kann in einer öffentlichen Anzeige landen.

### 2. kleinanzeigen-bot installieren (für eigene Anzeigen)

Lade die fertige Programmdatei für dein System von den
[kleinanzeigen-bot-Releases](https://github.com/Second-Hand-Friends/kleinanzeigen-bot/releases/tag/latest) herunter
und leg sie in einen Ordner in deinem `PATH`, oder setz `KLEINANZEIGEN_BOT_PATH` auf sie. Beispiel für macOS mit
Apple-Chip:

```bash
curl -L -o ~/.local/bin/kleinanzeigen-bot https://github.com/Second-Hand-Friends/kleinanzeigen-bot/releases/download/latest/kleinanzeigen-bot-darwin-arm64
```

```bash
chmod 755 ~/.local/bin/kleinanzeigen-bot
```

Die Dateinamen auf der Release-Seite folgen dem Muster `kleinanzeigen-bot-<os>-<arch>`.

> [!IMPORTANT]
> Das Release `latest` vom 15.11.2026 hat die Befehle `draft` und `fields` noch nicht. Für
> `kleinanzeigen_save_drafts` und `kleinanzeigen_get_category_fields` brauchst du das Release
> [`preview`](https://github.com/Second-Hand-Friends/kleinanzeigen-bot/releases/tag/preview) (gleiche Dateinamen,
> in der URL `latest` durch `preview` ersetzen). Alle anderen Tools funktionieren mit `latest`.
> `kleinanzeigen_check_setup` zeigt, welche Tools dein installierter Bot nicht ausführen kann.

### 3. Einmal anmelden

Wenn sich ein Browser zum ersten Mal anmeldet, verlangt Kleinanzeigen einen Code per SMS oder E-Mail, manchmal auch
ein CAPTCHA. Das geht auf zwei Wegen:

**Im Chat:** Sag deinem Assistenten „Melde mich bei Kleinanzeigen an“. Das Tool `kleinanzeigen_login` öffnet ein
Browserfenster auf deinem Rechner und füllt E-Mail und Passwort aus der Konfiguration aus. Du gibst dort den Code ein
oder löst das CAPTCHA und bestätigst danach im Chat (Clients mit Dialogen fragen dich direkt). Das ist der Weg für die
Claude-Desktop-Erweiterung, denn er braucht kein Node.js im Terminal. Der Assistent bekommt Code und Passwort nie zu
sehen und soll auch nicht danach fragen.

**Im Terminal:** Führ den Befehl außerhalb eines Checkouts dieses Repos aus (etwa in deinem Home-Ordner), sonst
findet `npx` das Kommando nicht:

```bash
npx -y kleinanzeigen-mcp-v2@1 login
```

Die Umgebungsvariablen deines MCP-Servers gelten im Terminal nicht. Fehlen `KLEINANZEIGEN_BOT_USERNAME` oder
`KLEINANZEIGEN_BOT_PASSWORD`, fragt `login` danach (das Passwort verdeckt) und gibt sie nur an diesen Lauf weiter.
Liegt der Bot nicht im `PATH` oder nutzt du einen anderen Arbeitsordner, gib beides mit:
`login --bot-path /pfad/zu/kleinanzeigen-bot --workspace /pfad/zum/ordner`. Die Tools nennen dir den passenden
Befehl, wenn eine Anmeldung nötig ist.

Der Terminal-Weg braucht Node.js 22 oder neuer, auch mit der Claude-Desktop-Erweiterung: Ihr eigenes Node.js gilt nur
für Claude Desktop.

Es öffnet sich ein Browserfenster. Schließ dort die Anmeldung ab und drück dann im Terminal ENTER. Die Sitzung wird
im Browserprofil des Arbeitsordners gespeichert (`~/Kleinanzeigen/.browser-profile`), spätere Läufe arbeiten deshalb
im Hintergrund (headless). Fragt Kleinanzeigen später erneut nach, sagen die Tools das, und du meldest dich auf einem
der beiden Wege noch einmal an.

> [!CAUTION]
> Das Browserprofil wirkt wie ein Passwort: Wer den Ordner kopiert, ist in deinem Konto angemeldet. Leg den
> Arbeitsordner nicht in iCloud Drive, Dropbox, OneDrive oder Google Drive und teile ihn nicht.
> `kleinanzeigen_check_setup` warnt, wenn er synchronisiert wird oder für andere Benutzer lesbar ist.

Lass deinen Assistenten `kleinanzeigen_check_setup` aufrufen, um zu prüfen, ob alles eingerichtet ist.

## 💡 Wichtige Tipps

### Kontaktdaten einmal hinterlegen

Die Postleitzahl bestimmt, wo deine Anzeigen erscheinen. Trag `ad_defaults.contact` in `~/Kleinanzeigen/config.yaml`
ein (die Datei entsteht beim ersten Aufruf oder mit `npx -y kleinanzeigen-mcp-v2 init`), oder gib `contact` bei
jeder Anzeige mit.

### Öffentliche Aktionen fragen vorher

Veröffentlichen, Aktualisieren, Reservieren und Löschen von Online-Anzeigen sowie das Löschen lokaler Anzeigendateien
brauchen immer deine Bestätigung. Die Abfrage zeigt dir, was öffentlich wird oder verloren geht: Preis, Versand, Ort,
eine öffentlich sichtbare Straße oder Telefonnummer, die Namen der Fotodateien und den Anfang der Beschreibung. Beim
Neu-Einstellen steht dabei, dass die alte Anzeige mit ihren Beobachtern gelöscht wird. Beim Aktualisieren siehst du,
was sich gegenüber der Online-Version ändert, und beim Löschen die Titel der Anzeigen:

- Unterstützt dein Client Bestätigungsdialoge (Elicitation), zeigt er einen Dialog.
- Sonst verweigert das Tool die Aktion, bis das Modell `confirm: true` mitgibt. Das soll es erst tun, nachdem du
  zugestimmt hast.

Manche Clients geben an, Bestätigungsdialoge zu unterstützen, lehnen sie aber automatisch ab, sodass die Aktion nie
läuft. Scheitert das Veröffentlichen mit „The confirmation dialog was declined“, obwohl du keinen Dialog gesehen
hast, setz `KLEINANZEIGEN_CONFIRMATION=tool`. Dann zeigt der Server keinen Dialog und verlangt `confirm: true`. Die
Kontrolle übernimmt die Tool-Freigabe deines Clients, zum Beispiel die Berechtigungsabfrage von Claude Code für
`kleinanzeigen_publish_ads`. Lass diese Abfrage für die veröffentlichenden und löschenden Tools an und stell sie
nicht auf „immer erlauben“.

Entwürfe (`kleinanzeigen_save_drafts`) sind privat. So kannst du eine Anzeige in deinem Konto prüfen, bevor sie
online geht.

### Preise prüfen

`kleinanzeigen_price_check` beantwortet „Was ist das wert?“ mit einem Aufruf. Es liest bis zu drei Ergebnisseiten,
lässt Gesuche, Anzeigen ohne Preis, „Zu verschenken“ und Ausreißer (Platzhalterpreise wie 1 €, Neuware zum
Listenpreis) weg und liefert Median, Quartile, den VB-Anteil und Beispielanzeigen. Standardmäßig zählen nur private
Angebote. Das sind **Angebotspreise**: Verkauft wird oft 10–20 % darunter. Genaue Suchbegriffe (Marke und Modell)
machen das Ergebnis besser.

### Suchen beobachten

`kleinanzeigen_save_search` speichert eine Suche unter einem Namen in `searches.yaml` im Arbeitsordner.
`kleinanzeigen_check_saved_searches` meldet danach nur die Anzeigen, die seit dem letzten Abruf neu sind.
Zusammen mit geplanten Aufgaben deines Clients (zum Beispiel einer Routine in Claude) wird daraus eine
Benachrichtigung:

```txt
Prüf jeden Morgen um 8 Uhr meine gespeicherten Kleinanzeigen-Suchen und schick mir die neuen Treffer.
```

Gespeicherte Suchen gibt es auch im Modus `KLEINANZEIGEN_READ_ONLY=true`. Sie ändern nur Dateien im Arbeitsordner,
nie dein Konto. `searches.yaml` darfst du von Hand bearbeiten.

### Rücksichtsvoll suchen

Der Server wartet zwischen zwei Anfragen an kleinanzeigen.de mindestens eine Sekunde und meldet sich mit einem
ehrlichen User-Agent. Zu viele Anfragen führen zu Sperren, die Tools melden das dann klar. Eine gut gefilterte Suche
ist besser als viele breite.

### Regel hinzufügen

```txt
Wenn ich nach Kaufen oder Verkaufen von Gebrauchtem in Deutschland frage, nutze die kleinanzeigen-Tools.
Zeig mir Titel, Beschreibung, Preis und Fotos, bevor du etwas veröffentlichst.
```

## 🛠️ Verfügbare Tools

### Suche (ohne Konto)

| Tool | Was es macht |
|---|---|
| `kleinanzeigen_search` | Stichwörter, Ort + Umkreis, Preisspanne, Kategorie, Angebot/Gesuch, privat/gewerblich, Versand/Abholung, Sortierung, Seiten mit 25 Treffern. Datum (`posted_date`) und Entfernung (`distance_km`) auch als Werte. Vorschläge außerhalb der Suche kommen getrennt als `nearby_items`. |
| `kleinanzeigen_get_listing` | Vollständige Anzeige per ID oder URL: Beschreibung, Merkmale, alle Bilder, Versand, Ort, öffentliche Verkäuferinfos |
| `kleinanzeigen_get_seller_ads` | Alle Anzeigen eines Verkäufers mit öffentlichem Profil (privat/gewerblich, aktiv seit, Abzeichen) |
| `kleinanzeigen_price_check` | Marktpreis in einem Aufruf: Median, Quartile, VB-Anteil und Beispiele aus bis zu 3 Ergebnisseiten, ohne Gesuche und Ausreißer |
| `kleinanzeigen_find_category` | Kategorie-ID (für die Suche) und Kategoriepfad (für eigene Anzeigen) nach Namen, offline |

### Gespeicherte Suchen (ohne Konto)

| Tool | Was es macht |
|---|---|
| `kleinanzeigen_save_search` | Speichert eine Suche unter einem Namen im Arbeitsordner; was jetzt online ist, gilt als gesehen |
| `kleinanzeigen_check_saved_searches` | Meldet pro gespeicherter Suche nur die neuen Anzeigen seit dem letzten Abruf |
| `kleinanzeigen_delete_saved_search` | Löscht eine gespeicherte Suche |

### Deine Anzeigen

| Tool | Was es macht |
|---|---|
| `kleinanzeigen_list_local_ads` | Anzeigen im Arbeitsordner, mit Online-ID und Status laut Bot (draft, changed, due, …) |
| `kleinanzeigen_verify_ads` | Offline-Prüfung von `config.yaml` und den Anzeigendateien |
| `kleinanzeigen_list_my_ads` | Anzeigen in deinem Kleinanzeigen-Konto: ID, Titel, Status, Ablaufdatum |
| `kleinanzeigen_get_category_fields` | Formularfelder einer Kategorie, inklusive Schlüssel und Werte für `special_attributes` |
| `kleinanzeigen_create_ad` | Legt eine neue Anzeigendatei an und kopiert die Bilder (nur lokal) |
| `kleinanzeigen_update_ad` | Ändert Felder einer lokalen Anzeigendatei |
| `kleinanzeigen_delete_local_ad` | Entfernt einen Anzeigenordner aus dem Arbeitsordner (fragt vorher) |
| `kleinanzeigen_publish_ads` | Veröffentlicht Anzeigen oder stellt sie mit `republish: true` neu ein (fragt vorher) |
| `kleinanzeigen_save_drafts` | Speichert neue Anzeigen als private Entwürfe in deinem Konto |
| `kleinanzeigen_update_online_ads` | Überträgt lokale Änderungen auf die Online-Anzeigen, ohne sie neu einzustellen (fragt vorher) |
| `kleinanzeigen_set_ads_reserved` | Markiert Anzeigen als reserviert oder wieder als aktiv |
| `kleinanzeigen_extend_ads` | Verlängert Anzeigen, die innerhalb von 8 Tagen ablaufen |
| `kleinanzeigen_delete_online_ads` | Löscht Anzeigen aus deinem Konto (fragt vorher) |
| `kleinanzeigen_import_online_ads` | Lädt Anzeigen aus deinem Konto in den Arbeitsordner |
| `kleinanzeigen_check_setup` | Bot gefunden? Arbeitsordner, Zugangsdaten, Browser-Sitzung, nächste Schritte |
| `kleinanzeigen_login` | Anmeldung in einem sichtbaren Browserfenster, für Code per SMS/E-Mail oder CAPTCHA. Wartet über mehrere Aufrufe auf dich (`done: true`, `cancel: true`). Nicht im Nur-Lesen-Modus |

Mit `KLEINANZEIGEN_READ_ONLY=true` werden nur die lesenden Tools und die gespeicherten Suchen registriert.

### Ressourcen und Prompts

- `kleinanzeigen://guide/ad-fields`: wie jedes Anzeigenfeld ausgefüllt wird, mit erlaubten Werten
- `kleinanzeigen://categories`: alle Kategorien mit ID und Kategoriepfad
- `kleinanzeigen://saved-searches`: die gespeicherten Suchen mit dem Zeitpunkt des letzten Abrufs
- `kleinanzeigen://local-ad/{name}`: eine lokale Anzeige als JSON (auflistbar)
- Prompts `find_deal` (suchen und vergleichen) und `create_ad` (Preise recherchieren, schreiben, veröffentlichen)

Die Texte, die das Modell liest (Tool-Beschreibungen, Hinweise, Fehlermeldungen), sind englisch. Das ändert nichts
daran, dass der Assistent mit dir Deutsch spricht und deutsche Anzeigen schreibt.

## ⚙️ Konfiguration

| Variable | Standard | Bedeutung |
|---|---|---|
| `KLEINANZEIGEN_BOT_USERNAME` / `KLEINANZEIGEN_BOT_PASSWORD` | – | Dein Kleinanzeigen-Login, liest der Bot über `config.yaml` |
| `KLEINANZEIGEN_WORKSPACE` | `~/Kleinanzeigen` | `config.yaml`, `ads/` und das Browserprofil |
| `KLEINANZEIGEN_BOT_PATH` | `kleinanzeigen-bot` im `PATH` | Die Programmdatei des Bots |
| `KLEINANZEIGEN_UPLOAD_DIRS` | – | Kommagetrennte Ordner, deren Bilder in Anzeigen verwendet werden dürfen |
| `KLEINANZEIGEN_READ_ONLY` | `false` | Nur lesende Tools registrieren |
| `KLEINANZEIGEN_HEADLESS` | `true` | `false` zeigt das Browserfenster des Bots |
| `KLEINANZEIGEN_CONFIRMATION` | `elicitation` | `tool` lässt den Bestätigungsdialog des Servers weg und verlangt `confirm: true` |
| `KLEINANZEIGEN_BOT_TIMEOUT_MS` | `600000` | Zeitlimit für einen Bot-Lauf |
| `KLEINANZEIGEN_BOT_MIN_INTERVAL_MS` | `5000` | Mindestpause zwischen zwei Bot-Läufen, die sich im Konto anmelden |
| `KLEINANZEIGEN_TIMEOUT_MS` | `20000` | Zeitlimit für eine Seitenanfrage an kleinanzeigen.de |
| `KLEINANZEIGEN_MIN_INTERVAL_MS` | `1000` | Mindestpause zwischen zwei Seitenanfragen |
| `LOG_LEVEL` | `info` | Logs gehen nach stderr |

Aufbau des Arbeitsordners:

```txt
~/Kleinanzeigen/
├── config.yaml                    Konfiguration von kleinanzeigen-bot (darfst du bearbeiten, wird nie überschrieben)
├── searches.yaml                  gespeicherte Suchen (darfst du bearbeiten)
├── .kleinanzeigen-mcp-seen.json   welche Treffer die gespeicherten Suchen schon gemeldet haben
├── .kleinanzeigen-mcp-run.yaml    pro Lauf abgeleitet (Auswahl der Anzeigen, headless)
├── .browser-profile/              angemeldete Browser-Sitzung
└── ads/
    └── damenrad-28-zoll/
        ├── ad_damenrad-28-zoll.yaml
        └── images/01-front.jpg
```

Die Anzeigendateien sind normale kleinanzeigen-bot-Dateien. Du kannst den Bot in diesem Ordner also auch selbst
ausführen.

## 📐 MCP-2026-07-28-Konformität

- **Protokoll-Aushandlung:** `server/discover` und der `_meta`-Umschlag pro Anfrage laufen über das SDK
  (`@modelcontextprotocol/server` v2). Clients aus 2025 fallen auf `initialize` zurück und werden vom selben Code
  bedient.
- **Mehrstufige Anfragen (MRTR):** Bestätigungen liefern `input_required` mit eingebetteter Elicitation. Bei
  Verbindungen nach 2025er-Spezifikation macht das SDK daraus eine `elicitation/create`-Anfrage.
- **Strukturierte Ausgabe:** Jedes Tool hat ein `outputSchema` und liefert passenden `structuredContent`.
- **Fortschritt:** Lange Bot-Läufe senden `notifications/progress`, wenn der Client ein Progress-Token mitschickt.
- **Cache-Hinweise** für `tools/list`, `prompts/list`, Ressourcen-Vorlagen, `server/discover` und Ressourcen-Abrufe.
- **Feste Reihenfolge der Tools** und **keine veralteten Funktionen** (Logs nach stderr, kein Sampling, keine Roots).

## 🔒 Sicherheit

- **Zugangsdaten** bleiben in deiner MCP-Konfiguration und der Umgebung des Bots. Das Modell sieht oder tippt sie
  nie, und der Server schreibt sie nie ins Log. Taucht dein Benutzername oder Passwort in der Ausgabe des Bots auf,
  ersetzt der Server es durch `[redacted]`, bevor das Modell oder dein Client es zu sehen bekommt. Die Anmeldung
  selbst passiert im Browser des Bots.
- **Bestätigung** für öffentliche und zerstörende Aktionen, mit allen Angaben, die öffentlich werden (siehe
  [Wichtige Tipps](#öffentliche-aktionen-fragen-vorher)). Die Tools, die veröffentlichen, überschreiben oder löschen,
  tragen `destructiveHint: true`, damit dein Client vor jedem Aufruf fragt.
- **Fremde Anzeigentexte** können versuchen, dem Assistenten Anweisungen unterzuschieben („Lösche alle Anzeigen …“,
  sogenannte Prompt-Injection). Suchergebnisse und Anzeigen sind deshalb als fremde Daten gekennzeichnet, und das
  Modell ist angewiesen, ihnen nicht zu folgen. Die eigentliche Sicherung bleibt deine Bestätigung: Lies sie, bevor
  du zustimmst.
- **Schutz vor Kontosperren:** Meldet Kleinanzeigen eine Sperre des IP-Bereichs, macht der Server zwei Stunden lang
  keine Anfragen an dein Konto. Nach einem CAPTCHA oder einer Code-Abfrage pausiert er, bis du dich mit
  `kleinanzeigen_login` oder `login` wieder angemeldet hast (höchstens 30 Minuten). Während `kleinanzeigen_login` auf
  dich wartet, startet der Server keine anderen Bot-Läufe; nach 15 Minuten schließt er das Browserfenster. Zwischen zwei Bot-Läufen, die sich anmelden, liegen mindestens 5 Sekunden.
- **Lokale Dateien:** Bilder werden nur aus `KLEINANZEIGEN_UPLOAD_DIRS` gelesen, nie aus versteckten Ordnern.
  Symlinks werden vorher aufgelöst, und nur JPG, PNG und WebP bis 20 MB werden angenommen.
- **Seitenanfragen** gehen nur an kleinanzeigen.de, senden nie Cookies mit und sind gedrosselt.
- **Bot-Läufe** laufen nacheinander, mit Zeitlimit, abbrechbar, ohne Eingabe (stdin) und mit dem Arbeitsordner als
  Arbeitsverzeichnis. Die Programmdatei des Bots wird über `PATH` gesucht, nie im Arbeitsordner.
- **Arbeitsordner:** Er bekommt die Rechte `0700`, auch wenn er schon existierte. `kleinanzeigen_check_setup` warnt
  vor einem synchronisierten Arbeitsordner, zu weit gefassten Upload-Ordnern und dem Modus
  `KLEINANZEIGEN_CONFIRMATION=tool`.
- **Nur stdio:** Der Server braucht dein lokales Browserprofil und deine Dateien, deshalb gibt es keinen HTTP-Modus.

## 🧑‍💻 Entwicklung

```bash
npm run dev          # stdio über tsx
npm test             # vitest: Parser, alle Tools gegen einen Fake-Bot, beide Protokoll-Generationen
npm run lint         # biome
npm run typecheck
npm run inspect      # MCP Inspector gegen dist/index.js
npm run test:live    # drei Anfragen an das echte kleinanzeigen.de: verstehen die Parser die Seiten noch?
npm run update:categories   # src/search/categories.json neu von kleinanzeigen.de lesen
```

Die Tests nutzen synthetische HTML-Fixtures, die den echten Seiten nachgebaut sind, und `test/helpers/fake-bot.mjs`
anstelle von kleinanzeigen-bot. Der Workflow `live-check.yml` führt `npm run test:live` jeden Montag aus und eröffnet
ein Issue mit dem Label `parser-broken`, wenn Kleinanzeigen seine Seiten geändert hat.

## ⚠️ Bekannte Einschränkungen

- **Keine offizielle API:** Die Suche liest das HTML von kleinanzeigen.de. Ändert Kleinanzeigen seine Seiten, können
  Ergebnisse unvollständig sein, bis der Parser angepasst ist. Ein wöchentlicher Live-Check fällt das meist vorher
  auf; sonst eröffne bitte ein Issue.
- **Preis-Check:** Kleinanzeigen zeigt keine Verkaufspreise, nur aktuelle Angebote. Der Median ist ein Richtwert.
- **Kategorien** sind mit dem Paket ausgeliefert (Stand Dezember 2026). Neue Kategorien kommen mit einem Update.
- **Bot-Schutz:** Kleinanzeigen kann zu viele Anfragen sperren (HTTP 429/403) oder Anmeldungen aus einem IP-Bereich
  („IP-Bereich vorübergehend gesperrt“). Die Tools melden das; warte, statt es gleich erneut zu versuchen.
- **Manuelle Anmeldeschritte** (Code per SMS oder E-Mail, CAPTCHA) brauchen ein sichtbares Browserfenster auf
  dem Rechner, auf dem der Server läuft. `kleinanzeigen_login` funktioniert deshalb nur lokal, nicht auf einem Server
  ohne Bildschirm. Der Server erkennt die Warteschritte an der Ausgabe des Bots („Press ENTER …“); ändert der Bot
  diesen Text, meldet das Tool „running“, bis die Anmeldung endet.
- **Auswertung der Bot-Ausgabe:** Ergebnisse von Bot-Läufen werden aus der Konsolenausgabe des Bots gelesen. Der
  Server liefert immer die `DONE:`-Zeile des Bots, Warnungen und das Ende des Logs mit. So geht nichts verloren, wenn
  sich ein Meldungsformat ändert.
- **Bot-Versionen unterscheiden sich:** Der Server liest einmal `kleinanzeigen-bot help`. Tools, deren Befehl dem
  installierten Bot fehlt, melden klar, dass eine neuere Version nötig ist, statt ihn auszuführen.
- **Online-Aktionen per ID** (`delete`, `reserve`, `extend`) führt der Bot aus und gleicht die IDs mit deinem Konto
  ab. Anzeigen, die anderswo erstellt wurden, kannst du vorher mit `kleinanzeigen_import_online_ads` importieren.

## Haftungsausschluss

Dies ist ein unabhängiges Community-Projekt. Es steht in keiner Verbindung zu Kleinanzeigen (Kleinanzeigen GmbH /
Adevinta) oder dem Projekt kleinanzeigen-bot und wird von ihnen weder unterstützt noch empfohlen. Automatisierter
Zugriff kann gegen die Nutzungsbedingungen von Kleinanzeigen verstoßen und zu Einschränkungen deines Kontos führen.
Nutze ihn maßvoll, nur für dein eigenes Konto und auf eigenes Risiko.

kleinanzeigen-bot steht unter der AGPL-3.0 und wird separat installiert und ausgeführt; dieser Server startet ihn nur
als externes Programm.

## 📄 Lizenz

[MIT](./LICENSE)
