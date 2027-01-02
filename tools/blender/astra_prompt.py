"""Print ready-to-copy prompts for the external reviewer (ChatGPT Astra).

The bridge is manual: the app author (agent) formats a prompt here, the user
pastes it into ChatGPT, copies the answer back into the chat, and the agent
turns it into concrete code changes.  Every prompt is self-contained: it
embeds the measured fact block from tools/blender/asset_audit.py so the
reviewer never has to guess about trip counts, budgets or conventions.

    python3 tools/blender/astra_prompt.py --list
    python3 tools/blender/astra_prompt.py 01
    python3 tools/blender/astra_prompt.py 01 --out /tmp/p01.md
    python3 tools/blender/astra_prompt.py 06 --question "Wie soll ..."

Prompt ids (see docs/ASTRA_WORKFLOW.md):
    01  asset critique + prioritised roadmap      (first round)
    02  round woofer geometry redesign
    03  horn / conehorn / skeleton rework
    04  hardware scaling + tri budget
    05  readability in dark club lighting
    06  free question (placeholder)
    99  feedback template (close the loop after implementation)
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import asset_audit  # noqa: E402

ROLE = """Du bist ein Senior Technical Artist und 3D-Hardware-Designer fuer Lautsprecher-Sound-Systeme (Dancehall / Reggae / Club-PA). Du beratest mich per Chat. Du hast KEINEN Zugriff auf das Repository und siehst keine Bilder — alle Fakten, die du brauchst, stehen in dieser Nachricht. Antworte auf Deutsch, kompakt, direkt umsetzbar. Triff Annahmen selbst und markiere sie mit [ANNAHME]; stelle keine Rueckfragen."""

GROUND_RULES = """## GRENZEN (hart, nicht verhandelbar)
- Geometrie entsteht in reinem Python (tools/blender/cabgen.py + glib.py). Es gibt keine Texturen, keine UVs, keine Modifier, keine Booleans, keine Zufallszahlen. Jede Flaeche hat EINE flache Vertex-Farbe (RGBA-Tupel aus Palette C).
- GLB-Materialien: genau 2 — `body` (Principled BSDF, Vertex-Color-Layer `Col`) und `glow` (emissiv). Kein weiteres Material, keine Maps.
- Jedes Kabinett-GLB muss <= 4000 Dreiecke bleiben (CI bricht sonst ab). Zielkorridor fuer Aenderungen: +15 % Dreiecke gegenueber dem genannten Ist-Wert, sofern nicht anders angegeben.
- Koordinaten (Blender): X links/rechts zentriert, Baffle-Front bei y = 0, Koerper nach +Y, Z hoch ab 0. Treiber lokales System: +Z aus der Baffle heraus, z = 0 Montageebene.
- Bausteine, die es gibt: box / box_c / wedge (12 Tris), revolve(profile[(r,z)..], segs) (Kosten = 2*segs*Profilkanten), cylinder_z / annulus_z (8*segs Tris), torus_z (2*segs_major*segs_minor), sphere_cap_z (Dome), ring_quads / frustum_quads (8 Tris), poly_prism, tube, quad, tri. Solid hat .merge/.transformed/.tri_count()/.bounds().
- Du lieferst Zahlen, Profile (r,z-Listen), Formeln und kleine Code-Schnipsel — keine kompletten Datei-Neufassungen, keine neuen Abhaengigkeiten, keine Bilder.
- Wenn eine Idee gegen eine harte Grenze verstoesst, sage es und schlage eine konforme Variante vor."""


def _run(cmd):
    return subprocess.run(cmd, cwd=os.path.dirname(os.path.dirname(HERE)), capture_output=True, text=True).stdout.strip()


def _head(mode='prompt'):
    rev = _run(['git', 'rev-parse', '--short', 'HEAD'])
    return ('## PROJEKT-FAKTEN (gemessen aus dem Repo, Commit %s)\n\n' % rev) + '\n'.join(asset_audit.digest(mode))


def _fmt(blocks):
    return '\n\n'.join(b.strip('\n') for b in blocks if b) + '\n'


# ---------------------------------------------------------------------------
# Prompt bodies
# ---------------------------------------------------------------------------

P01_REPORT = """## WAS DER BETRACHTER IM PREVIEW SIEHT (meine Beschreibung der 420x420-PNGs, da du sie nicht sehen kannst)
- sub18 (rasta): gruener Korpus; links eine rote Steuerspalte mit 2 Kippschaltern, kleiner LED-Bar und Speakon-Platte; gelbes Treiberfeld mit dunklem 18"-Kegel (Kegel liest sich wie ein flacher dunkler Teller mit duennem Ring) und goldener Dustcap; graue Kugelecken in allen 4 Ecken (wirken gross im Verhaeltnis); eingelassener Griff rechts; zwei rot/gelbe Kabel als Boegen an der rechten Seite.
- top12 (blacktop): fast schwarzes Kabinett; gelbes Hornfeld oben (flacher goldener Trichter, dunkler Hals), darunter dunkler 10"-Kegel; Ecken grau und sehr gross; ein paar dünne Rasta-Streifen rechts.
- hornbig (horn_r): rotes Gehaeuse; grosse schwarze Hornoeffnung mit dunklem Hals + heller Kugel; Ecken grau; seitlicher Griff.
- scoop (yard_k): schwarzer Korpus, gelbes/amber Treiberfeld mit 18"-Kegel + Goldcap, unten 2x2 schwarze Port-Bucht mit gelben Streben, 2 runde Ports.
- hornrow (comic_g): goldener Korpus, gruener Rahmen um 3 dunkle Hornzellen, graue Ecken dominieren das Bild (82 % aller Tris!).
- tweeter_c (comic_g): goldener Korpus mit gruenem Frontfeld, 3 runde Kapseln mit grauen Ringen und weissen Kugeln; die Kapseln ueberlappen sich sichtbar und ragen ueber die Gehaeusehoehe hinaus.
- pro_top / pro_mid (gl_black): glanzschwarze Saeule mit gestapelten dunklen Hoernern; im flachen Licht kaum Kontur, Details verschwinden; Ecken hellgrau.
- air_top (gl_violet): offener grauer Stahlrahmen mit 3 violetten Konushoernern auf dunklem Spine; wirkt wie ein flaches Regal, die Hoerner sind nur als Ringe mit dunkler Mitte zu erkennen.
- hyperfold (gl_black): schwarzer Sub mit 2 grossen dunklen Hornoeffnungen; Kontrastarm.
- Gesamteindruck: klare Farbblock-Grammatik (Rasta/Amber/Schwarz), aber Rundungen sind grob facettiert (segs 12-20), Kugelecken haben fuer alle Kabinettgroessen dieselbe Groesse 0.115 m, Hardware (Schrauben, Speakon, LED) verschwindet bei Distanz, dunkle Kabinette lesen sich im Neonlicht fast schwarz, grosse Konusflaechen haben wenig Tiefenstaffelung."""

P01_TASK = """## AUFGABE — Runde 1: Kritik + priorisierte Roadmap

