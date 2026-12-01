import { type SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";

export type SelectOption = string | { value: string; label: string };

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helper?: string;
  options?: readonly SelectOption[] | SelectOption[];
  placeholder?: string;
}

export function Select({
  label,
  error,
  helper,
  options = [],
  placeholder,
  id,
  className = "",
  children,
  ...props
}: SelectProps) {
  const selectId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

  return (
    <div className={`form-field-group ${className}`}>
      {label && (
        <label htmlFor={selectId} className="form-label">
          {label}
        </label>
      )}
      <div className={`select-wrapper ${error ? "has-error" : ""}`}>
        <select id={selectId} className="form-select" {...props}>
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((opt) => {
            const val = typeof opt === "string" ? opt : opt.value;
            const lbl = typeof opt === "string" ? opt : opt.label;
            return (
              <option key={val} value={val}>
                {lbl}
              </option>
            );
          })}
          {children}
        </select>
        <ChevronDown className="select-arrow" size={16} />
      </div>
      {error && <p className="form-error-text">{error}</p>}
      {!error && helper && <p className="form-helper-text">{helper}</p>}
    </div>
  );
}
