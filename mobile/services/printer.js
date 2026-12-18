import { NativeModules, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { RECEIPT_COLUMNS } from './receipt';

// Built-in thermal printer on NEWPOS terminals (native-modules/newpos-printer).
// Null when the native module isn't in the build (Expo Go, iOS).
const NewposPrinter = Platform.OS === 'android' ? requireOptionalNativeModule('NewposPrinter') : null;

function hasNewposPrinter() {
  try {
    return Boolean(NewposPrinter?.isAvailable());
  } catch {
    return false;
  }
}

function getSunmiModule() {
  return NativeModules?.SunmiPrinter || NativeModules?.SunmiPrinterModule || null;
}

/**
 * True when receipts go straight to a printer built into the device (NEWPOS or
 * Sunmi). False on phones, where printing means the PDF share sheet.
 */
export function hasBuiltInPrinter() {
  if (hasNewposPrinter()) return true;
  const sunmi = getSunmiModule();
  return Platform.OS === 'android' && Boolean(sunmi && typeof sunmi.printText === 'function');
}

// The NEWPOS module draws each print job as one picture and gives up after 30 s,
// so long slips (day-end reports) go out in pieces, fed only after the last one.
const NEWPOS_LINES_PER_JOB = 60;

/**
 * Prints a receipt or report on the best printer available:
 * - NEWPOS terminal: the built-in printer, from `textLines`.
 * - Sunmi build with a native module: from `textLines`.
 * - Anything else (or no `textLines`): `html` → PDF → Share sheet.
 *
 * Throws if a built-in printer reports a problem (e.g. out of paper), with a
 * message that can be shown to the cashier.
 */
export async function printReceipt({ html, textLines } = {}) {
  const lines = Array.isArray(textLines) ? textLines : [];

  if (lines.length && hasNewposPrinter()) {
    for (let i = 0; i < lines.length; i += NEWPOS_LINES_PER_JOB) {
      const last = i + NEWPOS_LINES_PER_JOB >= lines.length;
      await NewposPrinter.printLines(
        lines.slice(i, i + NEWPOS_LINES_PER_JOB),
        last ? { columns: RECEIPT_COLUMNS } : { columns: RECEIPT_COLUMNS, feedSteps: 0 },
      );
    }
    return { mode: 'newpos' };
  }

  const sunmi = getSunmiModule();
  if (Platform.OS === 'android' && lines.length && sunmi && typeof sunmi.printText === 'function') {
    // Minimal integration point. Your native module can implement richer APIs later.
    for (const line of lines) {
      // eslint-disable-next-line no-await-in-loop
      await sunmi.printText(String(line));
    }
    if (typeof sunmi.cutPaper === 'function') {
      await sunmi.cutPaper();
    }
    return { mode: 'sunmi' };
  }

  if (html) {
    const file = await Print.printToFileAsync({ html });
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf' });
    return { mode: 'share' };
  }

  return { mode: 'noop' };
}
