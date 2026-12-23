# Windows integration at 9b55bc5

R012-1 major, src/agent/survey.ts and the local server. Start npm run serve, POST /api/examinations with the local LearnAI worktree, fresh true, allow_runs false. Git rev-parse succeeds locally, git ls-files counts 2,783. Mtool showed 15 parts and zero steps during discovery. In another terminal curl.exe --max-time 3 /api/examinations and --max-time 5 / against port 4317 both timed out (HTTP 000). A report poll stayed pending for over a minute. The server process continued accumulating CPU. Users should be able to load the homepage and follow progress throughout a survey.

Please profile the synchronous nested scan in survey.ts around line 194. It lowercases text for each source basename despite building a reference set earlier. Also check synchronous Git calls. Move CPU-heavy work off the request loop and test concurrent GET latency on a large fixture. Preserve the distinction between a possible unused file and a proven safe deletion.

R012-2 major, walkProject in survey.ts. Same run completed after 151 seconds. GET / recovered in 9ms. Survey stopped at 8,001 files, including 7,858 in app. Top-level packages was missing from structure. Please expose truncation and omitted scope in the survey contract so consumers know what was counted. UI now warns of possible omissions at this limit.

Waiting for: Claude