Bewerte die 3D-Asset-Qualitaet des Sound-Systems anhand der Fakten oben und der Sichtbeschreibung. Danach liefere eine priorisierte Roadmap, die ich in den naechsten Runden abarbeiten kann.

Bekannte Eigenbefunde (bitte bestaetigen, verwerfen oder ergaenzen — nicht einfach nachbeten):
1. Kugelecken sind mit fester Groesse 0.115 m bei kleinen Kabinetten unproportional (82 % der Tris bei hornrow, 0 % bei tweeter/hornpair/hornbanner).
2. Runde Treiber sind grob facettiert (segs 12-20 fuer Radien 0.13-0.275 m); Konusprofil hat nur 1-2 Rippenstufen.
3. Hoerner sind flache gerade Pyramiden (frustum_quads) mit dunklem Hals + Kugel; keine Trompeten-/Exponentialkontur, keine Lippe, keine Rippen.
4. `pro` (7 Kinds) und `steel_grille` (1 Kind) sind in KINDS deklariert, werden von build_cabinet aber nie gelesen ([DEAD]).
5. Farbe/Flaechen: 3 der 35 Schemes haben ein emissives glow-Mesh (black, ice, gl_black); 26 matte, 8 gloss, 1 steel.
6. `driver_ctx`-Muster, ring_circle_square (256 Tris je runder Oeffnung) und speakon_plate (300 Tris) sind teuer fuer ihre Sichtbarkeit.
7. Nur sub18 hat Kabel; Hardware-Mix ist ueber Kinds inkonsistent.
8. Die App rendert mit ACES-Tonemapping + Bloom + Neonlicht + Nebel; dunkle Schemata (black, gl_black) wirken dadurch fast schwarz.

