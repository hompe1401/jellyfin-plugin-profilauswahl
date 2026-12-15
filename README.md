# Jellyfin-Plugin „Profilauswahl“

Netflix-ähnliche Profilauswahl für Jellyfin:
**einmal mit einem Haushalts-Konto anmelden → „Wer schaut gerade?“ → Profil antippen → fertig.**

Jedes Profil ist weiterhin ein ganz normaler Jellyfin-Benutzer mit eigenem Verlauf („Weiterschauen“), eigenen Favoriten, Einstellungen und Rechten (z. B. Kinderprofil mit Altersfreigabe). Man braucht die Passwörter der Profile nur nicht mehr einzutippen.

## So funktioniert's

```
Browser ──► /Profilauswahl ──► Login mit Haushalts-Konto (einmalig, bleibt gespeichert)
                 │
                 ▼
          „Wer schaut gerade?“  [Dennis] [Partner] [Kinder 🔒]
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

1. ZIP für deine Jellyfin-Version nehmen:
   - selbst bauen: `.\build.ps1` → `dist\Profilauswahl_1.0.0.0_jellyfin-10.11.zip`
   - oder bei GitHub unter **Actions** (Artefakte) bzw. **Releases** herunterladen
   - Jellyfin 12.x: `.\build.ps1 -Jellyfin 12.4.0` (braucht das .NET 10 SDK) bzw. das `jellyfin-12.4`-ZIP aus GitHub Actions
2. ZIP entpacken. Der Ordner `Profilauswahl_1.0.0.0` (mit `Jellyfin.Plugin.Profilauswahl.dll` und `meta.json`) kommt in den Plugin-Ordner des Servers:
   - Docker: `/config/plugins/` (also das gemountete Config-Verzeichnis)
   - Linux (Paket): `/var/lib/jellyfin/plugins/`
   - Windows: `%ProgramData%\Jellyfin\Server\plugins\`
3. Jellyfin neu starten.
4. **Dashboard → Plugins → Profilauswahl** öffnen.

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

## Was geht und was (noch) nicht

| Client | Profilauswahl |
|---|---|
| Jellyfin im Browser (PC, Handy, Tablet) | ✅ voll |
| Jellyfin Media Player / Desktop-App (Weboberfläche vom Server) | ✅ sollte funktionieren |
| Samsung-TV (jellyfin-tizen), Android TV, iOS, Kodi, Infuse … | ❌ Diese Apps haben ihren eigenen Login-Bildschirm, den ein Server-Plugin nicht ersetzen kann. Dort weiter **Quick Connect** nutzen (Code am TV, im Browser bestätigen) oder pro Profil einmal anmelden. Die Apps merken sich die Anmeldung dann. |

Hinweis: Der „Profil wechseln“-Knopf wird in die `index.html` der Weboberfläche eingefügt. Ist dieser Ordner schreibgeschützt (manche Docker-Images), erscheint im Log eine Warnung. Die Auswahl funktioniert dann trotzdem über `/Profilauswahl`, nur ohne Knopf. Nach einem Jellyfin-Update fügt das Plugin den Knopf beim nächsten Start automatisch wieder ein.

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
| `Web/client.js` | Knopf in der Jellyfin-Oberfläche |
| `Web/configPage.html` | Einstellungen im Dashboard |

Ein neues Release entsteht per Tag: `git tag v1.0.1; git push --tags`. GitHub Actions baut dann die ZIPs für 10.11 und 12.x und hängt sie ans Release.
