---
"@vamos-ui/react": minor
"@vamos-ui/commerce-admin": minor
---

Refunds are sent once: `holdRefund` / `releaseRefundHold` claim a refund on the order before the payment provider is called, so a double click or a parallel request gets a conflict (`RefundInProgressError`) instead of paying the buyer twice. Stock goes back once per order, a shipped and partly refunded order can no longer be cancelled, and a payment that arrives after the unpaid order was cancelled reopens it as paid. Unpaid orders are now cancelled after 180 minutes by default (was 60).
