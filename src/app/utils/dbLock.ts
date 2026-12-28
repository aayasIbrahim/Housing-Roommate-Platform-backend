import { Prisma } from "../../generated/prisma/client";

/**
 * Acquires PostgreSQL transaction-scoped advisory locks for the given keys.
 * Locks are sorted before acquiring so concurrent transactions always lock
 * in the same order (prevents deadlocks). The locks are released
 * automatically when the surrounding transaction ends.
 */
export const acquireTxLocks = async (
	tx: Prisma.TransactionClient,
	keys: string[],
): Promise<void> => {
	const uniqueKeys = [...new Set(keys)].sort();

	for (const key of uniqueKeys) {
		// pg_advisory_xact_lock returns void, which Prisma's driver adapter
		// cannot deserialize (P2010) — cast to text so the raw query succeeds.
		await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text AS locked`;
	}
};
