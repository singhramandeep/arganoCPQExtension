# Review a script with AI

1. Open the script and select **Review** in the bottom bar, press `Ctrl+Alt+R`, or run **BML: Review Script**.
2. A list says how much text will be sent. Choose a model, or **Do not review**.
3. Read the issues. They appear first and are saved at once.

   ![Review of a script](../images/script-review.webp)

4. When there are issues, a better version follows. Select **Show diff** to compare it with yours.
5. Select **Apply rewrite** to put it in the editor. Nothing is saved; `Ctrl+Z` takes it back.
6. Validate it and run your tests. A model cannot prove that the script still does the same.

## Later

- **BML: Show Last Review** opens the saved review without a model.
- **BML: Clear Saved Script Reviews** deletes the reviews of the environment.

## Only a cleaner version

Right-click the script and choose **BML > Regenerate Code**. It shows the difference and asks before it changes the editor.

Your code goes to the model that you choose. [AI and your code](../user-guide/ai-and-your-code.md) says what is sent, and how to turn it off.
