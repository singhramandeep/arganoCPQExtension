# Check everything before a release

1. Run **BML: Validate All Modified Files**. Every script should pass.
2. Right-click a script and choose **BML > Pre-Publish Check**. It looks for changes that are not validated, prints that can run, names that nobody checked, and slow code. It checks this script, and every script that you changed or whose last check failed. The **CPQ** tab of the [Script panel](../find-your-way/metadata-panel.md#cpq) keeps the result, with a link to each line.

   ![Result of the Pre-Publish Check](../images/pre-publish-check.webp)

3. Run **BML: Show Skipped Checks**. Remove every `//bml-ignore` marked **No longer needed**, and check every variable that is not verified.
4. In the CPQ Explorer, look at the counts. **not deployed** on a row should be 0.
5. Run **Step 1: Download Code** and [resolve the conflicts](resolve-conflict.md).

To see what differs between TEST and PROD, [compare the libraries](compare-scripts.md#the-same-library-in-two-environments).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
