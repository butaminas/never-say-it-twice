**Their words:**

"Before we begin development, there is one very important feature that I want you to discuss, researched and included in the development process. This feature is not noted anywhere in this repo far - shared memories. Personally to me, this plugins doesn't add that much value unless it works in team env. For example, if I work on a particular feature and make some important memories, I would like my colleage (that would also have this plugin installed and configured) to get the reminders, rules that I would get. More importantly, it could say who made the memory and when, e.g. "Yestreday, John noted that the legal docs will be provided next week and we should not touch the legal module until then".
I already have an idea how we could solve this - I'm thinking, a remote git repo. All team members will already have access to the same org git and even if not, could easilly set up a private repo just for them. The plugin could be configurable to be used in a solo or teams mode, in teams mode, you would provide a URL to the repo (assuming that you claude already has access to it) and during the creation of any kind of rules/memories it would store those in that repo automatically. When other user with same setup starts using Claude, the plugin would pulls memories from that repo to be used during development of this user.
There most likely should be some sort of registry file, linking all the stored memories, making sure there are no duplicates or conflicts between user memories, and how to efficiently store everything is also a question, but maybe md files with a registry file is enough.

The reason I propose a dedicated repo, instead of project repo, is that: 1. It could create a lot of noise for the developer as these uncommited files could constantly appear in the project repo, 2. It's common to have separate repos for the single project, e.g. 1 for front-end and 1 for back-end. Memories saved just in a back-end repo would have no context of memories saved on the front-end repo - even though, both might be related or have important information that could give a more complete picture.
So the plugin, when updating memories, should aknowledge all the memories that are currently present (front-end, back-end etc.) and maybe combine them into one file that could be recognized from all the related repos when particular file is touched.

This is just my idea, now, I want you to launch fable agent to do research on this to see if my idea has weight and if so, refine it, structure it and make it ready to be included in the plan of development when we start. If not, prose a better idea to solve this problem."

**What I did:**

- Started a Fable research agent in the background with a brief covering:
  - the user's proposal and the challenge constraints;
  - the Claude Code facts we probed;
  - what it should research: alternatives, cross-repo scoping, when to sync under the SessionEnd cut-off, the storage format, the risks of team mode (secrets, prompt injection, auth prompts), fit with the deadline, and a test plan;
  - that it writes its report to the scratchpad and changes nothing in the repo.
- No results yet.

**Files changed:**

none

**Where it stands:**

Waiting for the research agent to finish.
