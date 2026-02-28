const { Sequelize } = require('sequelize');
const { sequelize } = require('../../dist/db');

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();

  const migration001 = require('../../migrations/001-create-users.js');
  const migration002 = require('../../migrations/002-create-bonus-transactions.js');
  const migration003 = require('../../migrations/003-alter-bonus-request-id-scope.js');

  await migration001.up(queryInterface, Sequelize);
  await migration002.up(queryInterface, Sequelize);
  await migration003.up(queryInterface, Sequelize);
}

async function resetDatabase() {
  const queryInterface = sequelize.getQueryInterface();

  await queryInterface.bulkDelete('bonus_transactions', {});
  await queryInterface.bulkDelete('users', {});
}

module.exports = {
  sequelize,
  migrate,
  resetDatabase,
};

