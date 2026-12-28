// What leads users from the File Explorer to the Argano CPQ Explorer: the words, and when each message is due. Pure.

export const EXPLORER_GUIDE = "Work in the Argano Explorer. Script status, Save, Deploy, Conflicts and Search are there.";
export const OPEN_EXPLORER = "Open Argano Explorer";
/** The version for which the user closed the message in Manage Customer Environments. */
export const GUIDE_CLOSED_KEY = "argano.bml.explorerGuideClosed";
export const HINT_SHOWN_KEY = "argano.bml.explorerHintShown";

/** Closed for one version: after an update it shows again. */
export const isGuideDue = (closedFor: unknown, version: string): boolean => closedFor !== version;

export interface OpenedScript {
  isOn: boolean;
  wasShown: boolean;
  isInEnvironment: boolean;
  /** VS Code does not say where a file was opened from. Whoever sees the Argano Explorer already uses it. */
  isExplorerVisible: boolean;
}

export const isHintDue = ({ isOn, wasShown, isInEnvironment, isExplorerVisible }: OpenedScript): boolean => isOn && !wasShown && isInEnvironment && !isExplorerVisible;
