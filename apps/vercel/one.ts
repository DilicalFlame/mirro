// Imported first: the shared code reads these when it loads.
process.env.ONE_PROCESS = '1'
process.env.REDIS_URL = 'none'
process.env.INSTANCE = 'fn-' + crypto.randomUUID().slice(0, 8)
// A database user that may not change tables. The integration with the database only gives the owner's address.
if (process.env.APP_DATABASE_URL) process.env.DATABASE_URL = process.env.APP_DATABASE_URL
