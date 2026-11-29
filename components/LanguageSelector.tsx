import { LANGUAGE_CODES, LANGUAGES } from "@/lib/languages";
import type { LanguageCode } from "@/types/patient";

export function LanguageSelector(props: { value: LanguageCode; onChange: (code: LanguageCode) => void }) {
  return (
    <fieldset className="field">
      <legend>Preferred language</legend>
      <div className="choices">
        {LANGUAGE_CODES.map((code) => (
          <label className="choice" key={code}>
            <input
              type="radio"
              name="language"
              value={code}
              checked={props.value === code}
              onChange={() => props.onChange(code)}
            />
            <span>
              <strong lang={code}>{LANGUAGES[code].nativeLabel}</strong>
              {code !== "en" && <span className="muted small">{LANGUAGES[code].label}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
