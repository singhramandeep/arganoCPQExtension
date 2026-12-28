# Check everything before a release

1. Run **BML: Validate All Modified Files**. Every script should pass.
2. Right-click a script and choose **BML > Pre-Publish Check**. It looks for changes that are not validated, prints that can run, names that nobody checked, and slow code.

   ![Result of the Pre-Publish Check](../images/pre-publish-check.webp)

3. Run **BML: Show Skipped Checks**. Remove every `//bml-ignore` marked **No longer needed**, and check every variable that is not verified.
4. In the CPQ Explorer, look at the counts. **not deployed** on a row should be 0.
5. Run **Step 1: Download Code** and [resolve the conflicts](resolve-conflict.md).

To see what differs between TEST and PROD, [compare the libraries](compare-scripts.md#the-same-library-in-two-environments).