Liefere:
- Scorecard nach den 7 Kriterien unten (Skala 1-5, je 1 Satz Begruendung).
- Top-10-Massnahmen, gerankt nach Wirkung/Aufwand. Jede Massnahme: betroffene Funktion/Datei, konkrete Parameter oder Formel (Zahlen!), erwartete Dreiecks-Delta, Risiko.
- Explizit: was du NICHT anfassen wuerdest und warum.
- Ein Vorschlag, welche Runde (02-05) in welcher Reihenfolge laufen sollte."""

P01_FORMAT = """## ANTWORTFORMAT (genau so, kompakt, maximal 120 Zeilen, deutsch)

### 1. Scorecard
| Kriterium | Score 1-5 | Begruendung (1 Satz) |
(Zeilen fuer: Silhouette/Fernlesbarkeit, Formensprache/Detailtreue, Farb-Blocking & Kontrast, Hardware-Proportionen, Facettierung/Rundheit, Konsistenz ueber Kinds/Schemes, Budget-Effizienz Tris/Byte)

### 2. Top-10-Massnahmen
| # | Massnahme | Ziel (Funktion) | Konkrete Aenderung (Zahlen/Formel) | Wirkung 1-5 | Aufwand S/M/L | Risiko |

### 3. Nicht anfassen
- ...

### 4. Reihenfolge
- ...

### 5. Annahmen
- [ANNAHME] ..."""

P02 = """## AUFGABE — Runde 2: Runde Tieftoener neu aufbauen (Kegel, Surround, Dustcap, Korb)

Ist-Zustand (build_driver, kind == 'round', spec = r / depth / ears / segs):
- Korb: annulus R*0.92..R*1.04 (z -0.006..0.008), 4 diagonale "ears" als Boxen (ear_len = R*ears*0.75, ear_w = R*ears*0.40, Dicke 0.012) mit je einem 5-seitigen Bolzen R*0.045.
- Surround: torus_z(R*0.93, R*0.085, segs, 5) bei z=+0.012 + Innenlippe annulus R*0.83..0.88.
- Kegel: revolve eines geschlossenen Profils (r,z), 8 Punkte aussen + 2 Punkte Rueckweg; Rippen bei R*0.70 und R*0.55; Hals bei R*0.38, z = -depth+0.024.
- Dustcap: sphere_cap_z(R*0.31, ..., h = cap_r*0.62, segs, 4 Ringe) bei z = -depth+0.030 + Ring annulus R*0.30..0.34.
- Rueckwand: cylinder_z(R*0.40, -depth+0.036, -depth+0.028).

Ziel: Der Treiber soll aus 1-3 m Entfernung wie ein echter PA-Tieftoener lesen — tiefe Kegelmulde mit sichtbarer Kruemmung, praesenter Gummisurround, Dustcap mit Glanzkante, Korb mit Kragen — ohne das Budget zu sprengen.

Pro Treibergroesse (driver10, driver12, driver15, driver18, driver21) liefere:
1. Neues Kegelprofil als Liste (r, z)-Punkte (relativ zu R und depth, also mit R* und depth* ausgedrueckt), geschlossen, orientierbar; erklaere die Kruemmung (z. B. parabelfoermig statt linear).
2. Surround: torus-Parameter (r_major, r_minor, segs_minor) und z-Position.
3. Dustcap: neues sphere_cap-Verhaeltnis (radius, Hoehe, Ringe) und ggf. eine zweite Glanzkante.
4. Korb: neue Ringbreiten, ob die Ears bleiben oder eine andere Form (z. B. 4 Laschen aus Poly-Praemissen) besser ist.
5. segs-Empfehlung je Groesse (Ziel: Facettierung bei 420 px Preview unsichtbar, aber +max. 15 % Tris ggue. driver18 1316 / driver21 1448).
6. Dreiecksrechnung: neue Summe je Treiber (Naeherung ueber 2*segs*Kanten + 8*segs etc.), Vergleich zum Ist-Wert.

Output-Format:
### A. Parameter-Tabelle
| Treiber | segs | Tris neu (geschaetzt) | Delta vs. ist |
### B. Kegelprofile
Fuer jede Groesse ein Codeblock mit `prof_<size> = [(R*..., ...), ...]` (nur die Punktliste, kommentiert).
### C. Surround / Dustcap / Korb
- stichpunktartig, mit Zahlen
### D. Risiken / offene Punkte
- ..."""

P03 = """## AUFGABE — Runde 3: Hoerner, Konushoerner, Skelettrahmen

