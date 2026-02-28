const request = require('supertest');

const app = require('../dist/app').default;
const { User } = require('../dist/models/User');
const { BonusTransaction } = require('../dist/models/BonusTransaction');
const { migrate, resetDatabase } = require('./utils/db');

jest.setTimeout(20000);

async function waitForSpendsCount(userId, expectedCount) {
  const startedAt = Date.now();

  // ждём до 10 секунд, пока worker в основном процессе обработает job
  while (Date.now() - startedAt < 10_000) {
    const spends = await BonusTransaction.findAll({
      where: { user_id: userId, type: 'spend' },
    });

    if (spends.length === expectedCount) {
      return spends;
    }

    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  throw new Error('Timed out waiting for spends to be created');
}

describe('expireAccruals queue', () => {
  beforeAll(async () => {
    await migrate();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('does not create duplicate spend transactions on repeated processing', async () => {
    const user = await User.create({ name: 'Eve' });

    const now = Date.now();

    const accrual1 = await BonusTransaction.create({
      user_id: user.id,
      type: 'accrual',
      amount: 30,
      expires_at: new Date(now - 60_000),
      request_id: 'accrual-expired-1',
    });

    const accrual2 = await BonusTransaction.create({
      user_id: user.id,
      type: 'accrual',
      amount: 40,
      expires_at: new Date(now - 120_000),
      request_id: 'accrual-expired-2',
    });

    const firstEnqueue = await request(app).post('/jobs/expire-accruals');

    expect(firstEnqueue.status).toBe(200);
    expect(firstEnqueue.body).toEqual({ queued: true });

    const spendsAfterFirst = await waitForSpendsCount(user.id, 2);
    spendsAfterFirst.sort((a, b) => a.created_at - b.created_at);

    expect(spendsAfterFirst).toHaveLength(2);

    const spendRequestIds = spendsAfterFirst.map((tx) => tx.request_id).sort();
    const expectedRequestIds = [`expire:${accrual1.id}`, `expire:${accrual2.id}`].sort();

    expect(spendRequestIds).toEqual(expectedRequestIds);

    const secondEnqueue = await request(app).post('/jobs/expire-accruals');

    expect(secondEnqueue.status).toBe(200);
    expect(secondEnqueue.body).toEqual({ queued: true });

    const spendsAfterSecond = await waitForSpendsCount(user.id, 2);

    expect(spendsAfterSecond).toHaveLength(2);
  });
});

