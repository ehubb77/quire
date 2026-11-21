// Forgot your password? On the server: docker exec quire node lib/reset-password.js 'new password'  (then sign in again everywhere)
'use strict';
const auth = require('./auth')(process.env.DATA_DIR || '/data');
if (!auth.hasOwner()) { console.log('No account yet. Open Quire from home to make one.'); process.exit(1); }
if (!auth.setPassword(process.argv[2])) { console.log('Give a new password of at least 6 characters.'); process.exit(1); }
console.log('Password changed. Restart Quire: docker restart quire');
