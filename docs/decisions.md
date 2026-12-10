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

4.Failed requests are not stored.
If checkout fails, the whole transaction rolls back, including the key.
A retry with that key runs again from scratch, which is what you want after a fixable failure.
Note: Declined payment order will be stored as failed

5.What happens to seats at checkout.
Charge right away:  
A.On success then the order paid and tickets created and seat is sold and hold is converted
B.On failure: order failed, no tickets, hold kept. Day 8 then changes this to asynchronous.
In this design they become sold and tickets are issued, while the order stays pending. On Day 8, a failed payment frees them again.
