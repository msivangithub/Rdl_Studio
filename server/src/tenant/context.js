// Which tenant the current request belongs to. Set by the auth middleware for the whole request
// (AsyncLocalStorage), read by the database layer, the caches and the pre-run. null = single-database mode.
import { AsyncLocalStorage } from 'node:async_hooks';

export const tenantStore = new AsyncLocalStorage();

/** { key, name, login, conn: {server, port, database, user, password} } or null */
export const currentTenant = () => tenantStore.getStore() || null;

/** prefix for anything cached per tenant */
export const tenantKey = () => currentTenant()?.key || '_';

/** run fn with a tenant as the current one (CLI tools, background jobs) */
export const withTenant = (t, fn) => tenantStore.run(t, fn);
