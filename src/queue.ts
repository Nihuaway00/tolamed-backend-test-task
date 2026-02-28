import { Queue, Worker } from 'bullmq';
import { Op, UniqueConstraintError } from 'sequelize';

import { sequelize } from './db';
import { BonusTransaction } from './models/BonusTransaction';
import { redis } from './redis';

const queueConnection = redis.duplicate();

export const bonusQueue = new Queue('bonusQueue', {
  // Приводим к any, чтобы не упираться в несовместимость типов ioredis между bullmq и проектом.
  connection: queueConnection as any,
});

let expireAccrualsWorker: Worker | null = null;

export function startExpireAccrualsWorker(): Worker {
  if (expireAccrualsWorker) {
    return expireAccrualsWorker;
  }

  expireAccrualsWorker = new Worker(
    'bonusQueue',
    async (job) => {
      if (job.name !== 'expireAccruals') {
        return;
      }

      console.log(`[worker] expireAccruals started, jobId=${job.id}`);

      await sequelize.transaction(async (transaction) => {
        const now = new Date();

        const expiredAccruals = await BonusTransaction.findAll({
          where: {
            type: 'accrual',
            expires_at: {
              [Op.lt]: now,
            },
          },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        for (const accrual of expiredAccruals) {
          const requestId = `expire:${accrual.id}`;

          try {
            await BonusTransaction.create(
              {
                user_id: accrual.user_id,
                type: 'spend',
                amount: accrual.amount,
                expires_at: null,
                request_id: requestId,
              },
              { transaction },
            );
          } catch (error) {
            if (error instanceof UniqueConstraintError) {
              // already processed for this accrual and user
              continue;
            }

            throw error;
          }
        }
      });
    },
    {
      // Аналогично явно приводим к any для обхода несовместимости типов ioredis.
      connection: redis.duplicate() as any,
    },
  );

  expireAccrualsWorker.on('failed', (job, err) => {
    console.error(`[worker] failed, jobId=${job?.id}`, err);
  });

  return expireAccrualsWorker;
}
