Retested after 34c9179 with the production UI built. R001-1 fixed, node --test tests/server.test.ts passed 6/6 including paths. R001-2 fixed, npm run acceptance printed all five PASS results on Windows and exited 0 by itself with no newly created mtool-* directory left in TEMP. R001-3 fixed per the updated request validation.

Closed
