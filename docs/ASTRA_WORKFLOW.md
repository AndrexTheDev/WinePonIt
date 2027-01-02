# ChatGPT-Astra-Workflow — externer Review per Copy-Paste

_Systematischer Workflow, um einen zweiten Reviewer (ChatGPT „Astra") in die
Weiterentwicklung von WinePonIt einzubinden — ohne API, ohne Datei-Uploads:
der **Agent** formuliert jede Anfrage, der **User** kopiert sie in ChatGPT und
kopiert die Antwort hier in den Chat zurück, der **Agent** setzt sie um und
verifiziert sie._

Der erste Anwendungsfall sind die 3D-Assets (Sound-System-Kabinette,
Treiber, Stacks) aus `tools/blender/`. Der Workflow ist aber generisch:
jede größere Gestaltungs- oder Technikfrage kann dieselbe Schleife nehmen.

---

## 1. Rollen

| Rolle | Wer | Aufgabe | Darf nicht |
|---|---|---|---|
| **Umsetzer / Verifizierer** | Agent (dieser Chat) | Fakten messen, Anfrage formulieren, Antwort in konkrete Änderungen übersetzen, im Sandbox rendern/prüfen, CI/PR fahren, Ergebnis zurückspielen | ungeprüfte Zahlen übernehmen; Dinge ändern, die der Reviewer nicht gesehen hat |
| **Kritiker / Spezifizierer** | ChatGPT Astra | bewerten, priorisieren, konkrete Parameter/Profile/Formeln liefern, Annahmen markieren | Code-Dateien schreiben (nur Zahlen, Profile, kurze Schnipsel); neue Abhängigkeiten vorschlagen |
| **Brücke** | User | Prompt kopieren → Antwort kopieren → im Chat einfügen; entscheidet, was umgesetzt wird | — |

**Grundsatz:** ChatGPT sieht **keine Bilder und keine Dateien**. Alles, was es
beurteilen soll, muss als Text in der Anfrage stehen — Zahlen aus dem Repo
(gemessen, nicht geschätzt) und eine ehrliche Beschreibung des sichtbaren
Eindrucks. Der Agent ist die einzige Quelle für Messwerte.

---

## 2. Der Loop (7 Schritte)

```
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 1  FAKTEN MESSEN      python3 tools/blender/asset_audit.py          │  Agent
  │ 2  ANFRAGE BAUEEN     python3 tools/blender/astra_prompt.py 01      │  Agent
  │ 3  COPY → ASTRA       Prompt in ChatGPT einfügen, Antwort kopieren │  User
  │ 4  ANTWORT ZURÜCK     Antwort hier in den Chat einfügen            │  User
  │ 5  EXTRAHIEREN        Scorecard/Parameter/Profile → Umsetzungsplan │  Agent
  │ 6  UMSETZEN + MESSEN  cabgen.py/glib.py patchen → check_assets →    │  Agent
  │                       softrender-Previews → CI/PR                   │
  │ 7  FEEDBACK RUNDE     Prompt 99 mit Änderungen + Messwerten        │  Agent → User → Astra
  └─────────────────────────────────────────────────────────────────────┘
```

### Schritt 1 — Fakten messen (Agent)

```bash
python3 tools/blender/asset_audit.py            # vollständiger Ist-Block
python3 tools/blender/asset_audit.py --short    # nur Kopf + harte Grenzen
python3 tools/blender/asset_audit.py --prompt   # + Palette + glib-API (für Runde 01/02)
```

Der Block enthält: Zählung (26 Kinds, 35 Schemes, 104 Treiber-GLBs, 15 Stacks,
910 Kabinett-GLBs), Größen, Dreiecks-Min/Median/Max (Budget 4000), harte
Grenzen, exakte Tris-Kosten aller Hardware-Helfer, alle 20 Treiber-Basistypen
mit Teilen und Parametern, Flags je Kind (inkl. toter Flags), Layouts, Finishes,
Stack-Höhen — und mit `--prompt` Palette C (53 Farben als Hex) + die API von
`glib.py`/`cabgen.py`. Alles gemessen, nichts behauptet.

### Schritt 2 — Anfrage bauen (Agent)

```bash
python3 tools/blender/astra_prompt.py 01                 # auf stdout
python3 tools/blender/astra_prompt.py 01 --out /tmp/p.md # in Datei
python3 tools/blender/astra_prompt.py --list             # Bibliothek
```

Jeder Prompt ist **selbstständig**: Rolle + Projekt-Fakten + Aufgabe +
harte Grenzen + Antwortformat. Länge ca. 14–17 k Zeichen (≈ 4–5 k Token) —
passt bequem in einen Chat-Prompt und bleibt kopierbar.

### Schritt 3 — Copy → Astra (User)

1. Prompt-Text aus meiner Nachricht kopieren (oder aus `docs/astra/prompt_01.md`).
2. In ChatGPT Astra einfügen, abschicken. **Nur reiner Text**, keine Dateien.
3. Antwort vollständig kopieren (Strg+A im Antwortbereich → Strg+C).
   Wenn die Antwort abgeschnitten wirkt: in ChatGPT „bitte Teil 2 der Tabelle" schreiben.

### Schritt 4 — Antwort zurück (User)

Antwort hier in den Chat einfügen. Ein kurzer Satz „Antwort Runde 1:" genügt.
Auch halbe Antworten sind brauchbar — ich sagt mir, was fehlt.

### Schritt 5 — Extrahieren (Agent)

Aus der Antwort wird ein **Umsetzungsplan** mit festen Feldern:

| Feld | Inhalt |
|---|---|
| `ID` | `A1-01` (Runde 01, Empfehlung 01) |
| `Ziel` | Datei + Funktion, z. B. `cabgen.py:build_driver` |
| `Änderung` | konkrete Zahlen, Profile, Formeln aus der Antwort |
| `Wirkung` | erwartetes Dreiecks-Delta, visueller Effekt |
| `Status` | übernommen / abgewandelt (warum) / verworfen (warum) |

Nicht blind übernehmen: jede Empfehlung wird gegen die harten Grenzen und den
Code geprüft (z. B. „segs 32" kostet mehr Tris als der Reviewer angegeben hat).

### Schritt 6 — Umsetzen + messen (Agent)

1. Patch in `tools/blender/cabgen.py` / `glib.py` (kleine, isolierte Änderungen).
2. `python3 tools/blender/check_assets.py` — schnelle Gates (4 s, kein Blender):
   baut alle 910 Kabinett-Paare + 104 Treiber, prüft Budget/Determinismus/Farben/Manifest.
3. `python3 tools/blender/preview_assets.py --out docs/models` — 145 PNGs in ~21 s
   (softrender, numpy) → visueller Vorher/Nachher-Vergleich.
4. `npm run build` (nur wenn App-Code berührt ist).
5. CI-Lauf `build-assets.yml` (Blender baut die echten GLBs + `ci_report.py`),
   dann Commit/Push, PR.

### Schritt 7 — Feedback (Agent → User → Astra)

Prompt `99` schließt die Schleife: Änderungen, gemessene Werte, offene Punkte.
Astra prüft Abweichungen und schlägt die nächsten 3 Schritte vor.

---

## 3. Prompt-Bibliothek (`tools/blender/astra_prompt.py`)

| ID | Titel | Wann |
|---|---|---|
| `01` | Asset-Kritik + priorisierte Roadmap | **erste Runde** — Scorecard, Top-10-Maßnahmen, Reihenfolge |
| `02` | Runde Tieftöner neu aufbauen | Kegelprofil, Surround, Dustcap, Korb, segs je Größe |
| `03` | Hörner / Konushörner / Skelettrahmen | Wandprofil, Mundlippe, Phase Plug, Rippen, air_top |
| `04` | Hardware-Proportionen + Dreiecks-Budget | Eckengröße als Formel, vereinfachte Ecke, Flag-Mix |
| `05` | Lesbarkeit dunkler Kabinette | Palette/Emissive/Material-Finishes im Club-Licht |
| `06` | Freie Frage | `--question "..."` |
| `99` | Feedback-Runde | `--round 1 --changes "..." --measured "..."` |

Snapshots der Prompts 01–05 liegen in `docs/astra/` (aus dem Generator
erzeugt; bei Änderungen neu generieren).

---

## 4. Antwort-Protokoll (was ich mit der Antwort mache)

- Die Antwort wird wörtlich im Chat archviert; die übernommenen Punkte landen
  als Tabelle im Runden-Log (`tools/RESEARCH.md`, Abschnitt `v21 — …`).
- Jeder übernommene Punkt bekommt eine Zeile im Umsetzungsplan und eine
  Zeile im Commit („Astra A1-03: driver18 segs 18→24, tris 1316→1712").
- Verworfenes wird mit Grund notiert (Grenze, Messwiderspruch, Geschmack).
- Wenn die Antwort unbrauchbar ist (keine Zahlen, zu allgemein): Prompt 99
  mit einer gezielten Nachfrage.

**Typische Fehlerquellen in Antworten und der Umgang damit:**

| Fehler | Erkennung | Reaktion |
|---|---|---|
| erfundene Tri-Zahlen | Nachrechnen mit `check_assets.py` / Kostensätzen | Zahl korrigieren, im Log vermerken |
| Vorschlag sprengt 4000-Tris-Budget | `check_assets.py` FAIL | Formel skalieren (segs, Rippen) |
| schlägt Texturen/Materialien/Booleans vor | Verstoß gegen Grenzen | auf konforme Variante umschreiben |
| beschreibt Details, als hätte er die PNGs gesehen | Formulierungen wie „man sieht deutlich…" | auf die Textbeschreibung zurückführen |
| Antwort abgeschnitten | Tabelle endet mitten in der Zeile | Teil 2 nachfragen |

---

## 5. Qualitätskriterien + Scorecard für die Assets

Der Reviewer bewertet in Runde 01 sieben Kriterien mit 1–5; der Agent misst
dieselben Kriterien mit harten Werten, damit Fortschritt vergleichbar ist:

| Kriterium | Was der Reviewer sieht | Messbarer Anker im Repo |
|---|---|---|
| Silhouette / Fernlesbarkeit | erkennt man Kabinett-Typ + Stack-Ebene auf 5 m? | Stack-Höhen, `docs/models/stack_*.png` |
| Formensprache / Detailtreue | Kegel, Hörner, Ports, Hardware glaubwürdig? | `DRIVERS`-Parameter, Profilpunkte |
| Farb-Blocking & Kontrast | Rasta/Amber/Schwarz lesbar, dunkle Schemata nicht schwarz? | Finishes, `glow`-Schemes, Emissive-Werte |
| Hardware-Proportionen | Ecken/Griffe/Schalter passend zur Größe? | `size=0.115` fix vs. `w/h` je Kind |
| Facettierung / Rundheit | sieht man Ecken der Zylinder? | `segs` 12–20, Tris je Treiber |
| Konsistenz über Kinds/Schemes | gleiche Regeln überall? | Flag-Verteilung, 23 Layouts, 35 Schemes |
| Budget-Effizienz | — | Tris min/median/max, `bytes` je GLB, Eck-Anteil |

**Harte Gates (müssen immer grün sein):**

- jedes Kabinett-GLB ≤ 4000 Tris (CI + `check_assets.py`)
- `check_assets.py`: 910 Paare + 104 Treiber bauen, deterministisch, Farben aus C
- `ci_report.py`: RESULT OK, 145 Preview-PNGs, Manifest konsistent
- `npm run build` grün; keine Konsolenfehler in der Playwright-Regression
  (sobald Playwright-Setup wieder steht)
- `docs/models/*.png` neu gerendert → Vorher/Nachher-Sichtprüfung

**Weicher Zielkorridor pro Runde:** max. +15 % Tris auf dem betroffenen Asset,
keine neue Abhängigkeit, keine neue Datei im GLB-Output.

---

## 6. Leitplanken für den Copy-Paste-Kanal

- **Antworten kompakt halten:** Das Antwortformat ist Teil des Prompts
  (Tabellen, feste Abschnitte A–D, Zeilenlimits). Riesige Antworten werden
  abgeschnitten und sind schlecht zu kopieren.
- **Zahlen statt Adjektive:** jeder Prompt fordert konkrete Werte
  (Profile, Formeln, Tris-Deltas).
- **Keine Bilder:** Der Reviewer bekommt eine Textbeschreibung der Previews;
  der Agent beschreibt bewusst ehrlich (auch was schlecht aussieht).
- **Keine Geheimnisse in den Prompt:** der Faktenblock enthält nur Repo-Zahlen,
  keine Pfade außer `tools/blender/…`, keine Zugangsdaten.
- **Nichts automatisch einbauen:** jeder Vorschlag läuft durch Messung und
  Sichtprüfung, bevor er in `main` landet.

---

## 7. Start: erste Runde auslösen

1. Ich erzeuge mit `python3 tools/blender/astra_prompt.py 01 --out docs/astra/prompt_01.md`
   den fertigen Prompt.
2. **Du** kopierst den Text in ChatGPT Astra, schickst ihm ab, kopierst die
   Antwort und fügst sie hier im Chat ein.
3. Ich baue den Umsetzungsplan (Schritt 5), setze Runde 02 (Tieftöner) um,
   messe, rendere die Previews, lasse CI laufen.
4. Du bekommst Prompt `99` (oder direkt `02`) für die nächste Schleife.

Alternativ: für eine schnelle, eng gefasste Frage nimm Prompt `06` mit
`--question "…"` — dieselbe Schleife, nur ein Abschnitt.

---

## 8. Log-Template (für `tools/RESEARCH.md` je Runde)

```markdown
## v22 — Astra-Runde NN: <Thema>

**Anlass:** Antwort von ChatGPT Astra auf Prompt NN (Kernpunkte: …)

| ID | Vorschlag (Astra) | Übernahme | Änderung im Code | Messwert vorher → nachher |
|---|---|---|---|---|
| A02-01 | … | ja/abgewandelt/nein | `cabgen.py:build_driver` … | driver18 1316 → 1712 Tris |

**Verifikation:** `check_assets.py` OK; `preview_assets.py` 145 PNGs neu;
CI-Lauf `<id>` success; `npm run build` grün.
**Verworfen:** …
```
