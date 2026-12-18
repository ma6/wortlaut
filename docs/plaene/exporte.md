# Exporte nach Notion und Confluence (#75, #76, #77)

Stand 2026-12-18. Plan für die drei Tickets, freigegeben vor der Umsetzung.

## Anlass

Transkripte sollen per Klick dort landen, wo Teams weiterarbeiten: als Seite in einer
Notion-Datenbank oder in Confluence (Cloud und Data Center). Ausdrücklicher Export wie
„Speichern unter“, nur neu anlegen, kein Abgleich. Release 0.6.0 wartet auf diese drei
Tickets. Gemeinsamer Rahmen (Zugang im Schlüsselbund, Rückfrage bei Klarnamen,
Fortschritt, Fehler, Notizen nie), je Ziel nur Umwandlung und Aufrufe.

Geklärt (Recherche, Dez. 2026):
- **Notion nimmt Markdown direkt an:** `POST /v1/pages` mit `markdown` +
  `markdown_version: "v2"` (Notion-flavored Markdown), Header `Notion-Version: 2026-12-01`.
  Anhängen: `PATCH /v1/pages/{id}/markdown` (`insert_content`, Position `end`).
  Hervorhebung: `<span color="yellow_bg">…</span>`. Eltern ist `data_source_id`
  (seit 2025-09-03), Datenbanken findet `POST /v1/search` (Filter `data_source`), Spalten
  `GET /v1/data_sources/{id}`. Grenzen: 5000 Blöcke pro Aufruf, 500 KB, 180 Aufrufe/min
  (429 mit `Retry-After`). → kein `@tryfabric/martian`, kein SDK, direkte REST-Aufrufe aus Rust.
- **Confluence Cloud:** Seite über v2 `POST /wiki/api/v2/pages` (`spaceId`, `parentId`,
  `body.representation: "storage"`), Labels nur über v1 `POST /wiki/rest/api/content/{id}/label`.
  Auth Basic (E-Mail:API-Token).
- **Confluence Data Center:** nur v1 (`/rest/api/content`, `/rest/api/space`,
  `/rest/api/content/search?cql=`), Auth `Bearer <PAT>` (ab 7.9). Support endet laut
  Atlassian am **28. März 2029**.
- Notion-HTML-Kommentare würden als Text gespeichert → Notizen vorher entfernen
  (`withoutNotes`, `src/lib/document/annotate.ts`).

Entscheidungen: eigene Menüpunkte statt Export-Dialog; Test gegen einen echten
Notion-Workspace, eine Confluence-Cloud-Seite und DC lokal in colima.

## Aufbau

### Gemeinsamer Rahmen (in #75 gebaut)

- **Schlüsselbund** `src-tauri/src/secrets.rs`: Crate `keyring` (MIT/Apache-2.0, Features
  `apple-native`, `windows-native`, `sync-secret-service`). Dienst
  `com.martin-gude.wortlaut`, Konto `notion` / `confluence`. Befehle `secret_set`,
  `secret_delete`, `secret_exists` — das Frontend bekommt den Token nie zurück; Rust liest ihn
  selbst für jeden Aufruf.
- **HTTP** `src-tauri/src/remote/mod.rs`: ein `reqwest::Client` mit Zeitlimit, gemeinsame
  Fehlerart `RemoteError` (`unauthorized`, `forbidden`, `notFound`, `exists`, `offline`,
  `certificate`, `rateLimited`, `tooLarge`, `cancelled`, `other{status, message}`),
  Drosselung (≥ 340 ms zwischen Aufrufen), 429/529 → warten laut `Retry-After`, höchstens 3×.
  Abbrechen über Flag wie `cancel_import`. Fortschritt per Event `remote://progress`.
- **Umwandlung, rein und getestet** `src/lib/export/remote/parts.ts`: Body → Beiträge
  `{speaker, time, paragraphs: Inline[][]}` mit `text | uncertain | mark | pause`; Notizen
  fallen schon hier weg (`withoutNotes`). Nutzt die Kopf-Regex aus `cues.ts` (`HEAD`,
  `STAMP_ONLY` exportieren) und `markOf` aus `src/lib/transcribe/marks.ts`.
  Absätze über 1800 Zeichen werden an Satzgrenzen geteilt (Notion-Grenze 2000).
- **Felder** `src/lib/export/remote/fields.ts`: aus `FrontMatter.meta()` die exportierbaren
  Felder (Titel, Studie, Teilnehmende Person, Moderation, Datum, Dauer, Sprache, Personen,
  Pseudonymisiert) mit Typ (text/date/number/list).