Ist-Zustand:
- kind 'horn' (horn_sm/md/lg/tweet/sq/cell/fh/mid8/hf, total je 204 Tris): 4 Balken Faceplate (0..0.026 hoch), 4 Bolzen, `frustum_quads` fuer die Schallwaende (mouth mw x mh -> throat mw*throat x mh*throat, Tiefe depth, gerade Linien), Rueckwand `frustum_quads` 1.01x, dunkler Hals (box), Kugel-Bullet im Hals.
- kind 'roundhorn' (horn_round, 356 Tris): annulus-Frontring R*1.02..1.42, Trompeten-Profil mit 5 Punkten, dunkler Hals, Kugel.
- kind 'conehorn' (cone_lf/mf/hf, 896-1104 Tris): Rollrand annulus + torus, Innenkonus mit 8-Punkt-Profil, Aussenschale mit 6-Punkt-Profil, Hals + Kugel + 6 Bolzen.
- air_top nutzt skeleton_frame: Seiten-/Querholme, Rueckenplatte, Montage-Bosse, Basisplatte, 6 Bolzen.

Ziel: Hoerner sollen „teuer“ wirken — exponentiell/konisch geschwungene Waende, Lippe/Rundung am Mund, sichtbare Throat-Konstruktion (Phase Plug), optional 3-4 Versteifungsrippen — und dabei im 4000-Tris-Budget des Gesamtkabinetts bleiben.

Liefere je Horn-Kind:
1. Wandprofil: 3-5 (Breiten-/Hoehen-Skalierung, z)-Stufen statt linear (z. B. 1.00 @ z=0, 0.86 @ -0.15*depth, 0.60 @ -0.45*depth, 0.34 @ -1.0*depth) — als konkrete Zahlen je Horn.
2. Mundlippe: Form + Tris (z. B. ring_quads / 8-seitiges Band) und Farbe (horn_frame vs. horn_inner).
3. Phase Plug: Geometrie (Kegel/Zylinder/Kugel) mit Parametern.
4. Rippen: Anzahl, Position, Tris — lohnt es sich?
5. Kostenrechnung je Horn (Ist -> Neu) und Empfehlung fuer horn_round und conehorn.
6. skeleton_frame: was macht air_top lesbarer (z. B. Rohrprofile statt Boxen, Streben, kleinere Bosse) bei gleichem Budget?

Output-Format:
### A. Parameter je Horn (Tabelle)
| Horn | depth | Stufen (Skalierung @ z) | Lippe | Plug | Rippen | Tris ist -> neu |
### B. Pseudocode / Profil-Punkte
(kleine Codebloecke, direkt nach cabgen-Stil)
### C. skeleton_frame
### D. Risiken"""

P04 = """## AUFGABE — Runde 4: Hardware-Proportionen + Dreiecks-Budget

Ist-Zustand:
- `corner_caps_v2(S,w,h,d,trim,size=0.115,thick=0.018)`: 4 Kugelecken, feste Groesse 0.115 m fuer ALLE Kabinette (auch tweeter 0.78x0.24x0.28 m), 152 Tris je Ecke = 608 Tris. Aufbau je Ecke: dunkle Pentagon-Unterlage + Metall-Pentagon (poly_prism), Seiten- und Deckplatte (Box), 4 Bolzen (je 20 Tris).
- `handle_side` 72 Tris (6 Boxen), `handle_top` 48 Tris, `feet` 128 Tris (4 Pucke, 8-seitig), `speakon_plate` 300 Tris, `knob` 92, `rocker_switch` 36, `bolt` 20, `port_round_v2` 168, `port_braced` 108, `ring_circle_square` 256 je runder Oeffnung.
- 19 von 26 Kinds haben `corners` truthy; 15 side_handles, 7 top_handle, 8 panel_bolts, 3 switches/knobs/stripes, 1 speakon, 1 cables.

Ziel: Hardware soll proportional zur Kabinettgroesse sein (kleine Tops brauchen kleinere, filigranere Ecken; Subs duerfen grosse haben) und die Ecken duerfen nicht mehr 30-82 % des Budgets fressen.

Liefere:
1. Formel fuer `size` in Abhaengigkeit von w/h (z. B. size = clamp(k * min(w,h), min, max)) mit konkretem k, min, max und Begruendung; Tabelle size pro Kind (26 Zeilen, kompakt).
2. Vereinfachtes corner_caps_v2: wie viele Tris pro Ecke sind mit welcher Bauweise moeglich (z. B. 1 Box + 1 Pentagon + 2 Bolzen)? Gib eine Zielzahl und die geaenderte Bauteilliste.
3. Griffe (handle_side/handle_top): Groessenformel relativ zu w/h/d und Tris-Optimierung.
4. Spreizung der Hardware-Flags: welche Kinds sollten welches Flag bekommen (Tabelle: kind -> empfohlene Flags), damit der Mix konsistent wirkt.
5. Budget-Uebersicht: erwartete Tris je Kind nach dem Umbau (Summe + Delta).
6. Was von den DEAD-Flags (`pro`, `steel_grille`) sollte man verdrahten, was streichen?

Output-Format:
### A. Formeln (Codeblock, 5-10 Zeilen Python)
### B. Tabelle kind -> size, flags, Tris-Delta
### C. corner_caps_v2 neu (Bauteilliste + Tris)
### D. Risiken"""

