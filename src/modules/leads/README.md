# leads

The leads board (`GET /leads`): every customer with the dialogue state of their conversation (`NEW` when there is none), source and assignee. Read only; it owns no tables. Not paged on purpose: the board is drawn as columns. Admins see everyone; an artist sees the leads assigned to them and the unassigned ones.

The old `customers.lead_stage` field is gone: the board reads the conversation's state, which is the only place it lives.