- **Ablauf** `src/lib/export/remote/send.svelte.ts`: gemeinsamer Store für beide Dialoge:
  1. nicht `meta.pseudonymized` → `ask` mit „Trotzdem senden“ / „Pseudonymisierte Fassung
     speichern …“ (öffnet den bestehenden Ablauf),
  2. Fortschritt, Abbrechen, Fehlertexte aus `RemoteError` (Fehlerregel aus `sprache.md`),
  3. Erfolg: Link zur neuen Seite (öffnen über `tauri-plugin-opener`).
  Wahl „Unsichere Stellen: hervorheben / Markierung entfernen“ gilt für beide Ziele,
  letzte Wahl in `settings.json` (`remoteUncertain`).
- **Einstellungen › Verbindungen** (`ConnectionsSection.svelte`, neuer Abschnitt im
  Einstellungsfenster): je Ziel Felder, „Verbindung prüfen“, „Token entfernen“. Nicht-geheime
  Werte in `settings.json` (`notion`, `confluence`, mit Validatoren in `settings.svelte.ts`).
- **Menü** `src-tauri/src/menu.rs`: „Datei → Nach Notion senden …“ und „Nach Confluence
  senden …“ (`menu://send`, mit Ziel), dieselben im „…“-Menü des Editors; deutsch und
  englisch, U+202F vor „…“.

### #75 Notion

- Rust `src-tauri/src/remote/notion.rs`: `notion_check` (GET `/v1/users/me`),
  `notion_databases` (search), `notion_columns(dataSourceId)`, `notion_send` (Seite mit
  Spalten + erstem Teil, dann Anhängen in Teilen von ~60 Beiträgen; bei Abbruch oder Fehler
  mittendrin landet die halbe Seite im Papierkorb: `PATCH /v1/pages/{id}` `in_trash: true`).
- TS `src/lib/export/remote/notion.ts` (rein): `toNotionMarkdown(parts, uncertain)` —
  Kopf als `**Name** \[00:12:34\]`, Unsicheres als `<span color="yellow_bg">`, Marken und
  Pausen als Text, `<` und `[`… escaped laut Spec; `chunks()`; `notionProperties(fields,
  mapping, columns)` mit Typprüfung (title, rich_text, select, multi_select, date, number).
- **Zuordnung** einmalig in Einstellungen › Verbindungen: nach Wahl der Datenbank Spalten
  laden, Vorschlag nach Name (de/en: „Name“, „Titel“, „Studie“/„Study“ …) und Typ,
  änderbar, gespeichert pro Datenbank. Im Sendedialog nur noch Titel (vorbelegt) und
  Unsicheres; fehlt eine gemappte Spalte → Hinweis mit Weg in die Einstellungen.
- Dialog `SendToNotion.svelte`.

### #76 Confluence Cloud

- Zugang: Adresse (`https://firma.atlassian.net`), E-Mail, API-Token. Art wird aus der
  Adresse abgeleitet (`*.atlassian.net` → Cloud, sonst Data Center), überschreibbar.
- Rust `src-tauri/src/remote/confluence.rs` mit Trait-freier `Flavor`-Weiche:
  `confluence_check`, `confluence_spaces(query)`, `confluence_pages(space, query)`
  (Elternseite suchen), `confluence_send` (Titel vorher prüfen → `exists`; Seite anlegen;
  Labels anhängen).
- TS `src/lib/export/remote/confluence.ts` (rein): `toStorage(parts, fields, uncertain)` →
  XHTML: Makro „Seiteneigenschaften“
  (`<ac:structured-macro ac:name="details"><ac:rich-text-body><table>…`), danach Beiträge
  (`<p><strong>Name</strong> [00:12:34]</p>`), Unsicheres als
  `<span style="background-color: …">` bzw. ohne; alles korrekt escaped.
  `labels(fields)`: Studie (+ „interview“), klein, Leerzeichen → `-`, nur erlaubte Zeichen.
- Dialog `SendToConfluence.svelte`: Space und Elternseite (Suche), Titel, Unsicheres;
  letzter Space/Elternseite gemerkt.

### #77 Confluence Data Center

- Gleiche Umwandlung und gleicher Dialog; in `confluence.rs` nur Pfade (`/rest/api/…`
  statt `/wiki/api/v2/…`), Space-/Seitensuche per CQL, PAT als Bearer, eigene
  Fehlerauswertung (DC liefert andere Bodies, z. B. 400 bei doppeltem Titel).
- **Firmenzertifikate:** reqwest nutzt bisher nur die eingebauten Wurzeln (webpki).
  Feature `rustls-tls-native-roots` dazu, der Export-Client nimmt die Wurzeln des Systems
  (Schlüsselbund mit Firmen-CA). Nicht vertraut → `certificate`-Fehler mit Text „Das
  Zertifikat von … ist auf diesem Mac nicht vertrauenswürdig. Bitte deine IT …“.
