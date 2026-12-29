// Expiry sweeper. Correctness does NOT depend on it: every query already
// treats expired holds as free (lazy expiry). The sweeper only cleans up
// (statuses, pending orders) and reports how much it cleaned.
import { withTransaction } from "../config/db.js";
import sweeperRepository from "../repositories/sweeperRepository.js";
import { logger } from "../log.js";
import { sweeperReleasedTotal, sweeperRunsTotal } from "../metrics/metrics.js";

let sweeperInterval = null;

// One batch, one transaction. Same lock order as the webhook:
// hold -> order -> payment -> seats.
const sweepExpiredHolds = async (batchSize = 100) => {
  const result = await withTransaction(async (client) => {
    const holdIds = await sweeperRepository.lockExpiredHolds(client, batchSize);
    if (holdIds.length === 0) return { holds: 0, orders: 0, seats: 0 };

    await sweeperRepository.markHoldsExpired(client, holdIds);
    const orderIds = await sweeperRepository.failPendingOrdersOfHolds(
      client,
      holdIds,
    );
    if (orderIds.length > 0) {
      await sweeperRepository.failPendingPaymentsOfOrders(client, orderIds);
    }
    const seatIds = await sweeperRepository.releaseSeatsOfHolds(
      client,
      holdIds,
    );
    return {
      holds: holdIds.length,
      orders: orderIds.length,
      seats: seatIds.length,
    };
  });
  sweeperReleasedTotal.inc({ kind: "holds" }, result.holds);
  sweeperReleasedTotal.inc({ kind: "seats" }, result.seats);
  sweeperReleasedTotal.inc({ kind: "orders" }, result.orders);
  if (result.holds > 0) logger.info(result, "hold sweeper: expired holds");
  return result;
};

const startSweeper = (ms) => {
  if (sweeperInterval) return;
  sweeperInterval = setInterval(async () => {
    try {
      await sweepExpiredHolds();
      sweeperRunsTotal.inc({ outcome: "ok" });
    } catch (err) {
      sweeperRunsTotal.inc({ outcome: "error" });
      logger.error({ err }, "hold sweeper failed");
    }
  }, ms);
  // If this timer is the only thing keeping the process alive, allow exit.
  sweeperInterval.unref();
};

const stopSweeper = () => {
  if (!sweeperInterval) return;
  clearInterval(sweeperInterval);
  sweeperInterval = null;
};

export default { sweepExpiredHolds, startSweeper, stopSweeper };
