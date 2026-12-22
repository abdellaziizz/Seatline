1.Scope the key per user: UNIQUE(user_id, idempotency_key).
This answers the Day 2 question. The client generates the keys.
If keys were global, user A could send a key that user B already used, and the server might hand back B's order.
That would leak data. Always look keys up with WHERE user_id = $1 AND idempotency_key = $2.

2.Same key with a different body returns 422. Store a request_hash with the order. If a replay's hash doesn't match, the client misused the key, so reject it.

3.Status codes:
201 for a new order.
200 for a replay, plus the header Idempotent-Replayed: true.
400 if the header is missing.
409 if a hold is expired or gone.
404 if the hold belongs to someone else. Don't reveal that it exists.

4.Which failures are stored and which roll back.
Errors (validation, missing key, expired/foreign hold, 422) throw inside the transaction -> everything rolls back, including the key.
A retry with that key runs again from scratch, which is what you want after a fixable failure.
A DECLINED payment is not an error, it is a real outcome: the service RETURNS (does not throw), so the failed order + failed payment are committed.

5.What happens to seats at checkout (Day 7: synchronous fake payment, charged inside the checkout transaction).
A.On success: order paid (paid_at set), tickets created, seats sold, hold converted, payment succeeded. Response 201.
B.On decline: order failed (failure_reason = 'payment_declined'), payment failed, no tickets, hold RELEASED and its seats back to available. Response 201 (an order resource was created; its status says it failed).
Why release instead of keeping the hold: orders has UNIQUE(hold_id), so a hold that already has a (failed) order can never get a second order. Keeping it would only block the seats until expiry.

6.After a decline, the key is used up.
Retrying with the same key replays the failed order (200). To try again the client must create a new hold and send a NEW key.

7.Concurrency: two parallel requests with the same key.
Both miss the first findOrderByKey. One locks the hold (FOR UPDATE), the other waits.
The winner commits (hold converted). The loser's FOR UPDATE re-checks the row -> no longer 'active' -> no hold.
Before answering 409, the loser runs findOrderByKey AGAIN: a new statement in READ COMMITTED sees the winner's commit -> replay 200.
ON CONFLICT (user_id, idempotency_key) DO NOTHING is the second safety net (no row returned -> re-read and replay).
Tested in orders.test.js ("two parallel requests with the same key").

8.request_hash is internal: it is stripped from every response (toPublicOrder).

Day 8 will replace 5A/5B with an asynchronous provider + webhook.

--- Day 8: asynchronous payment (Step 0 decisions) ---

9. Checkout response is 202 Accepted with order.status = 'pending'.
   The payment result is not known yet; it arrives later by webhook. A replay is still 200 + Idempotent-Replayed.

10. Payment window. At checkout the hold AND its seats (holds.expires_at + event_seats.held_until)
    are extended to app_now() + PAYMENT_WINDOW_SECONDS (default 600). Both must move together,
    because lazy expiry checks event_seats.held_until.

11. The webhook only knows providerPaymentId. Everything else is rebuilt from the DB:
    payment -> payment.order_id -> order (FOR UPDATE) -> hold_id/user_id/event_id -> order_items (seat ids).
    Never trust the orderId inside the payload.

12. State machine: only pending -> paid and pending -> failed. An event for an order that is
    not pending is acknowledged (200) and changes nothing.

13. Duplicates: webhook_events UNIQUE(provider, provider_event_id) + ON CONFLICT DO NOTHING.
    A duplicate returns 200 (a real provider retries every non-2xx).
    Unknown payment -> 404 and ROLLBACK (the event row too), so the provider's retry can succeed later.

14. The webhook is delivered AFTER the checkout transaction commits; before COMMIT the
    webhook's transaction could not see the payment row.

15. Signature: HMAC-SHA256 over `${t}.${rawBody}` (raw bytes, express.raw), compared with
    crypto.timingSafeEqual (length checked first). |now - t| > 5 minutes -> 401 (replay protection).

16. Late "succeeded" webhook (after the payment window).
    a) Seats NOT taken by anyone yet -> the payment still counts: order paid, tickets issued.
       (markSeatsSold checks hold_id + status, not held_until.)
    b) Some seats were taken by another hold -> sell NOTHING: order failed ('seats_lost'),
       payment 'refunded', hold released. The check (lockHeldSeatsOfHold, FOR UPDATE) runs
       BEFORE selling: selling first would leave the other seats 'sold' with no ticket.
       The service RETURNS the failed order (never throws): the failure + refund must be committed.
    c) The order is already 'failed' (e.g. the sweeper timed it out) and the provider says it
       charged -> the event is ignored for the order, but the payment is marked 'refunded'.

17. Lock order and SKIP LOCKED.
    Every code path locks in the same order: hold -> order -> payment -> seats
    (checkout: hold -> seats; webhook: hold -> order -> payment -> seats; sweeper: hold -> order -> payment -> seats).
    Two paths that lock the same rows in opposite orders can deadlock (Postgres aborts one with 40P01).
    The sweeper claims holds with FOR UPDATE SKIP LOCKED: rows locked by a checkout, a webhook or
    another sweeper are skipped (picked up next run), so the sweeper never blocks the app and two
    sweepers never sweep the same hold (tested: two parallel sweeps, each hold swept once).
    Correctness never depends on the sweeper: every query already treats expired holds as free.

18. The unique-ticket constraint (constraints.test.js).
    Removing tickets_event_seat_key makes the "same seat twice" tests fail: the DEMO test shows
    two tickets for one seat once the constraint is dropped (inside a rolled-back transaction).
    It is the last line of defence: even if every application check had a bug, the database
    refuses to sell a seat twice.
