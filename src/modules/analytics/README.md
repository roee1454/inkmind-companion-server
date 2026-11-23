# analytics

`GET /analytics/studio?timeRange=30d|this_month|last_month|all` (default `30d`): leads, sources, funnel, artists, popular styles and studio health for the dashboard. Owners and admins see the whole studio; an artist sees only the appointments they are assigned to.

- **Pure core** (`analytics.rules.ts`, `analytics-summary.rules.ts`, `analytics-range.ts`, `tattoo-styles.ts`): copied from the old `analytics-core.server.ts`, the maths is unchanged. Customers are counted by registration date inside the range; a lead "reached a quote" by a post-info conversation state or a priced appointment; revenue is the price of completed sessions (else the deposit) plus the deposit of confirmed ones. Range bounds use the process zone (`TZ=Asia/Jerusalem`).
- **`AnalyticsService`** loads rows and maps them. The deposit of an appointment is the sum of its **verified deposit payments** (the ledger); there is no `deposit_paid` flag.
- **Source labels** (`SOURCE_LABELS`, Hebrew) live in `customers/customer-source.ts`.
- **Removes:** `analytics-core.server.ts`, `getStudioAnalytics`.
