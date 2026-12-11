'use strict';

const Homey = require('homey');

class EpsonEcoTankApp extends Homey.App {
  async onInit() {
    this.log('Epson EcoTank app started');
  }
}

module.exports = EpsonEcoTankApp;
