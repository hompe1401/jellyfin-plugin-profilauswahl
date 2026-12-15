# Changelog

## 1.3.0 (2026-12-15)

- Neu: Wer sich in der normalen Jellyfin-Anmeldung mit dem Haushalts-Konto anmeldet, sieht sofort „Wer schaut gerade?“.
  Solange das Haushalts-Konto angemeldet ist, bleibt die Auswahl offen. Der Umweg über `/Profilauswahl` entfällt.
- „Haushalts-Konto abmelden“ meldet in diesem Fall auch die Jellyfin-Oberfläche ab.

## 1.2.0 (2026-12-15)

- **Fix:** „Profil wechseln“ fehlte, wenn der Web-Ordner schreibgeschützt ist (Docker, TrueNAS, …).
  Das Script wird jetzt beim Ausliefern der Seite eingefügt, es wird keine Datei mehr verändert.
- **Fix:** Knopf funktioniert jetzt auch in der neuen Kopfzeile von Jellyfin 10.11/12.x im Browser
- Neu: Eintrag „Profil wechseln“ im Benutzermenü (Klick aufs Benutzerbild oben rechts)

## 1.1.0 (2026-12-15)

- **Samsung-TV (Tizen):** Profilauswahl direkt in der TV-App, mit Fernbedienung bedienbar
  - Loader für jellyfin-tizen + Build-/Installationsskript `tizen/build-tizen.ps1`
  - „Wer schaut gerade?“ beim Start der TV-App und nach mehr als 30 Minuten Pause (abschaltbar)
  - PIN-Eingabe über Zahlenfeld auf dem Bildschirm oder über die Zifferntasten der Fernbedienung
  - Anmeldung des Haushalts-Kontos per Quick-Connect-Code (kein Tippen mit der Fernbedienung)
- Im Browser: „TV-Code bestätigen“, um den Fernseher mit dem Haushalts-Konto zu verbinden
- Die Profilauswahl ist jetzt eine Einblendung direkt in Jellyfin (kein Seitenwechsel mehr)
- Optional: Profilauswahl auch im Browser beim Öffnen anzeigen

## 1.0.0 (2026-12-15)

- Erste Version: Haushalts-Konto, „Wer schaut gerade?“-Seite, Profilwechsel ohne Passwort
- Optionale PIN pro Profil mit Sperre nach 5 Fehlversuchen
- „Profil wechseln“-Knopf und Login-Link in der Jellyfin-Weboberfläche
- Builds für Jellyfin 10.11 (.NET 9) und 12.x (.NET 10)
