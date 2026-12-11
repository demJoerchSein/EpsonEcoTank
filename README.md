# Epson EcoTank für Homey Pro

Homey-Pro-App zur Überwachung und Steuerung von Epson-EcoTank-Druckern. Entwickelt und getestet mit dem **Epson ET-3950**.

## Funktionen

### Gerät "Epson ET-3950"

- Druckerstatus: bereit, druckt, aufwärmen, sonstiges
- Tintenstände in Prozent: Schwarz, Cyan, Magenta, Gelb
- Wartungsbox (Restkapazität in Prozent)
- Seitenzähler (gedruckte Seiten gesamt)
- Alarm "Druckerproblem" (z. B. Papier leer, Papierstau, Abdeckung offen, Tinte leer, Wartung nötig)
- Alle Werte stehen in den Homey Insights zur Verfügung

### Flow-Karten

**Trigger (Wenn ...)**

- Druck gestartet
- Druck beendet (Token: `pages` = Anzahl gedruckter Seiten)
- Druckerstatus geändert (Token: `status`)
- Tintenstand fällt unter X % (Farbe wählbar, auch Wartungsbox; Tokens: `color_name`, `level`)
- Druckerproblem aufgetreten (Token: `error`)

**Bedingungen (Und ...)**

- Drucker druckt / druckt nicht
- Drucker hat ein Problem / hat kein Problem
- Tintenstand ist kleiner oder gleich X %

**Aktionen (Dann ...)**

- JPEG-Bild von URL drucken (mit Anzahl der Kopien)
- Druckerstatus sofort aktualisieren

## Voraussetzungen

- Homey Pro (Firmware 12.0.0 oder neuer)
- Drucker im selben lokalen Netzwerk wie der Homey
- SNMP am Drucker aktiviert (Standard bei Epson) mit Community `public`
- Zum Entwickeln: Node.js und die Homey CLI (`npm install -g homey`)

## Installation (Entwicklung)

1. Repository klonen und Abhängigkeiten installieren:

       npm install

2. App auf dem Homey starten:

       homey app run

3. In der Homey-App ein neues Gerät hinzufügen: **Epson EcoTank** wählen und die IP-Adresse des Druckers eingeben (z. B. `192.168.178.50`).

Zum dauerhaften Installieren verwendest du `homey app install`.

## Einstellungen pro Gerät

| Einstellung | Standard | Beschreibung |
|---|---|---|
| IP-Adresse / Hostname | - | Adresse des Druckers |
| SNMP-Community | `public` | Community-String des Druckers |
| Abfrageintervall | 60 s | 15 bis 3600 Sekunden. Während eines Drucks wird alle 5 Sekunden abgefragt. |

Tipp: Dem Drucker im Router eine feste IP-Adresse (DHCP-Reservierung) geben.

## Technik

| Daten | Quelle |
|---|---|
| Status, Tinte, Seitenzähler, Fehler | SNMP **v1** (Printer-MIB und Host-Resources-MIB) |
| Wartungsbox | HTML der Seite `/PRESENTATION/ADVANCED/INFO_PRTINFO/TOP` (höchstens einmal pro Minute) |
| Drucken | IPP (`ipp://<host>:631/ipp/print`), Dokumentformat `image/jpeg` |

Projektstruktur:

- `app.js`: App-Einstiegspunkt
- `lib/epson.js`: SNMP-Abfrage, Fehlerdekodierung, Wartungsbox
- `lib/ipp.js`: Download und IPP-Druckauftrag
- `drivers/printer/`: Treiber, Gerät, Pairing und Flow-Karten
- `.homeycompose/`: App-Manifest und eigene Capabilities

## Bekannte Einschränkungen

- Der ET-3950 antwortet nur auf SNMP v1, v2c läuft in einen Timeout. Die App nutzt deshalb fest v1.
- Die Wartungsbox wird aus dem HTML der Weboberfläche gelesen. Ein Firmware-Update von Epson kann dieses Format ändern.
- Drucken ist nur mit JPEG-Bildern möglich. Der IPP-Pfad `/ipp/print` ist noch nicht gegen einen echten Druckauftrag getestet.
- Die Fehlererkennung folgt dem Standard (RFC 1759) und ist noch nicht mit echten Fehlerzuständen geprüft.
- Die Treiber-Bilder `small.png` und `large.png` fehlen noch (für den App Store nötig).
- Andere EcoTank-Modelle sind nicht getestet, können aber funktionieren.

## Lizenz

Noch nicht festgelegt.

## Hinweis

Inoffizielle App, nicht mit Seiko Epson Corporation verbunden. Epson und EcoTank sind Marken ihrer jeweiligen Inhaber.
