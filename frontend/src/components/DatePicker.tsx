import { forwardRef, type InputHTMLAttributes } from 'react';
import { FormInput } from './FormInput';

export interface DatePickerProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
}

export const DatePicker = forwardRef<HTMLInputElement, DatePickerProps>(function DatePicker(
  { label, error, hint, required, ...rest },
  ref,
) {
  return (
    <FormInput
      {...rest}
      ref={ref}
      type="date"
      label={label}
      error={error}
      hint={hint}
      required={required}
    />
  );
});

export default DatePicker;
