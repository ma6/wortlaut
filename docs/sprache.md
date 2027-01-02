# Sprache und Texte

Alle Texte der App (Oberfläche, Menü, Fehlermeldungen und Export) folgen dem
[Writing-Guide von Dessau](https://dessau.ma6.me/libs/dessau/reference/writing.html).
Diese Datei fasst die Regeln für dieses Projekt zusammen und legt fest, was
Dessau dem Produkt überlässt (Ebene 3: Produkt-Stimme).

Die Texte liegen in [`src/lib/i18n/de.json`](../src/lib/i18n/de.json) und
[`src/lib/i18n/en.json`](../src/lib/i18n/en.json). Die Texte des nativen Menüs
stehen in [`src-tauri/src/menu.rs`](../src-tauri/src/menu.rs).

Die Projektdoku in `docs/` ist deutsch. Ausnahme ist die
[`README.md`](../README.md): Sie ist englisch, weil sie die einzige Info für
Nutzende ist. Sie nutzt die englischen Begriffe aus dem Glossar und
`en.json` genau so, wie sie in der App stehen.

## Produkt-Stimme (Festlegungen für dieses Projekt)

- **Anrede:** „Du“, kollegial. Auf Englisch knapp und direkt mit „you“.
  Die Anrede wird nie gemischt.
- **Ton:** ruhig und sachlich. Keine Ausrufezeichen, keine Alarmwörter,
  kein „leider“, keine Schuldzuweisung.
- **Sprachen:** Deutsch und Englisch. Jeder Text existiert in beiden
  Dateien, ein Test prüft das.
- **Englisch ist britisch (#89):** -ise (pseudonymise, recognise, minimise),
  colour, licence als Nomen, license als Verb. Das gilt für App, Menü,
  README und Release-Notizen. Ausnahme sind Kennungen im Front-Matter
  (`pseudonymized`, `diarization`), siehe `docs/format.md`.

## Regeln aus Dessau, kurz

1. Klar statt originell: ein Gedanke pro Satz, aktiv, konkret.
2. Nur so viel Text, wie die Entscheidung braucht.
3. Ein Begriff pro Konzept (siehe Glossar unten), keine Synonyme zur
   Abwechslung.
4. Beschreiben, was die Person tut oder erlebt, nicht was das System tut.
   „Dein Transkript ist gespeichert“, nicht „Das System hat … persistiert“.
5. Sagen, was als Nächstes zu tun ist, besonders bei Fehlern und leeren
   Zuständen.
6. Keine Großbuchstaben als Gestaltungsmittel.
7. Geschlechtergerecht: neutrale Begriffe („Nutzende“, „Teilnehmende
   Person“, „wer eine Datei öffnet …“). Kein generisches Maskulinum.
   Gendersternchen nur als Notlösung. Englisch: singular „they“.

## Elemente

| Element | Regel | Beispiel |
|---|---|---|
| Button | Verb, das die Handlung nennt. Kein „OK“, „Ja“, „Bestätigen“. | „Transkript speichern“ |
| Button mit Folgeschritt | endet mit „…“ | „Einstellungen …“, „Datei auswählen …“ |
| Auslassungspunkte | Deutsch: vor „…“ steht ein schmales geschütztes Leerzeichen (U+202F), nie ein normales: Abstand wie im Duden, aber kein Umbruch davor. Englisch: „…“ direkt am Wort, nur nach einem Doppelpunkt als Platzhalter mit Leerzeichen („Name: …“). Tests in `i18n.test.ts` und im Menü prüfen das. | „Öffnen …“ / „Open…“ |
| Großschreibung, Englisch (#87) | Title Case (Chicago, wie Apple) für Menüpunkte, Buttons, Einträge in Kontextmenüs, Fenstertitel und Titel eigener Dialoge: kleine Wörter (a, an, the, and, or, to, of, in, on, for, as, at, by, from, with) klein, außer am Anfang; Namen wie yt-dlp bleiben, wie sie sind. Satzschreibung für Fragen und Sätze in Rückfragen, Überschriften im Inhalt, Beschriftungen, Optionen, Hinweise, Status und Fließtext. Zugängliche Namen folgen dem sichtbaren Text. | „Add Connection…“, „Cancel Download“, „Export Transcript“ / „Delete profile “Onboarding”?“, „Input languages“, „Downloading yt-dlp…“ |
| Umbruch in Buttons | Beschriftungen brechen nie um (`white-space: nowrap` in `base.css`); wird es eng, bricht die Reihe der Buttons als Ganzes um | |
| Beschriftung | Nomen, keine Frage, nie nur Platzhalter | „Eingabesprache“ |
| Pflichtfeld | in Worten markieren: „(erforderlich)“ | |
| Hinweis | Regel oder Format vorher nennen, nicht die Beschriftung wiederholen | „Wer zuerst spricht, wird Person 1.“ |
| Fehler | erst was nicht geht, dann was zu tun ist; sagen, ob Eingaben erhalten bleiben | „Diese Datei enthält keine Tonspur. Wähle eine Audio- oder Videodatei mit Ton.“ |
| Laden | sagen, was passiert, und in der Live-Region ansagen | „Tonspur wird umgewandelt …“ |
| Leerer Zustand | Zweck erklären und erste Handlung anbieten | „Noch kein Transkript …“ |
| Löschen | kein „Sind Sie sicher?“; Umfang und Folge nennen; Abbrechen sagt, was stattdessen passiert | „Profil ‚Onboarding‘ löschen“ / „Profil behalten“ |
| Erfolg | bestätigen, was passiert ist und wo das Ergebnis liegt | „Transkript gespeichert in Interviews/P07.md“ |

## Zahlen, Zeiten, Größen

Immer über [`src/lib/format.ts`](../src/lib/format.ts), nie von Hand:

- Zahlen und Prozente mit den Trennzeichen der Sprache.
- Zwischen Zahl und Einheit steht ein schmales geschütztes Leerzeichen
  (U+202F). Nicht „aufräumen“.
- 24-Stunden-Zeit in beiden Sprachen.
- Zeitstempel im Transkript immer als `hh:mm:ss`.
- Im Front-Matter des Exports stehen maschinenlesbare Werte (ISO-Datum,
  Anteil als Bruch), nicht formatierte.

## Barrierefreiheit in Texten

- Linktext sagt, wohin der Link führt. Nie „hier klicken“.
- Der zugängliche Name enthält die sichtbare Beschriftung.
- Steuerelemente nur mit Symbol brauchen einen zugänglichen Namen.
- Jeder Status hat ein Wort, nie nur eine Farbe oder einen Punkt.
- Keine Verweise auf Positionen („der Kasten rechts“).
- Fachbegriffe beim ersten Auftreten erklären.

## Beispieldaten

Erfundene Namen mit Umlauten und Sonderzeichen, etwa „Søren Kühn“ oder
„Łucja Wiśniewska“. Nie echte Personen, auch nicht in Tests, Screenshots oder
Commit-Nachrichten. Kein Lorem ipsum.

## Glossar

Ein Begriff pro Konzept. Neue Begriffe hier eintragen, bevor sie in der App
auftauchen.

| Deutsch | Englisch | Bedeutung |
|---|---|---|
| Wortlaut | Wortlaut | Name der App, in allen Sprachen gleich, wird nicht übersetzt |
| Transkript | transcript | das Ergebnis: Text mit Personen und Zeitstempeln |
| Transkription | transcription | der Vorgang, der aus einer Aufnahme Text macht; Verb „transkribieren“ |
| Erkannter Text | recognised text | der Text direkt nach der Transkription, noch ohne Personen |
| Aufnahme | recording | die Audio- oder Videodatei, die transkribiert wird |
| Tonspur | audio track | die Audiospur in einer Aufnahme |
| Person | speaker | eine erkannte sprechende Person („Person 1“) |
| Sprechende | speakers | alle Personen eines Transkripts |
| Redebeitrag | turn | was eine Person sagt, bis jemand anderes spricht; im Transkript ein Absatz mit Zeitmarke. Nicht „Beitrag“ |
| Sprechertrennung | speaker separation | erkennt, welche Person wann spricht (auch Name des Modells) |
| Rolle | role | Moderation, Teilnehmende Person, Beobachtung; im Export als Kennung `moderator`, `participant`, `observer` |
| Keine Angabe | not specified | Person ohne Rolle |
| Hörprobe | voice sample | ein paar Sekunden einer Person, um sie zu erkennen |
| Person zuweisen | assign speaker | einen Redebeitrag oder markierten Text einer anderen Person geben; ändert nur diese Stelle, anders als Umbenennen |
| Person davor / danach zuweisen | assign to previous / next speaker | dasselbe ohne Menü: Text geht an die nächste andere Person in dieser Richtung |
| Neue Person | new speaker | Eintrag im Menü „Person zuweisen“: legt „Person n“ an |
| Redeanteil | talk share | Anteil der Redezeit einer Person an der Aufnahme |
| Moderation | moderator | wer das Interview führt |
| Teilnehmende Person | participant | wer interviewt wird |
| Beobachtung | observer | wer zuhört, ohne zu führen |
| Studie | study | Projekt, zu dem Interviews gehören |
| Interview | interview | Abschnitt mit Studie, ID, Moderation und Aufnahmedatum |
| ID der teilnehmenden Person | participant ID | Kürzel statt Name, z. B. „P07“ |
| Aufnahmedatum | recording date | Tag der Aufnahme, vorbelegt aus der Datei |
| Einrichtung | setup | was beim ersten Start passiert: Modelle laden, Eingabesprachen wählen |
| Fassung | version | der Stand eines Transkripts, z. B. „Fassung aus der Datei“ bei einem Konflikt |
| Neues Transkript | new transcript | Menü und Seitenleiste: Startseite, dort Datei, mehrere Dateien oder Link wählen |
| Öffnen | open | Menü „Datei“: Aufnahme oder Transkript öffnen |
| Schließen | close | Menü „Datei“: das offene Transkript schließen und aus der Seitenleiste nehmen; die Datei bleibt. Für das Fenster immer „Fenster schließen“ |
| Profil | profile | gespeicherte Sammlung von Optionen; „Standard“ ist vorinstalliert und nicht löschbar |
| geändert | changed | Markierung: Wert weicht für diese Aufnahme vom Profil ab |
| Glossar | glossary | Fachbegriffe, die die Erkennung verbessern |
| Ersetzung | replacement | Regel „falsch → richtig“ im Profil; gilt nach jeder Transkription; beim Überarbeiten mit „Für Profil … merken“ |
| Wörtlich | verbatim | Modus: Füllwörter bleiben im Transkript |
| Geglättet | smoothed | Modus: Füllwörter werden beim Speichern entfernt |
| Füllwort | filler word | „äh“, „ähm“, „uh“, „um“ und Ähnliches |
| Weitere Optionen | more options | aufklappbarer Bereich vor dem Transkribieren |
| Darstellung | appearance / view | Bereich der Einstellungen (Farbschema, Sprache, Schrift, Zoom) und Menü für die Ansicht des Transkripts |
| Farbschema | colour scheme | System, Hell oder Dunkel |
| Weitere Aktionen | more actions | Button „…“ in der Leiste des Editors mit seltenen Aktionen |
| Details | details | Seitenleiste im Editor: Titel, Aufnahme, Interview, Personen; Menü „Details einblenden“ |
| Formatiert | formatted | Ansicht des Texts im Editor mit Formatierung |
| Quelltext | source | Ansicht des Texts als Markdown, ohne Front-Matter; Menü „Quelltext anzeigen“ |
| Wiedergabe | playback | Anhören der Aufnahme ab einem Zeitstempel; Menü „Wiedergabe“ |
| Tempo | speed | Geschwindigkeit der Wiedergabe, 0,75- bis 2-fach; Menü „Schneller“, „Langsamer“, „Normales Tempo“ |
| Untertitel | subtitles | Export als SRT oder WebVTT |
| Stapel | batch | mehrere Aufnahmen nacheinander mit einem Profil transkribieren |
| Link | link | Webadresse eines Videos; die App lädt nur die Tonspur (#19) |
| senden | send | ein Transkript als neue Seite nach Notion oder Confluence geben (#75–#77); „Exportieren“ bleibt bei Dateien |
| Verbindung | connection | ein Notion-Workspace oder eine Confluence-Site mit Token, auch mehrere nebeneinander, z. B. „Kunde 1“; Bereich „Verbindungen“ der Einstellungen |
| Ziel | target | Notion-Datenbank oder Confluence-Space in einer Verbindung, in die Transkripte gehen; im Dialog „Senden an …“ gewählt |
| Space | space | Bereich in Confluence; bleibt in beiden Sprachen „Space“ |
| Site | site | eine Confluence-Installation unter einer Adresse (Cloud oder Data Center) |
| API-Token, Zugriffstoken | API token, access token | Token von Confluence Cloud bzw. persönliches Zugriffstoken von Data Center |
| Token | token | geheimer Schlüssel für eine Verbindung; liegt im Schlüsselbund, nie in den Einstellungen |
| Integration | integration | Notions Name für den Zugang einer App; ihr Token kommt in die Verbindung |
| Zuordnung | mapping | welche Angabe aus dem Front-Matter in welche Spalte der Notion-Datenbank geht |
| yt-dlp | yt-dlp | Programm, das die Tonspur eines Links lädt; Name bleibt in beiden Sprachen |
| Tonspur behalten | keep the audio | geladene Tonspur eines Links neben dem Transkript speichern |
| Zoom | zoom | Größe des Transkripttexts im Editor, 80 bis 200 % |
| Lesehilfen | reading aids | unsichere Stellen und Pausen im Text |
| Unsichere Stelle | uncertain word | Wort, bei dem die Erkennung unsicher war, im Text `==Wort==` |
| Überarbeiten | review | unsichere Stellen der Reihe nach durchgehen: Wort behalten, korrigieren oder überspringen; Menü „Unsichere Stellen überarbeiten“ |
| Wort behalten | keep word | beim Überarbeiten: das Wort ist richtig, die Markierung geht |
| Pause | pause | Stille ab einer Schwelle, im Text `[Pause 6 s]` |
| Suchen | find | Suchleiste im Editor (⌘F), Menü „Bearbeiten › Suchen“ |
| Treffer | match | eine Stelle, die zur Suche passt; „3 von 12“ |
| Ersetzen | replace | Treffer der Suche durch anderen Text ersetzen; nicht verwechseln mit „Ersetzung“ (Regel im Profil) |
| Clip | clip | markierte Stelle der Aufnahme als eigene Datei, Audio (M4A) oder Video (MP4); Menü „Clip speichern …“ |
| Zitat | quote | markierte Stelle mit Person, Zeitstempel und Studie in der Zwischenablage; Menü „Als Zitat kopieren“, „Als pseudonymisiertes Zitat kopieren“ |
| Notiz | note | Arbeitsnotiz beim Überarbeiten, im Text `<!-- … -->`; Menü „Notiz hinzufügen …“. Nicht „Kommentar“ |
| Marke | mark | feste Anmerkung zum Gesagten in eckigen Klammern: `[lacht]`, `[seufzt]`, `[hustet]`, `[Geräusch]`, `[unverständlich]`, `[überlappend]`, `[anonymisiert]`; englisch `[laughs]`, `[sighs]`, `[coughs]`, `[noise]`, `[inaudible]`, `[crosstalk]`, `[redacted]`. In der Sprache der Oberfläche, nie nachträglich übersetzt |
| Vorschlag | suggestion | ein Name, den die App im Interview gefunden hat; „Übernehmen“ trägt ihn ein |
| Pseudonymisierte Fassung | pseudonymised version | eigene Datei ohne Namen neben dem Transkript; das Transkript selbst behält sie. Nicht „Kopie“ |
| Platzhalter | placeholder | was statt eines Namens in der pseudonymisierten Fassung steht, z. B. „[Organisation]“ |
| Fundstelle | finding, place | eine Stelle im Text, an der ein Name oder Begriff steht |
| Namenserkennung | name recognition | optionales Modell, das Personen, Firmen und Orte findet |
| Eigener Begriff | your term | ein Begriff, den du selbst zum Ersetzen angibst |
| Modell | model | die Modelle, die Wortlaut lädt: Spracherkennung (z. B. large-v3-turbo), Sprechertrennung, Namenserkennung |
| Werkzeug | tool | ein Programm, das Wortlaut nachlädt, etwa yt-dlp. Kein Modell |
| Komponente | component | was Wortlaut nachlädt: Modelle und Werkzeuge; die Seite „Komponenten“ in den Einstellungen. Nicht „Modelle“ als Seitenname (#85) |
| Eingabesprache | input language | die Sprache, die in der Aufnahme gesprochen wird |
| Erkannte Sprache | detected language | die Eingabesprache, die die App selbst bestimmt hat |
| Automatisch erkennen | detect automatically | die App bestimmt die Eingabesprache aus Stichproben der Aufnahme |
| Gemischte Sprachen | mixed languages | Option: jede Person bekommt ihre Eingabesprache, und die App erkennt Wechsel über die Zeit (ganzes Interview, einzelne Stellen) |
| Stelle neu transkribieren | transcribe passage again | Editor: die Redebeiträge an der Schreibmarke oder in der Auswahl in einer gewählten Sprache erneut transkribieren |
| Transkript importieren | import transcript | ein Transkript aus Google Meet, Zoom, Teams oder Text ins Wortlaut-Format bringen |
| Text einfügen | paste text | ein Transkript als Text auf der Startseite einfügen |
| Neu transkribieren | transcribe again | nach dem Ändern der Sprache einer Person nur ihre Teile erneut transkribieren |
| Sprache der Oberfläche | interface language | die Sprache der App selbst; Standard „System“, unter Darstellung wählbar |
| Update | update | eine neue Version von Wortlaut, die die App selbst lädt und installiert |
| Nach Updates suchen | check for updates | bei GitHub nach einer neuen Version fragen; beim Start oder mit „Jetzt suchen“ |
| Updates automatisch installieren | install updates automatically | im Hintergrund laden, beim Beenden installieren |
| Neuerungen | what’s new | die Release-Notes einer Version auf GitHub |
