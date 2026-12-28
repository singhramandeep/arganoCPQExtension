// First-run guidance: which setup step comes next. Pure, so the order is testable without VS Code.

export interface OnboardingState {
  hasEnvironment: boolean;
  hasDownload: boolean;
  hasSystemAttributes: boolean;
  hasAttributes: boolean;
}

export interface OnboardingStep {
  message: string;
  action: string;
  command: string;
}

const STEPS: readonly { missing: (s: OnboardingState) => boolean; step: OnboardingStep }[] = [
  {
    missing: (s) => !s.hasEnvironment,
    step: { message: "Oracle CPQ BML Workbench: add a CPQ customer environment to validate, save and download code.", action: "Set up environment", command: "argano.bml.manageEnvironments" },
  },
  {
    missing: (s) => !s.hasDownload,
    step: { message: "Oracle CPQ BML Workbench: download an environment's BML code into this workspace.", action: "Download code", command: "argano.bml.downloadEnvironment" },
  },
  {
    missing: (s) => !s.hasSystemAttributes,
    step: { message: "Oracle CPQ BML Workbench: fetch the system attributes so every attribute goes in the right metadata list.", action: "Fetch system attributes", command: "argano.bml.fetchSystemAttributes" },
  },
  {
    missing: (s) => !s.hasAttributes,
    step: { message: "Oracle CPQ BML Workbench: fetch commerce attributes so hover, completion and checks know them.", action: "Fetch attributes", command: "argano.bml.fetchCommerceAttributes" },
  },
];

export function nextOnboardingStep(state: OnboardingState): OnboardingStep | null {
  return STEPS.find((s) => s.missing(state))?.step ?? null;
}
