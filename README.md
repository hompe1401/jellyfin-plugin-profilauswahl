# Jellyfin-Plugin „Profilauswahl“

Netflix-ähnliche Profilauswahl für Jellyfin:
**einmal mit einem Haushalts-Konto anmelden → „Wer schaut gerade?“ → Profil antippen → fertig.**

Jedes Profil ist weiterhin ein ganz normaler Jellyfin-Benutzer mit eigenem Verlauf („Weiterschauen“), eigenen Favoriten, Einstellungen und Rechten (z. B. Kinderprofil mit Altersfreigabe). Man braucht die Passwörter der Profile nur nicht mehr einzutippen.

## So funktioniert's

```
Browser ──► /Profilauswahl ──► Login mit Haushalts-Konto (einmalig, bleibt gespeichert)
                 │
                 ▼
          „Wer schaut gerade?“  [Alex] [Partner] [Kinder 🔒]
                 │  Klick (ggf. PIN)
                 ▼
     Plugin prüft: Gehört das Profil zu diesem Haushalt? PIN korrekt?
                 │  ja
                 ▼
     Jellyfin erzeugt eine Sitzung für den Profil-Benutzer (ohne Passwort)
                 │
                 ▼
     Weiterleitung in die normale Jellyfin-Oberfläche, angemeldet als Profil
```

In der Jellyfin-Oberfläche erscheint oben rechts ein Knopf **„Profil wechseln“** (Symbol mit zwei Personen). Er führt zurück zur Auswahl, ohne erneute Anmeldung.

## Installation

### Variante A: über die Jellyfin-Oberfläche (empfohlen, mit Update-Hinweisen)

1. **Dashboard → Plugins → Repositories** (in älteren Versionen: *Plugins → Kataloge → Zahnrad*) → **+**
2. Name: `Profilauswahl`, URL:
   ```
   https://raw.githubusercontent.com/hompe1401/jellyfin-plugin-profilauswahl/main/manifest.json
   ```
3. **Plugins → Katalog → Profilauswahl → Installieren**
4. Jellyfin neu starten.

Jellyfin wählt automatisch den passenden Build (10.11 oder 12.x). Neue Versionen erscheinen dort als Update.

> Das funktioniert nur, wenn das GitHub-Repository **öffentlich** ist. Aus einem privaten Repo kann der Jellyfin-Server nichts herunterladen.

### Variante B: von Hand

1. ZIP für deine Jellyfin-Version nehmen:
   - bei GitHub unter **Releases** herunterladen, oder
   - selbst bauen: `.\build.ps1` → `dist\Profilauswahl_<Version>_jellyfin-10.11.zip` (Jellyfin 12.x: `.\build.ps1 -Jellyfin 12.4.0`, braucht das .NET 10 SDK)
2. Im Plugin-Ordner des Servers einen Ordner `Profilauswahl` anlegen und den **Inhalt** des ZIPs (`Jellyfin.Plugin.Profilauswahl.dll`, `meta.json`) hineinkopieren:
   - Docker: `/config/plugins/` (also das gemountete Config-Verzeichnis)
   - Linux (Paket): `/var/lib/jellyfin/plugins/`
   - Windows: `%ProgramData%\Jellyfin\Server\plugins\`
3. Jellyfin neu starten.

Danach: **Dashboard → Plugins → Profilauswahl** öffnen.

## Einrichtung

1. Einen neuen Benutzer als **Haushalts-Konto** anlegen, z. B. `Familie`, mit gutem Passwort.
   Empfehlung: diesem Benutzer **keinen Bibliothekszugriff** geben. Er dient nur zum Einloggen.
2. Im Plugin **„+ Haushalt hinzufügen“** klicken:
   - *Haushalts-Konto*: `Familie`
   - *Profile*: Haken bei allen Benutzern, die man ohne Passwort auswählen darf
   - *PIN* (optional): z. B. für dein Admin-Profil, damit niemand anderes darüber Einstellungen ändern kann
3. **Speichern**, dann die Weboberfläche mit **Strg+F5** neu laden.
4. `http://DEIN-SERVER:8096/Profilauswahl` aufrufen (gern als Lesezeichen/Startseite) und mit `Familie` anmelden.

Später ein drittes Profil? Einfach einen weiteren Jellyfin-Benutzer anlegen und im Plugin den Haken setzen.

## Sicherheit

- Nur wer das **Haushalts-Konto** kennt, sieht und öffnet die Profile. Ein Profil kann nicht zu anderen Profilen wechseln, das geht nur über das Haushalts-Konto.
- Das Plugin prüft serverseitig, ob ein Profil zum Haushalt gehört. Gesperrte Benutzer, Geräte-Beschränkungen und das Sitzungslimit von Jellyfin gelten weiterhin.
- PINs werden zeitkonstant verglichen. Nach 5 Fehlversuchen ist das Profil 5 Minuten gesperrt.
- PINs stehen im Klartext in der Plugin-Konfiguration (die nur Admins lesen können). Nimm also keine PIN, die du woanders verwendest.
- Das Haushalts-Konto bleibt im Browser gespeichert, bis man unten auf „Haushalts-Konto abmelden“ klickt. Auf fremden Geräten also abmelden.

## Samsung-TV (Tizen)

