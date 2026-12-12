# Refund & Cancellation Policy (`policy:refunds_v1`)

- **Policy ID:** `policy:refunds_v1`
- **Effective Date:** `2026-11-20`
- **Owner:** Billing & Payments Operations

## Timelines & Rules
1. **Initiation SLA:** Approved cancellations and returns initiate refund processing within **2 working days** of confirmation/pickup verification.
2. **Bank Credit Reflection Window:** Once a refund is marked `PROCESSED` with an IMPS/NEFT/UPI/PG reference (UTR/ARN), bank settlement typically takes **5–7 working days** to reflect in the customer's account.
3. **Processed vs Credited Rule:** Never claim a refund has been *credited* when records only show *processed*. Always cite the exact tool reference ID (`record_ref`) and explain the **5–7 working days** bank settlement window neutrally without accusing the customer.
4. **In-Transit Cancellations:** When a customer requests cancellation (`cancel_requested`) on an order whose shipment state is `In Transit`, human approval is required to trigger RTO (Return-to-Origin) and initiate the refund.
5. **Approval Gate:** No refund, cancellation, or goodwill compensation may be executed or promised without explicit human approval (`TOK-*`).
