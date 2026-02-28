const request = require('supertest');

const app = require('../dist/app').default;
const { User } = require('../dist/models/User');
const { BonusTransaction } = require('../dist/models/BonusTransaction');
const { getUserBalance } = require('../dist/services/bonus.service');
const { migrate, resetDatabase } = require('./utils/db');

describe('bonus spending and balance', () => {
  beforeAll(async () => {
    await migrate();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('does not create second spend for the same requestId', async () => {
    const user = await User.create({ name: 'Alice' });

    await BonusTransaction.create({
      user_id: user.id,
      type: 'accrual',
      amount: 100,
      expires_at: null,
      request_id: 'accrual-1',
    });

    const requestId = 'spend-dup-1';

    const first = await request(app)
      .post(`/users/${user.id}/spend`)
      .send({ amount: 50, requestId });

    expect(first.status).toBe(200);
    expect(first.body).toEqual({ success: true, duplicated: false });

    const second = await request(app)
      .post(`/users/${user.id}/spend`)
      .send({ amount: 50, requestId });

    expect(second.status).toBe(200);
    expect(second.body).toEqual({ success: true, duplicated: true });

    const spends = await BonusTransaction.findAll({
      where: { user_id: user.id, type: 'spend' },
    });

    expect(spends).toHaveLength(1);
    expect(spends[0].amount).toBe(50);
  });

  it('returns 409 when same requestId is reused with different amount', async () => {
    const user = await User.create({ name: 'Bob' });

    await BonusTransaction.create({
      user_id: user.id,
      type: 'accrual',
      amount: 100,
      expires_at: null,
      request_id: 'accrual-1',
    });

    const requestId = 'spend-conflict-1';

    const first = await request(app)
      .post(`/users/${user.id}/spend`)
      .send({ amount: 10, requestId });

    expect(first.status).toBe(200);
    expect(first.body).toEqual({ success: true, duplicated: false });

    const second = await request(app)
      .post(`/users/${user.id}/spend`)
      .send({ amount: 20, requestId });

    expect(second.status).toBe(409);

    const spends = await BonusTransaction.findAll({
      where: { user_id: user.id, type: 'spend' },
    });

    expect(spends).toHaveLength(1);
    expect(spends[0].amount).toBe(10);
  });

  it('does not include expired accruals into available balance', async () => {
    const user = await User.create({ name: 'Charlie' });

    const now = Date.now();

    await BonusTransaction.create({
      user_id: user.id,
      type: 'accrual',
      amount: 100,
      expires_at: new Date(now - 60_000),
      request_id: 'accrual-expired',
    });

    await BonusTransaction.create({
      user_id: user.id,
      type: 'accrual',
      amount: 50,
      expires_at: new Date(now + 60_000),
      request_id: 'accrual-active',
    });

    const balance = await getUserBalance(user.id);

    expect(balance).toBe(50);
  });

  it('concurrent spends do not allow balance to go negative', async () => {
    const user = await User.create({ name: 'Daisy' });

    await BonusTransaction.create({
      user_id: user.id,
      type: 'accrual',
      amount: 100,
      expires_at: null,
      request_id: 'accrual-1',
    });

    const [response1, response2] = await Promise.all([
      request(app)
        .post(`/users/${user.id}/spend`)
        .send({ amount: 70, requestId: 'concurrent-1' }),
      request(app)
        .post(`/users/${user.id}/spend`)
        .send({ amount: 70, requestId: 'concurrent-2' }),
    ]);

    const statuses = [response1.status, response2.status].sort();

    expect(statuses).toEqual([200, 400]);

    const spends = await BonusTransaction.findAll({
      where: { user_id: user.id, type: 'spend' },
    });

    const totalSpent = spends.reduce((sum, tx) => sum + tx.amount, 0);

    expect(totalSpent).toBeLessThanOrEqual(100);
  });
}
);

