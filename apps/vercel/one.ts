// Imported first: the shared code reads these when it loads.
process.env.ONE_PROCESS = '1'
process.env.INSTANCE = 'fn-' + crypto.randomUUID().slice(0, 8)
