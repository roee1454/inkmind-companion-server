import type { Prisma } from '../../generated/prisma/client.js';

/** The client inside a `prisma.$transaction` callback. */
export type Tx = Prisma.TransactionClient;