- Test gegen echten Server: `scripts/confluence-dc.sh` (colima + docker compose:
  `atlassian/confluence` + Postgres, Testlizenz aus Atlassians öffentlichen „timebomb
  licenses“), plus ignorierter Rust-Test.

## Vorgehen und Commits

0. `[#75] docs(plans): plan the exports to notion and confluence` — dieser Plan als
   `docs/plaene/exporte.md`, in #75–#77 verlinkt (Kommentar).
1. `[#75] feat(export): keep access tokens in the keychain` (keyring, Lizenzcheck)
2. `[#75] feat(export): transcript parts for other tools` (parts.ts, fields.ts, Tests)
3. `[#75] feat(export): notion client` (Rust, Drosselung, Fehler, Tests mit Fake-Server)
4. `[#75] feat(export): send transcripts to notion` (Umwandlung, Einstellungen, Dialog,
   Menü, i18n, README, entwicklung.md, sprache.md) — `Closes #75`
5. `[#76] feat(export): storage format for confluence` (rein, Snapshot-Tests)
6. `[#76] feat(export): send transcripts to confluence cloud` — `Closes #76`
7. `[#77] feat(export): trust certificates from the system` (native roots)
8. `[#77] feat(export): send transcripts to confluence data center` (+ Skript, Test) —
   `Closes #77`

Jeweils fetch → rebase → push auf `main`.

## Test

- `npm test`: parts, fields, notion- und storage-Umwandlung (Snapshots: Kopf, Unsicheres
  beide Varianten, Marken, Pausen, Notizen fehlen, Escaping, lange Absätze, Teile).
- `cargo test`: Fehlerzuordnung (401/403/404/409/429/Zertifikat/offline), Drosselung,
  Retry-After, Abbruch — gegen einen lokalen Fake-Server.
- `npm run check`, `scripts/check-licenses.sh`, `scripts/make-notices.sh`.
- Echt, in der App (`npm run tauri dev`), Token in den Einstellungen eingeben:
  - Notion: Test-Datenbank, langes Interview (> 100 Beiträge), Abbrechen mittendrin
    (Seite im Papierkorb), falscher Token, Datenbank ohne Freigabe, WLAN aus.
  - Confluence Cloud: Space + Elternseite, Seiteneigenschaften-Übersicht per Makro
    „Seiteneigenschaften-Bericht“ mit Label, doppelter Titel, falscher Token.
  - DC in colima: dasselbe; dazu ein selbstsigniertes Zertifikat (verständlicher Fehler),
    nach Vertrauen im Schlüsselbund geht es.
- Notion-Spec-Unklarheiten (Spalten + Markdown in einem Aufruf, Escaping von `[`) prüfe ich
  beim ersten echten Aufruf und passe an.

## Doku

- `README.md`: Abschnitt „Send to Notion / Confluence“ (Einrichtung Integration bzw.
  API-Token/PAT, Datenbank freigeben, was mitgeht, was nie mitgeht).
- `docs/entwicklung.md`: Abschnitt „Export nach Notion und Confluence“ (Aufbau,
  Schlüsselbund, API-Versionen, DC-Testserver).
- `docs/sprache.md`: Glossar „senden“, „Verbindung“, „Token“.
- `docs/plaene/exporte.md` neu, `nach-v1.md` verweist darauf.

## Deploy

Kein Deploy pro Ticket. Nach #77: Angebot, 0.6.0 zu bauen und zu veröffentlichen
(#71–#77 zusammen).

## Begriffe

„senden“ als Verb im Menü („Nach Notion senden …“), damit „Exportieren“ bei Dateien
bleibt.

## Nachtrag nach dem ersten Live-Test (#75)

Eine Datenbank für die Integration freizugeben, ist in Notion schwer zu finden.
Deshalb:

- **Verbindung → Ziel:** Eine Verbindung ist eine Notion-Instanz (Workspace mit
  dem Token seiner Integration), beliebig viele nebeneinander („Kunde 1“,
  „Kunde 2“). Ein Ziel ist eine Datenbank in einer Verbindung, auch mehrere pro
  Verbindung. Schlüsselbund-Konto pro Verbindung `notion:<id>`. Confluence
  (#76/#77) kommt in dasselbe Modell: Verbindung = Seite mit Zugang, Ziel = Space
  und Elternseite.
- **Wortlaut legt die Datenbank an** (`POST /databases`) unter einer
  freigegebenen Seite (oben im Workspace lehnt Notion interne Integrationen
  ab, im Live-Test bestätigt); Titel wählbar, Spalten passend benannt, Zuordnung steht
  sofort. Eine bestehende Datenbank wählen bleibt möglich.
- **Ein Menüpunkt** „Datei → Senden an …“, das Ziel wählt man im Dialog.
