# Downloads never replace the user's changes, and Save and Deploy check CPQ first

Until 0.1.115, **Download Code** replaced every **Script** after one question, and Save and Deploy sent a script without looking at the **CPQ server**. The first could lose the user's work, the second a colleague's. The extension kept only fingerprints of a download, so it could neither show nor restore what it had fetched.

The extension now keeps a **Fetched version** of every script on this computer and compares three versions: fetched, local and CPQ's. Only a **Conflict** needs a decision. Save and Deploy make the same comparison last, after every question, and send exactly the text that was compared. On production the check cannot be turned off. The fetched version of a script in conflict moves forward only when the user resolves it; otherwise a second attempt would find no conflict and replace the colleague's work.

We considered local git for the fetched versions. We rejected it because the customer folder can already be in a repository of the user, and many users don't use git. We considered checking only when the fetched version is older than an hour, and a question with **Continue Without Checking**. We rejected both, because losing a colleague's change is worse than a slow Save (user decision, 2026-12-27).

The Save request that the extension uses has no "only if unchanged" condition. A change made on CPQ between the check and the upload can still be lost, so CPQ's version is stored before it is replaced.
