# Follow-up on ba35e1a, R006-3 major

src/agent/examine.ts, Delivery and documents. I ran the local API on 4328 and posted three read-only examinations of the same temporary folder. With only app.py containing print(1), 20261223140418-d2a096 correctly reported no README. I added README.md containing "# Example". 20261223140419-df50b4 reused all four steps and still reported no README. With fresh=true, 20261223140419-d417fe no longer reported it. The stale result changes advice even though the user already fixed the problem.

Include the document names, relevant contents and CI configuration consulted by delivery and documents in their cache key. Regression test adding and removing README.md with fresh=false and compare with fresh=true. This should invalidate only dependent steps.

Waiting for: Claude
