import {
  Op,
  Transaction,
  UniqueConstraintError,
} from 'sequelize';

import { sequelize } from '../db';
import { BonusTransaction } from '../models/BonusTransaction';

type AppError = Error & { status?: number };

function createAppError(message: string, status: number): AppError {
  const error = new Error(message) as AppError;
  error.status = status;
  return error;
}

type GetUserBalanceOptions = {
  transaction?: Transaction;
  lock?: boolean;
};

export async function getUserBalance(
  userId: string,
  options: GetUserBalanceOptions = {},
): Promise<number> {
  const { transaction, lock } = options;
  const lockMode = lock && transaction ? transaction.LOCK.UPDATE : undefined;

  const [accruals, spends] = await Promise.all([
    BonusTransaction.findAll({
      where: {
        user_id: userId,
        type: 'accrual',
        [Op.or]: [
          { expires_at: null },
          { expires_at: { [Op.gte]: new Date() } },
        ],
      },
      transaction,
      lock: lockMode,
    }),
    BonusTransaction.findAll({
      where: {
        user_id: userId,
        type: 'spend',
      },
      transaction,
      lock: lockMode,
    }),
  ]);

  const accrualAmount = accruals.reduce((sum, tx) => sum + tx.amount, 0);
  const spendAmount = spends.reduce((sum, tx) => sum + tx.amount, 0);

  return accrualAmount - spendAmount;
}

type SpendBonusResult = {
  duplicated: boolean;
};

async function resolveIdempotentResult(
  userId: string,
  amount: number,
  requestId: string,
): Promise<SpendBonusResult> {
  const existing = await BonusTransaction.findOne({
    where: {
      user_id: userId,
      request_id: requestId,
    },
  });

  if (!existing) {
    throw createAppError(
      'Request with the same requestId was processed with different payload',
      409,
    );
  }

  if (existing.type === 'spend' && existing.amount === amount) {
    return { duplicated: true };
  }

  throw createAppError(
    'Request with the same requestId was processed with different payload',
    409,
  );
}

export async function spendBonus(
  userId: string,
  amount: number,
  requestId: string,
): Promise<SpendBonusResult> {
  if (!requestId) {
    throw createAppError('requestId is required', 400);
  }

  try {
    const result = await sequelize.transaction<SpendBonusResult>(async (transaction) => {
      const existing = await BonusTransaction.findOne({
        where: {
          user_id: userId,
          request_id: requestId,
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (existing) {
        if (existing.type === 'spend' && existing.amount === amount) {
          return { duplicated: true };
        }

        throw createAppError(
          'Request with the same requestId was processed with different payload',
          409,
        );
      }

      const balance = await getUserBalance(userId, {
        transaction,
        lock: true,
      });

      if (balance < amount) {
        throw createAppError('Not enough bonus', 400);
      }

      await BonusTransaction.create(
        {
          user_id: userId,
          type: 'spend',
          amount,
          expires_at: null,
          request_id: requestId,
        },
        { transaction },
      );

      return { duplicated: false };
    });

    return result;
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      return resolveIdempotentResult(userId, amount, requestId);
    }

    throw error;
  }
}
