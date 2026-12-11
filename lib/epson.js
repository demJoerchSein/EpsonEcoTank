'use strict';

const snmp = require('net-snmp');
const https = require('https');
const { printJpeg } = require('./ipp');

const O = {
  model: '1.3.6.1.2.1.43.5.1.1.16.1',
  serial: '1.3.6.1.2.1.43.5.1.1.17.1',
  mac: '1.3.6.1.4.1.1248.1.1.3.1.1.5.0',
  status: '1.3.6.1.2.1.25.3.5.1.1.1',
  errorState: '1.3.6.1.2.1.25.3.5.1.2.1',
  pages: '1.3.6.1.2.1.43.10.2.1.4.1.1',
  display: '1.3.6.1.2.1.43.16.5.1.2.1.1',
  supplyName: (i) => `1.3.6.1.2.1.43.11.1.1.6.1.${i}`,
  supplyMax: (i) => `1.3.6.1.2.1.43.11.1.1.8.1.${i}`,
  supplyLevel: (i) => `1.3.6.1.2.1.43.11.1.1.9.1.${i}`,
};

const STATUS = { 1: 'other', 2: 'other', 3: 'idle', 4: 'printing', 5: 'warmup' };

// hrPrinterDetectedErrorState bit masks: [octet, mask, id, text]
const ERRORS = [
  [0, 0x80, 'low_paper', 'Paper low'],
  [0, 0x40, 'no_paper', 'Out of paper'],
  [0, 0x20, 'low_ink', 'Ink low'],
  [0, 0x10, 'no_ink', 'Out of ink'],
  [0, 0x08, 'door_open', 'Cover open'],
  [0, 0x04, 'jammed', 'Paper jam'],
  [0, 0x02, 'offline', 'Printer offline'],
  [0, 0x01, 'service', 'Service requested'],
  [1, 0x80, 'input_tray_missing', 'Paper cassette missing'],
  [1, 0x40, 'output_tray_missing', 'Output tray missing'],
  [1, 0x20, 'supply_missing', 'Ink supply missing'],
  [1, 0x10, 'output_near_full', 'Output tray almost full'],
  [1, 0x08, 'output_full', 'Output tray full'],
  [1, 0x04, 'input_tray_empty', 'Paper cassette empty'],
  [1, 0x02, 'maintenance_due', 'Maintenance required'],
];

const COLORS = ['black', 'cyan', 'magenta', 'yellow'];
const TANK_RE = /linear-gradient[(]to top, #[0-9A-Fa-f]{6} 0%, #[0-9A-Fa-f]{6} ([0-9]+)%/g;

function str(v) {
  if (v === undefined || v === null) return '';
  return Buffer.isBuffer(v) ? v.toString('utf8').replace(/[\u0000]+/g, '').trim() : String(v).trim();
}

function httpsGetText(host, path, timeout) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host, path, method: 'GET', timeout,
      rejectUnauthorized: false, minVersion: 'TLSv1', ciphers: 'DEFAULT@SECLEVEL=0',
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('timeout', () => req.destroy(new Error('HTTPS timeout')));
    req.on('error', reject);
    req.end();
  });
}

class EpsonPrinter {
  constructor({ host, community = 'public', timeout = 4000, version = 'v1' }) {
    this.host = host;
    this.community = community || 'public';
    this.timeout = timeout;
    // The ET-3950 only answers SNMPv1 requests (v2c times out)
    this.version = version === 'v2c' ? snmp.Version2c : snmp.Version1;
    this._maint = null;
    this._maintAt = 0;
  }

  _get(oids) {
    return new Promise((resolve, reject) => {
      const session = snmp.createSession(this.host, this.community, {
        version: this.version, timeout: this.timeout, retries: 1,
      });
      session.on('error', () => {});
      session.get(oids, (err, varbinds) => {
        session.close();
        if (err) { reject(err); return; }
        const out = {};
        for (const vb of varbinds) {
          if (!snmp.isVarbindError(vb)) out[vb.oid] = vb.value;
        }
        resolve(out);
      });
    });
  }

  async getIdentity() {
    const v = await this._get([O.model, O.serial, O.mac]);
    const mac = Buffer.isBuffer(v[O.mac]) ? v[O.mac].toString('hex').match(/../g).join(':') : '';
    const serial = str(v[O.serial]);
    if (!serial && !mac) throw new Error('No Epson printer found at this address');
    return { model: str(v[O.model]) || 'Epson printer', serial, mac };
  }

  async _fetchMaintenance() {
    const html = await httpsGetText(this.host, '/PRESENTATION/ADVANCED/INFO_PRTINFO/TOP', 8000);
    const levels = [...html.matchAll(TANK_RE)].map((m) => Number(m[1]));
    return levels.length >= 5 ? levels[4] : null;
  }

  async poll({ maintenance = true } = {}) {
    const oids = [O.status, O.errorState, O.pages, O.display];
    for (let i = 1; i <= 4; i++) oids.push(O.supplyName(i), O.supplyMax(i), O.supplyLevel(i));
    const v = await this._get(oids);

    const ink = { black: null, cyan: null, magenta: null, yellow: null, maintenance: this._maint };
    for (let i = 1; i <= 4; i++) {
      const name = str(v[O.supplyName(i)]).toLowerCase();
      const key = COLORS.find((c) => name.includes(c));
      const max = Number(v[O.supplyMax(i)]);
      const level = Number(v[O.supplyLevel(i)]);
      if (key && max > 0 && level >= 0) ink[key] = Math.max(0, Math.min(100, Math.round((level / max) * 100)));
    }

    if (maintenance && Date.now() - this._maintAt > 60000) {
      this._maintAt = Date.now();
      try { this._maint = await this._fetchMaintenance(); } catch (e) { /* optional */ }
      ink.maintenance = this._maint;
    }

    const es = v[O.errorState];
    const errors = [];
    if (Buffer.isBuffer(es)) {
      for (const [octet, mask, id, text] of ERRORS) {
        if (es.length > octet && (es[octet] & mask)) errors.push({ id, text });
      }
    }

    const pages = Number(v[O.pages]);
    return {
      status: STATUS[Number(v[O.status])] || 'other',
      errors,
      ink,
      pages: Number.isFinite(pages) ? pages : null,
      display: str(v[O.display]),
    };
  }

  async printJpeg(url, copies = 1) {
    return printJpeg(this.host, url, copies);
  }
}

module.exports = { EpsonPrinter, ERRORS };
