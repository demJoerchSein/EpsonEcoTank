'use strict';

const Homey = require('homey');
const { EpsonPrinter } = require('../../lib/epson');

const INK_CAPS = {
  black: 'ink_black',
  cyan: 'ink_cyan',
  magenta: 'ink_magenta',
  yellow: 'ink_yellow',
  maintenance: 'ink_maintenance',
};

class PrinterDevice extends Homey.Device {
  async onInit() {
    this._prev = null;
    this._timer = null;
    this._jobStartPages = null;
    this._applySettings();
    this._schedule(1000);
  }

  _applySettings() {
    const s = this.getSettings();
    this.printer = new EpsonPrinter({ host: s.host, community: s.community });
    this.interval = Math.max(15, Number(s.interval) || 60) * 1000;
  }

  async onSettings() {
    this.homey.setTimeout(() => {
      this._applySettings();
      this._schedule(500);
    }, 500);
  }

  async onDeleted() {
    if (this._timer) this.homey.clearTimeout(this._timer);
  }

  async onUninit() {
    if (this._timer) this.homey.clearTimeout(this._timer);
  }

  async refresh() {
    this._schedule(0);
  }

  _schedule(ms) {
    if (this._timer) this.homey.clearTimeout(this._timer);
    this._timer = this.homey.setTimeout(() => this._poll(), ms);
  }

  async _poll() {
    let next = this.interval;
    try {
      const data = await this.printer.poll({ maintenance: true });
      await this.setAvailable();
      await this._update(data);
      if (data.status === 'printing') next = 5000;
    } catch (err) {
      this.error('Poll failed:', err.message);
      await this.setUnavailable('Printer not reachable').catch(() => {});
      next = Math.min(this.interval, 60000);
    }
    this._schedule(next);
  }

  _trigger(id, tokens = {}, state = {}) {
    this.homey.flow.getDeviceTriggerCard(id).trigger(this, tokens, state).catch(this.error);
  }

  async _setCap(cap, value) {
    if (value === null || value === undefined) return;
    if (this.getCapabilityValue(cap) !== value) await this.setCapabilityValue(cap, value).catch(this.error);
  }

  async _update(d) {
    const prev = this._prev;

    await this._setCap('printer_status', d.status);
    await this._setCap('alarm_generic', d.errors.length > 0);
    await this._setCap('pages_total', d.pages);
    for (const [key, cap] of Object.entries(INK_CAPS)) await this._setCap(cap, d.ink[key]);

    if (prev) {
      if (d.status !== prev.status) {
        this._trigger('status_changed', { status: d.status });
      }

      if (d.status === 'printing' && prev.status !== 'printing') {
        this._jobStartPages = prev.pages;
        this._trigger('print_started');
      }

      const startPages = this._jobStartPages !== null ? this._jobStartPages : prev.pages;
      const delta = (d.pages !== null && startPages !== null) ? d.pages - startPages : 0;
      const wasPrinting = prev.status === 'printing';
      if (d.status !== 'printing' && (wasPrinting || delta > 0)) {
        this._trigger('print_finished', { pages: Math.max(0, delta) });
        this._jobStartPages = null;
      }

      const oldErrors = prev.errors.map((e) => e.id);
      for (const e of d.errors) {
        if (!oldErrors.includes(e.id)) this._trigger('printer_error', { error: e.text });
      }

      for (const key of Object.keys(INK_CAPS)) {
        const before = prev.ink[key];
        const now = d.ink[key];
        if (typeof before === 'number' && typeof now === 'number' && now < before) {
          this._trigger('ink_low', { color_name: key, level: now }, { color: key, level: now, previous: before });
        }
      }
    }

    this._prev = d;
  }
}

module.exports = PrinterDevice;
