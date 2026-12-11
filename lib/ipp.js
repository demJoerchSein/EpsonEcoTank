'use strict';

const http = require('http');
const https = require('https');

function download(url, maxBytes, redirects = 3) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.get(url, { timeout: 20000, rejectUnauthorized: false }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        resolve(download(new URL(res.headers.location, url).toString(), maxBytes, redirects - 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`Download failed: HTTP ${res.statusCode}`)); return; }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(new Error('Image too large')); return; }
        chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('timeout', () => req.destroy(new Error('Download timeout')));
    req.on('error', reject);
  });
}

function ippAttr(tag, name, value) {
  const n = Buffer.from(name);
  const v = Buffer.isBuffer(value) ? value : Buffer.from(String(value));
  const b = Buffer.alloc(1 + 2 + n.length + 2 + v.length);
  let o = 0;
  b.writeUInt8(tag, o); o += 1;
  b.writeUInt16BE(n.length, o); o += 2;
  n.copy(b, o); o += n.length;
  b.writeUInt16BE(v.length, o); o += 2;
  v.copy(b, o);
  return b;
}

function ippInt(v) {
  const b = Buffer.alloc(4);
  b.writeInt32BE(v);
  return b;
}

function buildPrintJob({ printerUri, jobName, format, copies }, data) {
  const parts = [
    Buffer.from([0x02, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x01, 0x01]),
    ippAttr(0x47, 'attributes-charset', 'utf-8'),
    ippAttr(0x48, 'attributes-natural-language', 'en'),
    ippAttr(0x45, 'printer-uri', printerUri),
    ippAttr(0x42, 'requesting-user-name', 'homey'),
    ippAttr(0x42, 'job-name', jobName),
    ippAttr(0x49, 'document-format', format),
  ];
  if (copies > 1) {
    parts.push(Buffer.from([0x02]));
    parts.push(ippAttr(0x21, 'copies', ippInt(copies)));
  }
  parts.push(Buffer.from([0x03]));
  parts.push(data);
  return Buffer.concat(parts);
}

function ippPost(host, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host, port: 631, path: '/ipp/print', method: 'POST', timeout: 60000,
      headers: { 'Content-Type': 'application/ipp', 'Content-Length': body.length },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ http: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(new Error('IPP timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

async function printJpeg(host, url, copies) {
  const data = await download(url, 30 * 1024 * 1024);
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) {
    throw new Error('The URL does not point to a JPEG image');
  }
  const body = buildPrintJob({
    printerUri: `ipp://${host}:631/ipp/print`,
    jobName: 'Homey',
    format: 'image/jpeg',
    copies: Math.max(1, Math.min(99, Number(copies) || 1)),
  }, data);
  const res = await ippPost(host, body);
  if (res.http !== 200 || res.body.length < 4) throw new Error(`Printer rejected job (HTTP ${res.http})`);
  const code = res.body.readUInt16BE(2);
  if (code >= 0x0100) throw new Error(`Printer rejected job (IPP status 0x${code.toString(16)})`);
  return true;
}

module.exports = { printJpeg };
