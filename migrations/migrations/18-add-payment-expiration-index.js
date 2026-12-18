'use strict';

export async function up(queryInterface) {
  await queryInterface.addIndex('payments', ['status', 'expires_at'], {
    name: 'payments_status_expires_at_idx',
  });
}

export async function down(queryInterface) {
  await queryInterface.removeIndex('payments', 'payments_status_expires_at_idx');
}
