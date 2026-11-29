export { createPersonaAction, createPersonaSchema } from "./createPersona.js";
export { privatePayAction, privatePaySchema } from "./privatePay.js";
export { checkReceiptAction, checkReceiptSchema } from "./checkReceipt.js";
export { createPersonaAction as veilCreatePersonaAction } from "./createPersona.js";
export { privatePayAction as veilPrivatePayAction } from "./privatePay.js";
export { checkReceiptAction as veilCheckReceiptAction } from "./checkReceipt.js";
import { createPersonaAction } from "./createPersona.js";
import { privatePayAction } from "./privatePay.js";
import { checkReceiptAction } from "./checkReceipt.js";
import type { VeilAction } from "../types.js";

export const veilActions: VeilAction[] = [
  createPersonaAction,
  privatePayAction,
  checkReceiptAction,
];