Die TV-App bringt ihre eigene Jellyfin-Oberfläche mit. Deshalb baut man sie einmal selbst mit einem kleinen Loader, der die Profilauswahl vom Server nachlädt. Spätere Plugin-Updates kommen danach automatisch auf den Fernseher, ohne die App neu zu bauen.

**Voraussetzungen:** Tizen Studio mit Zertifikatsprofil (hier `Jellyfin`), Node.js, `jellyfin-web` und `jellyfin-tizen` geklont (Standard: `Desktop\Programme\Jellyfin\…`), TV im Entwicklermodus.

```powershell
# nur bauen -> dist\Jellyfin.wgt
.\tizen\build-tizen.ps1

# bauen und direkt auf den Fernseher installieren
.\tizen\build-tizen.ps1 -TvIp 192.168.178.50
```

`-RebuildWeb` baut jellyfin-web neu, z. B. nach einem Server-Update auf eine neue Jellyfin-Version. Die jellyfin-web-Version sollte zur Server-Version passen.

**Bedienung am TV:**
1. Beim ersten Start wie gewohnt den Server verbinden. Auf der Anmeldeseite erscheint **„Mit Haushalts-Konto anmelden (Profilauswahl)“**.
2. **„Mit Code anmelden (Quick Connect)“** wählen. Der TV zeigt einen 6-stelligen Code.
3. Am Handy/PC die Profilauswahl öffnen (angemeldet mit dem Haushalts-Konto) → **„TV-Code bestätigen“** → Code eingeben. Alternativ Benutzername/Passwort mit der Fernbedienung eintippen.
4. Ab jetzt erscheint beim Start der App **„Wer schaut gerade?“**: Profil mit den Pfeiltasten wählen, OK drücken. Bei PIN-Profilen die PIN über die Zifferntasten oder das Zahlenfeld eingeben.
5. Wechseln: der Profil-Knopf oben rechts in der Kopfzeile. Die Zurück-Taste schließt die Auswahl.

Nach mehr als 30 Minuten im Hintergrund oder im Standby zeigt die App die Auswahl erneut an (wie bei Netflix). Abschaltbar in den Plugin-Einstellungen.

## Was geht und was nicht

| Client | Profilauswahl |
|---|---|
| Jellyfin im Browser (PC, Handy, Tablet) | ✅ |
| Samsung-TV mit selbst gebauter App (`tizen/build-tizen.ps1`) | ✅ |
| Jellyfin Media Player / Desktop-App (Weboberfläche vom Server) | ✅ sollte funktionieren |
| Samsung-TV mit der App aus dem Samsung-Store | ❌ (nicht veränderbar), stattdessen die selbst gebaute App nutzen |
| Android TV, iOS, Kodi, Infuse … | ❌ eigene Login-Bildschirme; dort Quick Connect oder pro Profil einmal anmelden |

Meldet man sich in der ganz normalen Jellyfin-Anmeldung mit dem **Haushalts-Konto** an, erscheint sofort „Wer schaut gerade?“. Solange das Haushalts-Konto selbst angemeldet ist, bleibt die Auswahl offen, man landet also nie auf dessen leerer Startseite.

Hinweis: Das Plugin ergänzt die Weboberfläche beim Ausliefern um den „Profil wechseln“-Knopf (oben rechts neben dem Benutzerbild und im Benutzermenü). Es wird keine Datei verändert, das funktioniert also auch in Docker/TrueNAS mit schreibgeschütztem Web-Ordner. Nach der Installation oder einem Update die Seite einmal mit **Strg+F5** neu laden.

## Entwicklung

```powershell
dotnet build Jellyfin.Plugin.Profilauswahl -c Release                       # Jellyfin 10.11
dotnet build Jellyfin.Plugin.Profilauswahl -c Release -p:JellyfinVersion=12.4.0  # Jellyfin 12.x
```

Aufbau:

| Datei | Inhalt |
|---|---|
| `Plugin.cs` | Plugin-Einstieg, Einstellungsseite |
| `Configuration/PluginConfiguration.cs` | Haushalte, Profile, PINs |
| `Api/ProfilauswahlController.cs` | `GET /Profilauswahl` (Seite), `GET /Profilauswahl/Profiles`, `POST /Profilauswahl/Switch` |
| `WebIndexInjector.cs` | fügt den „Profil wechseln“-Knopf in die Weboberfläche ein |
| `Web/page.html` | die „Wer schaut gerade?“-Seite |
| `Web/client.js` | Profilauswahl-Einblendung für Browser und TV (ES5, Fernbedienung) |
| `tizen/profilauswahl-loader.js` | Loader für die TV-App, lädt `client.js` vom Server |
| `tizen/build-tizen.ps1` | baut und installiert die TV-App mit Profilauswahl |
| `Web/configPage.html` | Einstellungen im Dashboard |

**Neues Release:** Version in `Jellyfin.Plugin.Profilauswahl.csproj` und `CHANGELOG.md` anpassen, committen, dann

```powershell
git tag v1.2.0
git push origin v1.2.0
```

GitHub Actions baut die ZIPs für 10.11 und 12.x, legt das Release an und trägt die neue Version samt MD5-Prüfsumme in `manifest.json` ein (Skript `scripts/update-manifest.ps1`). Jellyfin zeigt sie danach als Update an.
