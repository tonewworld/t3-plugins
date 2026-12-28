import { flags } from "../options.js";

// Only the default placeholder changes. Approval, question and model suggestions take priority.
export const placeholder = fallback => flags.hint ? "说些什么" : fallback;
export const hideMicrophone = flags.mic;
export const hidePanelButtons = flags.panels;
