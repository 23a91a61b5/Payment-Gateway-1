// This file starts all background workers
require('./paymentWorker.js');
require('./webhookWorker.js');

console.log('--- All Workers (Payment & Webhook) are now active ---');