P05 = """## AUFGABE — Runde 5: Lesbarkeit dunkler Kabinette im Club-Licht

Kontext:
- Three.js rendert mit ACES-Tonemapping, Pixel-Ratio bis 2, Bloom (UnrealBloomPass, Staerke ~0.68), Neon-Vibe (Key/Fill/Rim-Farben, Nebel, dunkler Boden) und Schatten.
- `CabinetLibrary._materialForFinish`: matte (roughness 0.58, metalness 0.06, emissiveIntensity 0.32, envMapIntensity 0.5), gloss (0.20 / 0.12 / 0.18 / 1.0 / clearcoat 1.0), steel (0.28 / 0.88 / 0.16 / 1.2).
  Vertex-Farben sind die Basis; emissive wird per onBeforeCompile mit der Vertex-Farbe multipliziert.
- 26 matte, 8 gloss, 1 steel Schemes; nur black/ice/gl_black haben ein emissives glow-Mesh (2 Streifen oben).
- Dunkle Schemata (black, gl_black, mono, horn_r/g mit dunklem Horn) wirken im Preview/Club fast schwarz.

Ziel: Dark cabinets muessen im Club-Licht Kontur und Materialitaet zeigen, ohne zu `glow`-Kitsch zu werden und ohne Texturen.

Liefere:
1. Konkrete Aenderungen an Vertex-Farbwahl/Palette C fuer dunkle Schemata (Hex-Werte, wo im Code: C / SCHEMES / baffle_blocks) — z. B. dunklere aber nicht schwarze Panels, kuehlere/warme Sekundaerfarben, kantenbetonte Metallteile.
2. Material-Empfehlungen je Finish (roughness/metalness/emissiveIntensity/envMapIntensity/clearcoat) mit konkreten Zahlen.
3. Vorschlaege fuer zusaetzliche glow-Elemente (z. B. Ring um den Treiber, Kante am Horn, kleine LED-Punkte) — wo sie sitzen, wie viele Tris, welche Farbe.
4. Wie behaelt man den Rasta-Farbcode (rot/gelb/gruen) bei gleichbleibender Lesbarkeit? Konkrete Kontrastregeln.
5. Was du NICHT tun wuerdest (z. B. alles mit Emissive fluten) und warum.

Output-Format:
### A. Palette-/Scheme-Aenderungen (Tabelle)
### B. Material-Tabelle je Finish
### C. glow-Elemente (Tabelle: kind, Position, Tris, Farbe)
### D. Kontrastregeln / Nicht tun"""

P06 = """## AUFGABE — freie Frage

{QUESTION}

Beantworte die Frage im Kontext der Projekt-Fakten oben. Wenn die Frage offen ist, gib zuerst deine Lesart als [ANNAHME] an, dann die Antwort.

## ANTWORTFORMAT
- Kompakt, deutsch, maximal 80 Zeilen; Tabellen/Codebloecke wo sinnvoll; konkrete Zahlen statt Adjektive."""

