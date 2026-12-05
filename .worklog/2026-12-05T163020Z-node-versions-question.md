**Their words:**

"Do you really need to download or you can just verify which node versions features we use are compatible with?"

**What I did:**

- Answered that checking the Node docs (when each API was added, and its stability) covers most of it. It misses experimental warnings in the hook output, changed defaults, and mistakes in my own check.
- Recommended a middle way: the documentation check plus a download of Node 22 only. Node 26 is already installed, so the tests run on both ends of the range, and the README says which versions were tested and which were checked against the docs.

**Files changed:**

none

**Where it stands:**

Waiting for their choice, and for Fable's plan review, which is still running.
