import { PROCEDURE_CATALOGUE } from "@/lib/catalogue";

export function ProcedureSelector(props: { value: string; onChange: (slug: string) => void; error?: string }) {
  return (
    <fieldset className="field">
      <legend>Procedure</legend>
      <div className="choices">
        {PROCEDURE_CATALOGUE.map((procedure) => (
          <label className="choice" key={procedure.slug}>
            <input
              type="radio"
              name="procedure"
              value={procedure.slug}
              checked={props.value === procedure.slug}
              disabled={!procedure.available}
              onChange={() => props.onChange(procedure.slug)}
            />
            <span>
              <strong>{procedure.name}</strong>
              {!procedure.available && <span className="badge">Coming soon</span>}
            </span>
          </label>
        ))}
      </div>
      {props.error && <p className="field-error" role="alert">{props.error}</p>}
    </fieldset>
  );
}
