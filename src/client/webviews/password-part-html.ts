// The password fields of a page, with Generate, Show and Copy. They are drawn once, empty: the password is only in the fields,
// and is gone when the page closes. Never put it in HTML or in the state of the webview. `PasswordPart` answers the messages.

import { bullets, note, part } from "./html.ts";

const passwordField = (id: string, label: string): string =>
  `<div class="field"><label for="${id}">${label}</label><input type="password" id="${id}" autocomplete="new-password" spellcheck="false"></div>`;

/** Put it in the frame of the page, outside everything that is drawn again. */
export const passwordPartHtml = (): string => part("Password", `<p>Type a password twice, or select <strong>Generate</strong> until you like one. It is not stored: you can show and copy it until this page closes.</p>
<div class="fields">${passwordField("password-first", "Password")}${passwordField("password-second", "Password again")}</div>
<div class="bar"><button type="button" id="password-generate">Generate</button><button type="button" id="password-show">Show</button><button type="button" id="password-copy" disabled>Copy</button><span id="password-copied" class="soft" role="status"></span></div>
<div id="password-judged" role="status"></div>
<label class="choice more"><input type="checkbox" id="password-emailed" checked> Let CPQ email the password to the user</label>`);

export const passwordJudgedHtml = (warnings: readonly string[]): string => (warnings.length === 0 ? "" : note(bullets(warnings), "warning"));

/** After `USER_PAGE_SCRIPT`. It adds the password to the message that sends the page, and judges it again when a name is typed. */
export const PASSWORD_SCRIPT = `
const passwords = [field('password-first'), field('password-second')];
const showPassword = (on) => {
  for (const input of passwords) input.type = on ? 'text' : 'password';
  field('password-show').textContent = on ? 'Hide' : 'Show';
};
const judgePassword = () => {
  const [first, second] = passwords.map((input) => input.value);
  field('password-copied').textContent = '';
  field('password-copy').disabled = first === '';
  vscode.postMessage({ type: 'judgePassword', first, second });
};
for (const input of passwords) input.addEventListener('input', judgePassword);
field('password-generate').addEventListener('click', () => vscode.postMessage({ type: 'generatePassword' }));
field('password-show').addEventListener('click', () => showPassword(passwords[0].type === 'password'));
field('password-copy').addEventListener('click', () => vscode.postMessage({ type: 'copyPassword', value: passwords[0].value }));
window.addEventListener('message', ({ data }) => {
  if (data.type === 'passwordCopied') field('password-copied').textContent = 'Copied.';
  if (data.type !== 'password') return;
  for (const input of passwords) input.value = data.value;
  showPassword(true);
  judgePassword();
});
hooks.typed = () => { if (passwords.some((input) => input.value !== '')) judgePassword(); };
// Show and Copy stay: the user has to pass the password on.
hooks.busy = (on) => {
  for (const input of passwords) input.readOnly = on;
  for (const id of ['password-generate', 'password-emailed']) field(id).disabled = on;
};
hooks.send = () => ({ password: { first: passwords[0].value, second: passwords[1].value, isEmailed: field('password-emailed').checked } });
`;
