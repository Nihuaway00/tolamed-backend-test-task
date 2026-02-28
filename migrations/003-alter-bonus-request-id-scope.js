'use strict';

module.exports = {
  async up(queryInterface) {
    const indexes = await queryInterface.showIndex('bonus_transactions');

    const hasOldUnique = indexes.some(
      (index) => index.name === 'bonus_transactions_request_id_uq',
    );

    const hasComposite = indexes.some(
      (index) => index.name === 'bonus_transactions_user_id_request_id_uq',
    );

    if (hasOldUnique) {
      await queryInterface.removeIndex('bonus_transactions', 'bonus_transactions_request_id_uq');
    }

    if (!hasComposite) {
      await queryInterface.addIndex(
        'bonus_transactions',
        ['user_id', 'request_id'],
        {
          name: 'bonus_transactions_user_id_request_id_uq',
          unique: true,
        },
      );
    }
  },

  async down(queryInterface) {
    const indexes = await queryInterface.showIndex('bonus_transactions');

    const hasComposite = indexes.some(
      (index) => index.name === 'bonus_transactions_user_id_request_id_uq',
    );

    if (hasComposite) {
      await queryInterface.removeIndex(
        'bonus_transactions',
        'bonus_transactions_user_id_request_id_uq',
      );
    }

    const hasOldUnique = indexes.some(
      (index) => index.name === 'bonus_transactions_request_id_uq',
    );

    if (!hasOldUnique) {
      await queryInterface.addIndex('bonus_transactions', ['request_id'], {
        name: 'bonus_transactions_request_id_uq',
        unique: true,
      });
    }
  },
};