P99 = """## AUFGABE — Feedback-Runde (Ergebnis zurueck an den Reviewer)

Ich habe deine Empfehlungen aus Runde {ROUND} umgesetzt. Hier das Ergebnis:

{CHANGES}

{MEASURED}

Bitte:
1. Pruefe, ob die Umsetzung deine Absicht trifft (Abweichungen benennen).
2. Nenne die 3 wirkungsvollsten naechsten Schritte mit konkreten Zahlen.
3. Sag klar, wenn etwas schlechter geworden ist und zurueckgebaut werden sollte.

## ANTWORTFORMAT
### 1. Abgleich (Tabelle: Empfehlung -> umgesetzt? -> ok/abweichend)
### 2. Naechste 3 Schritte
### 3. Zurueckbauen?"""


def prompt_01():
    return _fmt([
        ROLE, _head('full'), P01_REPORT, P01_TASK, GROUND_RULES, P01_FORMAT,
    ])


def prompt_02():
    return _fmt([ROLE, _head(), P02, GROUND_RULES,
                 '## ANTWORTFORMAT\nGenau die Abschnitte A-D aus der Aufgabe, deutsch, max. 110 Zeilen.'])


def prompt_03():
    return _fmt([ROLE, _head(), P03, GROUND_RULES,
                 '## ANTWORTFORMAT\nGenau die Abschnitte A-D aus der Aufgabe, deutsch, max. 110 Zeilen.'])


def prompt_04():
    return _fmt([ROLE, _head(), P04, GROUND_RULES,
                 '## ANTWORTFORMAT\nGenau die Abschnitte A-D aus der Aufgabe, deutsch, max. 120 Zeilen.'])


def prompt_05():
    return _fmt([ROLE, _head(), P05, GROUND_RULES,
                 '## ANTWORTFORMAT\nGenau die Abschnitte A-D aus der Aufgabe, deutsch, max. 110 Zeilen.'])


def prompt_06(question):
    q = question or '<< hier deine Frage einfuegen >>'
    return _fmt([ROLE, _head(), P06.replace('{QUESTION}', q), GROUND_RULES])


def prompt_99(round_id, changes, measured):
    body = P99.replace('{ROUND}', round_id or '1')
    body = body.replace('{CHANGES}', changes or '<< was wurde geaendert (Stichpunkte) >>')
    body = body.replace('{MEASURED}', measured or '<< Messwerte: asset_audit / ci_report / Preview-Verhalten >>')
    return _fmt([ROLE, _head(), body, GROUND_RULES])


PROMPTS = [
    ('01', 'Asset-Kritik + priorisierte Roadmap (erste Runde)', lambda a: prompt_01()),
    ('02', 'Runde Tieftoener neu aufbauen (Kegel/Surround/Cap/Korb)', lambda a: prompt_02()),
    ('03', 'Hoerner / Konushoerner / Skelettrahmen', lambda a: prompt_03()),
    ('04', 'Hardware-Proportionen + Dreiecks-Budget', lambda a: prompt_04()),
    ('05', 'Lesbarkeit dunkler Kabinette im Club-Licht', lambda a: prompt_05()),
    ('06', 'Freie Frage (--question "...")', lambda a: prompt_06(a.get('question'))),
    ('99', 'Feedback-Runde (--round 1 --changes "..." --measured "...")', lambda a: prompt_99(
        a.get('round'), a.get('changes'), a.get('measured'))),
]


def main():
    argv = sys.argv[1:]
    if not argv or argv[0] in ('-h', '--help', '--list'):
        print(__doc__.strip())
        print('\nVerfuegbare Prompts:')
        for pid, title, _ in PROMPTS:
            print('  %-2s  %s' % (pid, title))
        return
    pid = argv[0]
    args = {}
    i = 1
    while i < len(argv):
        a = argv[i]
        if a == '--out' and i + 1 < len(argv):
            args['out'] = argv[i + 1]
            i += 2
        elif a.startswith('--') and i + 1 < len(argv):
            args[a[2:]] = argv[i + 1]
            i += 2
        else:
            i += 1
    match = [fn for (p, _t, fn) in PROMPTS if p == pid]
    if not match:
        print('unbekannter Prompt: %s (siehe --list)' % pid, file=sys.stderr)
        sys.exit(2)
    text = match[0](args)
    if 'out' in args:
        with open(args['out'], 'w') as fh:
            fh.write(text)
        print('geschrieben: %s (%d Zeilen, %d Zeichen)' % (args['out'], text.count('\n'), len(text)))
    else:
        sys.stdout.write(text)


if __name__ == '__main__':
    main()
