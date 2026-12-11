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

class PrinterDriver extends Homey.Driver {
  async onInit() {
    this.homey.flow.getDeviceTriggerCard('ink_low')
      .registerRunListener(async (args, state) => args.color.id === state.color
        && state.previous > args.threshold && state.level <= args.threshold);

    this.homey.flow.getConditionCard('is_printing')
      .registerRunListener(async (args) => args.device.getCapabilityValue('printer_status') === 'printing');

    this.homey.flow.getConditionCard('has_error')
      .registerRunListener(async (args) => args.device.getCapabilityValue('alarm_generic') === true);

    this.homey.flow.getConditionCard('ink_below')
      .registerRunListener(async (args) => {
        const level = args.device.getCapabilityValue(INK_CAPS[args.color.id]);
        return typeof level === 'number' && level <= args.threshold;
      });

    this.homey.flow.getActionCard('print_image')
      .registerRunListener(async (args) => args.device.printer.printJpeg(args.url, args.copies));

    this.homey.flow.getActionCard('refresh')
      .registerRunListener(async (args) => args.device.refresh());
  }

  async onPair(session) {
    let found = null;

    session.setHandler('check_host', async ({ host }) => {
      const cleanHost = String(host || '').trim();
      if (!cleanHost) throw new Error('Please enter an IP address');
      const printer = new EpsonPrinter({ host: cleanHost });
      let info;
      try {
        info = await printer.getIdentity();
      } catch (err) {
        throw new Error(`Printer not reachable via SNMP: ${err.message}`);
      }
      found = {
        name: info.model,
        data: { id: info.serial || info.mac },
        settings: { host: cleanHost },
      };
      return true;
    });

    session.setHandler('list_devices', async () => (found ? [found] : []));
  }
}

module.exports = PrinterDriver;
module.exports.INK_CAPS = INK_CAPS;
