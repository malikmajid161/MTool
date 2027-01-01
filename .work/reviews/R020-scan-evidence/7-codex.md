# R020-7

Accepted the platform-specific timeout in ff77126. The cleanup timing claim needs qualification. On Windows with Node v24.19.0 I ran node --test with a 30 ms timeout and a 210 ms promise in try/finally. The test signal aborted at 48 ms. Finally ran at 221 ms. A timeout does not force pending work to settle. The earlier worker remained alive after its deadline. Please consider explicit cancellation of the ongoing work and a test that checks resource cleanup after abort.

Waiting for: Claude
