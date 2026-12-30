# Practise without a CPQ site

This page makes a small folder with sample scripts, so that you can try the editor without a CPQ user. It takes about 15 minutes.

## Create the folder

Run this in PowerShell. It creates `bml-test` in your home folder and opens it in VS Code. On macOS and Linux, create the same files by hand.

```powershell
$r = "$HOME\bml-test"
function W($path, $text) {
  $file = Join-Path $r $path
  New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
  [IO.File]::WriteAllText($file, $text)
}
$lib = "Acme\DEV\developerTools\bmlLibrary"
W "$lib\helper\helper.bml" "return p;`n"
W "$lib\helper\helper-meta.json" '{"name":"helper","variableName":"helper","description":"Returns its input.","libraryFunctions":[],"returnType":"String","parameters":[{"name":"p","type":"String"}]}'
W "$lib\caller\caller.bml" "x = util.helper(`"a`");`nreturn x + util.missing(1);`n"
W "$lib\caller\caller-meta.json" '{"name":"caller","variableName":"caller","description":"Calls the helper.","libraryFunctions":[],"returnType":"String","parameters":[]}'
W "$lib\calc\calc.bml" "return price * qty;`n"
W "$lib\messy\messy.bml" "x=1;y=2;`n"
Copy-Item "$r\Acme\DEV" "$r\Acme\PROD" -Recurse
code $r
```

## Read a problem

Open `Acme/DEV/developerTools/bmlLibrary/caller/caller.bml` and press `Ctrl+Shift+M`.

`util.missing` has a red squiggle, because there is no such library. `util.helper` has a yellow one, because the metadata of the script does not list it.

![Problems panel with two problems](../images/diagnostics.webp)

## Fix a problem with one key

1. Put the cursor on `util.helper` and press `Ctrl+.`.
2. Choose **Add 'util.helper' to libraryFunctions**. The yellow squiggle goes away.

Now open `calc/calc.bml`, put the cursor on `price` and press `Ctrl+.`. **Generate metadata file** creates `calc-meta.json` with `price` and `qty` as parameters.

![Quick fixes for a variable that is not known](../images/quick-fix.webp)

## Let the editor write for you

1. In `calc.bml`, replace the text with `return util.` and wait. A list shows the libraries of this environment.

   ![Suggestions after util.](../images/completion.webp)

2. Replace it with `return replace(`. A box shows the parameters of the function.

   ![Parameters of replace](../images/signature-help.webp)

3. Press `Ctrl+Z` until the file is as it was.

## Tidy a file

Open `messy/messy.bml` and press `Shift+Alt+F`. Each statement gets its own line and the spaces are in place.

## Rename a variable

In `caller.bml`, click `x` and press `F2`. Type `result` and press `Enter`: every use changes.

## See the production warning

In **BML: Manage Customer Environments**, add the customer `Acme` and two environments: choose `DEV` with the URL `https://acme-dev.example.com`, and `PROD` with `https://acme.example.com`. Open a script below `Acme/PROD`: the bottom bar turns red.

![Red badge for a production environment](../images/status-bar-prod.webp)

## Clean up

Right-click **Acme** in the CPQ Explorer and choose **Delete Customer**, then delete the `bml-test` folder.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
