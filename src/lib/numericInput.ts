const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const EXT_ARABIC_DIGITS = '۰۱۲۳৪৫৬৭৮৯';

/**
 * Converts Bengali (০-৯) and Arabic-Indic digits into standard English ASCII digits (0-9).
 */
export function toEnglishDigits(raw: string | number | null | undefined): string {
  const str = String(raw ?? '');
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    const bnIdx = BENGALI_DIGITS.indexOf(ch);
    if (bnIdx !== -1) {
      out += String(bnIdx);
      continue;
    }
    const arIdx = ARABIC_DIGITS.indexOf(ch);
    if (arIdx !== -1) {
      out += String(arIdx);
      continue;
    }
    const extIdx = EXT_ARABIC_DIGITS.indexOf(ch);
    if (extIdx !== -1) {
      out += String(extIdx);
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Normalizes a numeric input string to English ASCII digits only,
 * optionally allowing one decimal point and/or a leading minus sign.
 */
export function sanitizeNumericInput(
  raw: string,
  options?: { allowDecimal?: boolean; allowNegative?: boolean }
): string {
  const allowDecimal = options?.allowDecimal ?? true;
  const allowNegative = options?.allowNegative ?? false;
  const converted = toEnglishDigits(raw);

  let result = '';
  let hasDot = false;
  for (let i = 0; i < converted.length; i += 1) {
    const ch = converted[i];
    if (ch >= '0' && ch <= '9') {
      result += ch;
    } else if (allowDecimal && ch === '.' && !hasDot) {
      hasDot = true;
      result += '.';
    } else if (allowNegative && ch === '-' && result.length === 0) {
      result += '-';
    }
  }
  return result;
}

/**
 * Parses either English or Bengali numeric text safely into a JS number.
 */
export function parseEnglishNumber(raw: string | number | null | undefined, fallback = 0): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : fallback;
  }
  const cleaned = sanitizeNumericInput(String(raw ?? ''), { allowDecimal: true, allowNegative: true });
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') return fallback;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Sets an input element's value via the native prototype setter so React's
 * synthetic onChange handler receives the normalized English value cleanly.
 */
function setNativeInputValue(input: HTMLInputElement, nextValue: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  if (descriptor?.set) {
    descriptor.set.call(input, nextValue);
  } else {
    input.value = nextValue;
  }
}

/**
 * Installs a global capture-phase listener so every numeric field across the
 * portal always accepts and displays standard English digits (0-9), even when
 * the user's phone/browser locale or keyboard is set to Bengali.
 */
export function installGlobalEnglishNumericInputs(): () => void {
  const handleInput = (event: Event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    const modeAttr = target.dataset.enNum;
    const inputMode = target.inputMode;
    const isNumericField =
      modeAttr === 'int' ||
      modeAttr === 'dec' ||
      inputMode === 'numeric' ||
      inputMode === 'decimal';

    if (!isNumericField) return;

    const allowDecimal = modeAttr === 'dec' || inputMode === 'decimal';
    const allowNegative = target.dataset.allowNegative === 'true';
    const original = target.value;
    const sanitized = sanitizeNumericInput(original, { allowDecimal, allowNegative });

    if (sanitized !== original) {
      const selStart = target.selectionStart ?? sanitized.length;
      const diff = original.length - sanitized.length;
      setNativeInputValue(target, sanitized);
      const nextPos = Math.max(0, Math.min(sanitized.length, selStart - diff));
      try {
        target.setSelectionRange(nextPos, nextPos);
      } catch {
        // Ignore if input does not support selection range.
      }
    }
  };

  // Normalize paste payloads containing Bengali digits or stray whitespace/commas
  const handlePaste = (event: ClipboardEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const modeAttr = target.dataset.enNum;
    const inputMode = target.inputMode;
    const isNumericField =
      modeAttr === 'int' ||
      modeAttr === 'dec' ||
      inputMode === 'numeric' ||
      inputMode === 'decimal';
    if (!isNumericField) return;

    const pasted = event.clipboardData?.getData('text');
    if (!pasted) return;
    const allowDecimal = modeAttr === 'dec' || inputMode === 'decimal';
    const allowNegative = target.dataset.allowNegative === 'true';
    const cleaned = sanitizeNumericInput(pasted, { allowDecimal, allowNegative });
    if (cleaned === pasted) return;

    event.preventDefault();
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    const merged = sanitizeNumericInput(
      target.value.slice(0, start) + cleaned + target.value.slice(end),
      { allowDecimal, allowNegative }
    );
    setNativeInputValue(target, merged);
    target.dispatchEvent(new Event('input', { bubbles: true }));
    const caret = Math.min(merged.length, start + cleaned.length);
    try {
      target.setSelectionRange(caret, caret);
    } catch {
      // Ignore if input does not support selection range.
    }
  };

  document.addEventListener('input', handleInput, true);
  document.addEventListener('paste', handlePaste, true);

  return () => {
    document.removeEventListener('input', handleInput, true);
    document.removeEventListener('paste', handlePaste, true);
  };
}
